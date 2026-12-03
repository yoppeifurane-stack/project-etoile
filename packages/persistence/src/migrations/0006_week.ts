/**
 * Migration 0006 (T4-02): injuries that last across weeks (docs/08 §4). A player is out while
 * `resolved = 0` and `return_turn_index` is after the current turn.
 * @see docs/08_data_model.md §4, §13.1
 */
export const MIGRATION_0006: readonly string[] = [
  `CREATE TABLE injuries (
  injury_id         INTEGER PRIMARY KEY,
  player_id         INTEGER NOT NULL REFERENCES players(player_id),
  match_id          INTEGER REFERENCES matches(match_id),
  season_id         INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index        INTEGER NOT NULL,
  body_part         TEXT    NOT NULL,
  severity          TEXT    NOT NULL,
  weeks_out         INTEGER NOT NULL,
  return_turn_index INTEGER NOT NULL,
  resolved          INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE INDEX idx_injuries_active ON injuries(resolved, player_id)`,
];
