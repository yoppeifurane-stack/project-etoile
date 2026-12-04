/**
 * A read cache over a SqlExecutor (T7-02, docs/07 §10): the same SELECT with the same parameters
 * returns the rows it returned last, until anything is written. A turn reads the same rows many
 * times (the clubs, the players, the turn) before its one batch of writes; in the app every read
 * is a round trip to the Rust store. Every row handed out is a fresh copy, so a caller changing
 * one cannot change what the next caller reads. `clear()` drops everything (the worker calls it
 * at the start of every job, in case the database was changed or replaced from outside).
 * @see docs/07_tech_architecture.md §10
 */
import type { SqlExecutor, SqlRow, SqlStatement, SqlValue } from './index.ts';

const READ = /^\s*(SELECT|WITH)\b/i;

/** The executor with the cache, and how many reads it answered itself. */
export function cachedReads(inner: SqlExecutor): SqlExecutor & {
  clear(): void;
  readonly stats: { hits: number; misses: number };
} {
  const cache = new Map<string, readonly SqlRow[]>();
  const stats = { hits: 0, misses: 0 };
  /** Bumped by every write and clear: a read that was in flight across one is not kept. */
  let generation = 0;
  const drop = () => {
    generation++;
    cache.clear();
  };
  const copy = (rows: readonly SqlRow[]): SqlRow[] => rows.map((r) => ({ ...r }));
  return {
    query: async (sql: string, params: readonly SqlValue[] = []) => {
      if (!READ.test(sql)) {
        drop();
        try {
          return await inner.query(sql, params);
        } finally {
          drop();
        }
      }
      // Parameters by type, so 1 and '1' stay apart.
      const key = `${sql}\u0000${JSON.stringify(params.map((p) => (typeof p === 'string' ? `s${p}` : p)))}`;
      const hit = cache.get(key);
      if (hit) {
        stats.hits++;
        return copy(hit);
      }
      stats.misses++;
      const before = generation;
      const rows = await inner.query(sql, params);
      if (generation === before) cache.set(key, copy(rows));
      return rows;
    },
    execBatch: async (statements: readonly SqlStatement[]) => {
      drop();
      try {
        await inner.execBatch(statements);
      } finally {
        drop();
      }
    },
    clear: drop,
    stats,
  };
}
