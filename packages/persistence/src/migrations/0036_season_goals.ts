/**
 * Migration 0036 (Phase 19, T19-01): the owner's goal of each season — its tier, how it ended
 * (MET / MISSED, none while it runs), whether the club was in the playoffs (kept at the year's end,
 * for the Bowl's streak), whether its reward was given and whether the GM saw its ceremony.
 * A save from before gets its current season's goal on first read (by its seasons played).
 * @see docs/08_data_model.md §9, docs/02_gdd.md §17.1
 */
export const MIGRATION_0036: readonly string[] = [
  `CREATE TABLE season_goals (
  year      INTEGER PRIMARY KEY,
  tier      TEXT    NOT NULL,
  result    TEXT    CHECK (result IN ('MET', 'MISSED')),
  met_turn  TEXT,
  playoffs  INTEGER,
  rewarded  INTEGER NOT NULL DEFAULT 0,
  shown     INTEGER NOT NULL DEFAULT 0
)`,
];
