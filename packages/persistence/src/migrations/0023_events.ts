/**
 * Migration 0023 (T6-09, ADR-008): affinity, the events and the story flags. `relationships` keeps
 * each player's affinity with the GM (unique characters and generated players alike); `event_log`
 * every event that happened (repeatable ones too); `story_flags` the save's and the players'
 * flags; `pending_event` the event on the stage until its choice is made (it survives a reload).
 * @see docs/02_gdd.md §11.4, §11.8, docs/08_data_model.md §9.1
 */
export const MIGRATION_0023: readonly string[] = [
  `CREATE TABLE relationships (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  points    INTEGER NOT NULL DEFAULT 0,
  level     INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 5)
)`,
  `CREATE TABLE event_log (
  log_id       INTEGER PRIMARY KEY,
  event_id     TEXT    NOT NULL,
  date         TEXT    NOT NULL,
  slot         TEXT    NOT NULL,
  cast_json    TEXT    NOT NULL,
  choice       TEXT,
  refused      INTEGER NOT NULL DEFAULT 0,
  effects_json TEXT    NOT NULL DEFAULT '{}'
)`,
  `CREATE INDEX idx_event_log_event ON event_log(event_id, date)`,
  `CREATE TABLE story_flags (
  scope TEXT    NOT NULL,
  flag  TEXT    NOT NULL,
  value INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (scope, flag)
)`,
  `CREATE TABLE pending_event (
  id        INTEGER PRIMARY KEY CHECK (id = 1),
  event_id  TEXT    NOT NULL,
  trigger   TEXT    NOT NULL,
  cast_json TEXT    NOT NULL,
  date      TEXT    NOT NULL,
  slot      TEXT    NOT NULL
)`,
];
