/**
 * The SqlExecutor over Tauri IPC (docs/07 §3.3): `db_query` and `db_exec_batch` in Rust
 * (src-tauri/src/db.rs). Only on the UI thread (a worker cannot call `invoke`).
 * @see docs/07_tech_architecture.md §3.3
 */
import { invoke } from '@tauri-apps/api/core';
import type { SqlExecutor, SqlRow, SqlStatement, SqlValue } from '@etoile/persistence';

/** Bytes go over IPC as arrays of numbers. */
const wire = (params: readonly SqlValue[] = []) =>
  params.map((p) => (p instanceof Uint8Array ? Array.from(p) : p));

/** The open save's executor; `learning` = learning.db's (T5-04: `learning_query`, `learning_exec_batch`). */
export function tauriSqlExecutor(db: 'save' | 'learning' = 'save'): SqlExecutor {
  const [q, b] = db === 'save' ? ['db_query', 'db_exec_batch'] : ['learning_query', 'learning_exec_batch'];
  return {
    query: (sql: string, params?: readonly SqlValue[]) => invoke<SqlRow[]>(q, { sql, params: wire(params) }),
    execBatch: async (statements: readonly SqlStatement[]) => {
      await invoke(b, {
        statements: statements.map((s) => ({ sql: s.sql, params: wire(s.params) })),
      });
    },
  };
}

/** Whether the page runs inside Tauri (not a plain browser, e.g. `vite` alone or tests). */
export function inTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Outside Tauri there is no database yet (T3-02 brings one for the browser preview). */
export function noDatabase(): SqlExecutor {
  const fail = () => Promise.reject(new Error('no database outside the desktop app'));
  return { query: fail, execBatch: fail };
}
