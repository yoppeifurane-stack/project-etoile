/**
 * The two ends of the database relay (docs/07 §3.3, T3-01): in the worker, a SqlExecutor that
 * sends its calls to the UI thread; on the UI thread, the relay that runs them on the real
 * executor (Tauri) and answers.
 * @see docs/07_tech_architecture.md §3.3
 */
import type { SqlExecutor, SqlRow, SqlStatement, SqlValue } from '@etoile/persistence';
import type { FromWorker, ToWorker } from './protocol.ts';

/** The part of a worker scope (or a Worker) the relay needs. */
export interface Port<In, Out> {
  postMessage(message: Out): void;
  addEventListener(type: 'message', listener: (e: MessageEvent<In>) => void): void;
}

/** In the worker: a SqlExecutor whose calls are answered by the UI thread. */
export function workerSqlExecutor(port: Port<ToWorker, FromWorker>): SqlExecutor {
  let next = 1;
  const waiting = new Map<
    number,
    { resolve: (rows: SqlRow[]) => void; reject: (e: Error) => void }
  >();
  port.addEventListener('message', (e) => {
    const m = e.data;
    if (m.type !== 'sqlResult') return;
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error !== undefined) w.reject(new Error(m.error));
    else w.resolve([...(m.rows ?? [])]);
  });
  type SqlCall = Extract<FromWorker, { type: 'sql' }>;
  type Call = SqlCall extends infer C ? (C extends SqlCall ? Omit<C, 'id'> : never) : never;
  const ask = (msg: Call) =>
    new Promise<SqlRow[]>((resolve, reject) => {
      const id = next++;
      waiting.set(id, { resolve, reject });
      port.postMessage({ ...msg, id } as FromWorker);
    });
  return {
    query: (sql: string, params: readonly SqlValue[] = []) =>
      ask({ type: 'sql', op: 'query', sql, params }),
    execBatch: async (statements: readonly SqlStatement[]) => {
      await ask({ type: 'sql', op: 'execBatch', statements });
    },
  };
}

/**
 * On the UI thread: answers the worker's database calls with `executor`. Other messages are left
 * to the caller. Returns nothing; the listener lives as long as the worker.
 */
export function relaySql(worker: Port<FromWorker, ToWorker>, executor: SqlExecutor): void {
  worker.addEventListener('message', (e) => {
    const m = e.data;
    if (m.type !== 'sql') return;
    const done = (rows: readonly SqlRow[]) =>
      worker.postMessage({ type: 'sqlResult', id: m.id, rows });
    const fail = (err: unknown) =>
      worker.postMessage({
        type: 'sqlResult',
        id: m.id,
        error: err instanceof Error ? err.message : String(err),
      });
    if (m.op === 'query') executor.query(m.sql, m.params).then(done, fail);
    else executor.execBatch(m.statements).then(() => done([]), fail);
  });
}
