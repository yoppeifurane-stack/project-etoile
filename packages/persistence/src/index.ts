/**
 * @etoile/persistence — the only database interface the game uses (docs/07 §3.3). The desktop app
 * runs it over Tauri IPC (Rust rusqlite); tests and tools run it on node:sqlite (T3-02).
 * Schema, migrations and repositories come with T3-02.
 * @see docs/07_tech_architecture.md §3.3, docs/08_data_model.md
 */

/** A value SQLite stores: NULL, INTEGER/REAL, TEXT or BLOB. */
export type SqlValue = null | number | string | Uint8Array;

/** One statement of a batch. */
export interface SqlStatement {
  readonly sql: string;
  readonly params?: readonly SqlValue[];
}

/** A row by column name. */
export type SqlRow = Readonly<Record<string, SqlValue>>;

/** @see docs/07 §3.3 */
export interface SqlExecutor {
  /** Runs one query and returns its rows. */
  query(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]>;
  /** Runs the statements in one transaction (all or none). */
  execBatch(statements: readonly SqlStatement[]): Promise<void>;
}

export * from './migrate.ts';
export * from './world.ts';
export * from './league.ts';
export * from './match.ts';
export * from './visual.ts';
export * from './season.ts';
export * from './week.ts';
export * from './development.ts';
export * from './practice.ts';
export * from './contracts.ts';
export * from './learning/schema.ts';
export * from './learning/repo.ts';
export * from './learning/spend.ts';
export * from './learning/stats.ts';
export * from './learning/profile.ts';
export * from './learning/collab.ts';
export * from './learning/topics.ts';
export * from './learning/tailwind.ts';
export * from './learning/pairWords.ts';
export * from './learning/calendar.ts';
export * from './readCache.ts';
