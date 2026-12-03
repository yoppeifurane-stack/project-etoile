/** The browser store on sql.js (node): slots, autosave rotation, load, list, delete. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { migrate } from '@etoile/persistence';
import { browserSaveStore } from './browser-store.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = () => initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('browser save store (T3-03)', () => {
  it('runs SQL with parameters and rolls a failed batch back', async () => {
    const store = browserSaveStore(await sqlJs());
    const db = store.executor;
    await db.execBatch([{ sql: 'CREATE TABLE t (a INTEGER, b TEXT, c BLOB)' }]);
    await db.execBatch([
      { sql: 'INSERT INTO t VALUES (?, ?, ?)', params: [1, 'é', new Uint8Array([7])] },
    ]);
    await expect(
      db.execBatch([{ sql: 'INSERT INTO t VALUES (2, NULL, NULL)' }, { sql: 'NOPE' }]),
    ).rejects.toThrow();
    const rows = await db.query('SELECT * FROM t WHERE a >= ?', [1]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!['b']).toBe('é');
    expect(Array.from(rows[0]!['c'] as Uint8Array)).toEqual([7]);
  });

  it('saves, rotates autosaves, loads and deletes', async () => {
    const store = browserSaveStore(await sqlJs());
    await store.openGame(true);
    await migrate(store.executor);
    await store.executor.execBatch([
      { sql: 'CREATE TABLE marker (v TEXT)' },
      { sql: "INSERT INTO marker VALUES ('one')" },
    ]);
    expect(await store.save('manual-1')).toBe('manual-1');
    const autos = [];
    for (let i = 0; i < 4; i++) autos.push(await store.save('auto'));
    expect(autos).toEqual(['auto-1', 'auto-2', 'auto-3', 'auto-1']);
    // A save without a game in it is listed with its error.
    const list = await store.list();
    expect(list.map((s) => s.slot)).toEqual(['manual-1', 'auto-1', 'auto-2', 'auto-3']);
    expect(list[0]!.error).toBeDefined();
    await store.openGame(true);
    expect(
      await store.executor.query("SELECT name FROM sqlite_master WHERE name = 'marker'"),
    ).toEqual([]);
    await store.load('manual-1');
    expect(await store.executor.query('SELECT v FROM marker')).toEqual([{ v: 'one' }]);
    await store.remove('manual-1');
    await expect(store.load('manual-1')).rejects.toThrow(/empty/);
    await expect(store.save('manual-11' as 'manual-1')).rejects.toThrow(/not a save slot/);
  });
});
