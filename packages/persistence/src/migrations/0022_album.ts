/**
 * Migration 0022 (T6-07, ADR-008): the album and the recollection. The pictures seen on the stage
 * and in the events (and the memorial pictures, T6-13), once each, with the day they were first
 * seen; the events read (replayed without effects).
 * @see docs/02_gdd.md §11.12, docs/08_data_model.md §9.1
 */
export const MIGRATION_0022: readonly string[] = [
  `CREATE TABLE album_pictures (
  asset_hash    TEXT    PRIMARY KEY,
  player_id     INTEGER REFERENCES players(player_id) ON DELETE SET NULL,
  character_key TEXT,
  variant       TEXT    NOT NULL DEFAULT '',
  kind          TEXT    NOT NULL DEFAULT 'STAGE' CHECK (kind IN ('STAGE', 'EVENT', 'MEMORIAL')),
  first_date    TEXT    NOT NULL
)`,
  `CREATE TABLE seen_events (
  event_id      TEXT PRIMARY KEY,
  character_key TEXT,
  first_date    TEXT NOT NULL,
  times         INTEGER NOT NULL DEFAULT 1
)`,
];
