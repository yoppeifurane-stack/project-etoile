/**
 * The SqlExecutor on node:sqlite (docs/07 §3.3): for tests and tools. Not for the app (it uses
 * Tauri) and not part of the browser bundle (import it as `@etoile/persistence/node`).
 * @see docs/07_tech_architecture.md §3.3
 */
import { DatabaseSync } from 'node:sqlite';
import type { SqlExecutor, SqlRow, SqlStatement, SqlValue } from './index.ts';

/** Opens a database (':memory:' by default) with foreign keys on. */
export function nodeSqliteExecutor(path = ':memory:'): SqlExecutor & { close(): void } {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  const bind = (params: readonly SqlValue[] = []) => params as SqlValue[];
  return {
    // Plain objects (node:sqlite rows have a null prototype), like the Tauri executor's JSON.
    query: async (sql: string, params?: readonly SqlValue[]) =>
      db
        .prepare(sql)
        .all(...bind(params))
        .map((r) => ({ ...r }) as SqlRow),
    execBatch: async (statements: readonly SqlStatement[]) => {
      db.exec('BEGIN');
      try {
        for (const s of statements)
          try {
            db.prepare(s.sql).run(...bind(s.params));
          } catch (e) {
            // The statement in the message, as the Tauri executor does.
            throw new Error(`${(e as Error).message} (in: ${s.sql.replace(/\s+/g, ' ')})`, {
              cause: e,
            });
          }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    close: () => db.close(),
  };
}
