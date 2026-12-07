/**
 * Migration 0035 (Phase 15, T15-09): the press conference after a club's game, once a game — the
 * right answers (0–3), the popularity it gave, and whether it was skipped (no penalty).
 * @see docs/08_data_model.md §9, docs/02_gdd.md §10.12 の7
 */
export const MIGRATION_0035: readonly string[] = [
  `CREATE TABLE press_conferences (
  match_id   INTEGER PRIMARY KEY,
  date       TEXT    NOT NULL,
  correct    INTEGER NOT NULL DEFAULT 0,
  popularity INTEGER NOT NULL DEFAULT 0,
  skipped    INTEGER NOT NULL DEFAULT 0
)`,
];
