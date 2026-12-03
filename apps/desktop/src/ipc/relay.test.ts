/** The database relay between the worker and the UI thread (docs/07 §3.3, T3-01). */
import { describe, expect, it } from 'vitest';
import type { SqlExecutor, SqlRow, SqlStatement } from '@etoile/persistence';
import type { FromWorker, ToWorker } from './protocol.ts';
import { relaySql, workerSqlExecutor, type Port } from './relay.ts';

/** Two connected ports (like a Worker and its scope), delivering asynchronously. */
function pair(): [Port<ToWorker, FromWorker>, Port<FromWorker, ToWorker>] {
  const listeners = {
    worker: [] as ((e: MessageEvent) => void)[],
    ui: [] as ((e: MessageEvent) => void)[],
  };
  const send = (to: 'worker' | 'ui', data: unknown) =>
    queueMicrotask(() => listeners[to].forEach((l) => l({ data } as MessageEvent)));
  return [
    {
      postMessage: (m) => send('ui', m),
      addEventListener: (_t, l) => listeners.worker.push(l as never),
    },
    {
      postMessage: (m) => send('worker', m),
      addEventListener: (_t, l) => listeners.ui.push(l as never),
    },
  ];
}

describe('database relay', () => {
  it('runs the worker’s queries and batches on the UI side’s executor', async () => {
    const batches: (readonly SqlStatement[])[] = [];
    const real: SqlExecutor = {
      query: async (sql, params) => [{ sql, n: params?.length ?? 0 }] as SqlRow[],
      execBatch: async (s) => {
        batches.push(s);
      },
    };
    const [inWorker, onUi] = pair();
    relaySql(onUi, real);
    const db = workerSqlExecutor(inWorker);
    expect(await db.query('SELECT ?', [1])).toEqual([{ sql: 'SELECT ?', n: 1 }]);
    await db.execBatch([{ sql: 'INSERT 1' }, { sql: 'INSERT 2', params: ['x'] }]);
    expect(batches).toEqual([[{ sql: 'INSERT 1' }, { sql: 'INSERT 2', params: ['x'] }]]);
  });

  it('passes errors back; calls in flight are answered by their own id', async () => {
    const real: SqlExecutor = {
      query: async (sql) => {
        if (sql === 'bad') throw new Error('syntax error');
        await new Promise((r) => setTimeout(r, sql === 'slow' ? 20 : 0));
        return [{ v: sql }];
      },
      execBatch: async () => {},
    };
    const [inWorker, onUi] = pair();
    relaySql(onUi, real);
    const db = workerSqlExecutor(inWorker);
    await expect(db.query('bad')).rejects.toThrow('syntax error');
    const [slow, fast] = await Promise.all([db.query('slow'), db.query('fast')]);
    expect(slow).toEqual([{ v: 'slow' }]);
    expect(fast).toEqual([{ v: 'fast' }]);
  });
});
