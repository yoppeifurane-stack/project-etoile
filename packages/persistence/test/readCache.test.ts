/** The read cache (T7-02): repeated reads, writes clear it, copies, a read in flight across a write. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cachedReads, type SqlExecutor, type SqlRow, type SqlStatement } from '../src/index.ts';
import { nodeSqliteExecutor } from '../src/node.ts';

describe('cachedReads', () => {
  it('answers a repeated read itself until something is written', async () => {
    const inner = nodeSqliteExecutor();
    await inner.execBatch([
      { sql: 'CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)' },
      { sql: "INSERT INTO t VALUES (1, 'a')" },
    ]);
    const db = cachedReads(inner);
    assert.deepEqual(await db.query('SELECT v FROM t WHERE id = ?', [1]), [{ v: 'a' }]);
    assert.deepEqual(await db.query('SELECT v FROM t WHERE id = ?', [1]), [{ v: 'a' }]);
    assert.equal(db.stats.hits, 1);
    await db.execBatch([{ sql: "UPDATE t SET v = 'b' WHERE id = 1" }]);
    assert.deepEqual(await db.query('SELECT v FROM t WHERE id = ?', [1]), [{ v: 'b' }]);
    // Other parameters (and a string for a number) are other reads.
    assert.deepEqual(await db.query('SELECT v FROM t WHERE id = ?', [2]), []);
    assert.deepEqual(await db.query('SELECT v FROM t WHERE id = ?', ['1']), [{ v: 'b' }]);
    assert.equal(db.stats.hits, 1);
    // A write by query (not a SELECT) clears it too.
    await db.query("UPDATE t SET v = 'c' WHERE id = 1");
    assert.deepEqual(await db.query('SELECT v FROM t WHERE id = ?', [1]), [{ v: 'c' }]);
    inner.close();
  });

  it('hands out copies', async () => {
    const inner = nodeSqliteExecutor();
    await inner.execBatch([
      { sql: 'CREATE TABLE t (v INTEGER)' },
      { sql: 'INSERT INTO t VALUES (1)' },
    ]);
    const db = cachedReads(inner);
    const [a] = (await db.query('SELECT v FROM t')) as Record<string, unknown>[];
    a!['v'] = 99;
    const [b] = (await db.query('SELECT v FROM t')) as Record<string, unknown>[];
    b!['v'] = 98;
    assert.deepEqual(await db.query('SELECT v FROM t'), [{ v: 1 }]);
    inner.close();
  });

  it('does not keep a read that was in flight across a write', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let value = 1;
    const slow: SqlExecutor = {
      query: async (): Promise<SqlRow[]> => {
        const v = value;
        await gate;
        return [{ v }];
      },
      execBatch: async (_: readonly SqlStatement[]) => {
        value = 2;
      },
    };
    const db = cachedReads(slow);
    const first = db.query('SELECT v');
    await db.execBatch([{ sql: 'UPDATE' }]);
    release();
    assert.deepEqual(await first, [{ v: 1 }]);
    assert.deepEqual(await db.query('SELECT v'), [{ v: 2 }]);
  });
});
