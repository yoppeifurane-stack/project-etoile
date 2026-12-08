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
import { MIGRATION_0018 } from './migrations/0018_learning_spends.ts';
import { MIGRATION_0019 } from './migrations/0019_teaching.ts';
import { MIGRATION_0020 } from './migrations/0020_expansion.ts';
import { MIGRATION_0021 } from './migrations/0021_calendar.ts';
import { MIGRATION_0022 } from './migrations/0022_album.ts';
import { MIGRATION_0023 } from './migrations/0023_events.ts';
import { MIGRATION_0024 } from './migrations/0024_outings.ts';
import { MIGRATION_0025 } from './migrations/0025_knacks.ts';
import { MIGRATION_0026 } from './migrations/0026_memorials.ts';
import { MIGRATION_0027 } from './migrations/0027_costumes.ts';
import { MIGRATION_0028 } from './migrations/0028_knack_points.ts';
import { MIGRATION_0029 } from './migrations/0029_dead_cap_next.ts';
import { MIGRATION_0030 } from './migrations/0030_practice_levels.ts';
import { MIGRATION_0031 } from './migrations/0031_venue_visits.ts';
import { MIGRATION_0032 } from './migrations/0032_scene_letters.ts';
import { MIGRATION_0033 } from './migrations/0033_messages.ts';
import { MIGRATION_0034 } from './migrations/0034_liked_topic.ts';
import { MIGRATION_0035 } from './migrations/0035_press.ts';
import { MIGRATION_0036 } from './migrations/0036_season_goals.ts';
import { MIGRATION_0037 } from './migrations/0037_club_chapters.ts';
import { MIGRATION_0038 } from './migrations/0038_short_talk.ts';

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
  MIGRATION_0018,
  MIGRATION_0019,
  MIGRATION_0020,
  MIGRATION_0021,
  MIGRATION_0022,
  MIGRATION_0023,
  MIGRATION_0024,
  MIGRATION_0025,
  MIGRATION_0026,
  MIGRATION_0027,
  MIGRATION_0028,
  MIGRATION_0029,
  MIGRATION_0030,
  MIGRATION_0031,
  MIGRATION_0032,
  MIGRATION_0033,
  MIGRATION_0034,
  MIGRATION_0035,
  MIGRATION_0036,
  MIGRATION_0037,
  MIGRATION_0038,
];

/**
 * The first schema of Phase 6 (ADR-008): a save made before it (Phase 4–5) is refused with
 * `OldFormatError` instead of migrated (the expansion start and the history changed).
 */
export const PHASE6_SCHEMA = 20;

/** A save from before Phase 6 (ADR-008: 「旧形式のため読み込めません」). */
export class OldFormatError extends Error {
  readonly version: number;
  constructor(version: number) {
    super(`OLD_FORMAT: schema ${version} is from before Phase 6`);
    this.name = 'OldFormatError';
    this.version = version;
  }
}

/** The schema version of the latest migration. */
export const SCHEMA_VERSION = MIGRATIONS.length;

/** The save's schema version (0 = empty). */
export async function schemaVersion(db: SqlExecutor): Promise<number> {
  const [row] = await db.query('PRAGMA user_version');
  return Number(row?.['user_version'] ?? 0);
}

/**
 * Brings the database up to the last of `migrations` (a save's by default; learning.db has its
 * own); returns the versions applied. A database newer than this build is refused.
 */
export async function migrate(
  db: SqlExecutor,
  migrations: readonly (readonly string[])[] = MIGRATIONS,
): Promise<number[]> {
  const from = await schemaVersion(db);
  const latest = migrations.length;
  if (from > latest)
    throw new Error(`the database is schema ${from}, newer than this build (${latest})`);
  // A save of Phase 4–5 is not brought up (ADR-008); learning.db has its own migrations.
  if (migrations === MIGRATIONS && from > 0 && from < PHASE6_SCHEMA) throw new OldFormatError(from);
  const applied: number[] = [];
  for (let v = from + 1; v <= latest; v++) {
    await db.execBatch([
      ...migrations[v - 1]!.map((sql) => ({ sql })),
      { sql: `PRAGMA user_version = ${v}` },
    ]);
    applied.push(v);
  }
  return applied;
}
