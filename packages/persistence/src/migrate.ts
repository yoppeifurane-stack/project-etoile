/**
 * Migrations (docs/08 §15): `PRAGMA user_version` is the schema version; each pending migration
 * runs in one batch together with the new version, so a failed migration leaves the save as it
 * was. (The backup copy before a migration is the app's job, docs/08 §15.)
 * @see docs/08_data_model.md §15
 */
import type { SqlExecutor } from './index.ts';
import { MIGRATION_0001 } from './migrations/0001_phase3.ts';
import { MIGRATION_0002 } from './migrations/0002_match_stats.ts';
import { MIGRATION_0003 } from './migrations/0003_appearance.ts';
import { MIGRATION_0004 } from './migrations/0004_visual.ts';
import { MIGRATION_0005 } from './migrations/0005_season.ts';
import { MIGRATION_0006 } from './migrations/0006_week.ts';
import { MIGRATION_0007 } from './migrations/0007_development.ts';
import { MIGRATION_0008 } from './migrations/0008_practice.ts';
import { MIGRATION_0009 } from './migrations/0009_contracts.ts';
import { MIGRATION_0010 } from './migrations/0010_fa.ts';
import { MIGRATION_0011 } from './migrations/0011_trades.ts';
import { MIGRATION_0012 } from './migrations/0012_draft.ts';
import { MIGRATION_0013 } from './migrations/0013_finance.ts';
import { MIGRATION_0014 } from './migrations/0014_staff.ts';
import { MIGRATION_0015 } from './migrations/0015_history.ts';
import { MIGRATION_0016 } from './migrations/0016_gm_cycle.ts';
import { MIGRATION_0017 } from './migrations/0017_news.ts';

/** Migrations in order; index + 1 is the version each one brings. */
export const MIGRATIONS: readonly (readonly string[])[] = [
  MIGRATION_0001,
  MIGRATION_0002,
  MIGRATION_0003,
  MIGRATION_0004,
  MIGRATION_0005,
  MIGRATION_0006,
  MIGRATION_0007,
  MIGRATION_0008,
  MIGRATION_0009,
  MIGRATION_0010,
  MIGRATION_0011,
  MIGRATION_0012,
  MIGRATION_0013,
  MIGRATION_0014,
  MIGRATION_0015,
  MIGRATION_0016,
  MIGRATION_0017,
];

/** The schema version of the latest migration. */
export const SCHEMA_VERSION = MIGRATIONS.length;

/** The save's schema version (0 = empty). */
export async function schemaVersion(db: SqlExecutor): Promise<number> {
  const [row] = await db.query('PRAGMA user_version');
  return Number(row?.['user_version'] ?? 0);
}

/**
 * Brings the save up to SCHEMA_VERSION; returns the versions applied. A save newer than this
 * build is refused.
 */
export async function migrate(db: SqlExecutor): Promise<number[]> {
  const from = await schemaVersion(db);
  if (from > SCHEMA_VERSION)
    throw new Error(`the save is schema ${from}, newer than this build (${SCHEMA_VERSION})`);
  const applied: number[] = [];
  for (let v = from + 1; v <= SCHEMA_VERSION; v++) {
    await db.execBatch([
      ...MIGRATIONS[v - 1]!.map((sql) => ({ sql })),
      { sql: `PRAGMA user_version = ${v}` },
    ]);
    applied.push(v);
  }
  return applied;
}
