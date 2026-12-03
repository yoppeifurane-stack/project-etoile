/**
 * Migration 0007 (T4-03): the hidden caps and the experience of growth, and the attribute history
 * kept at O1 (docs/08 §4). Players of older saves get their caps the first week they grow.
 * @see docs/08_data_model.md §4, docs/02_gdd.md §6.2
 */
export const MIGRATION_0007: readonly string[] = [
  `CREATE TABLE player_attribute_caps (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  caps_json TEXT NOT NULL
)`,
  `CREATE TABLE player_attribute_exp (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  exp_json  TEXT NOT NULL
)`,
  `CREATE TABLE player_attribute_history (
  player_id  INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_code  TEXT    NOT NULL,
  attrs_json TEXT    NOT NULL,
  ovr        INTEGER NOT NULL,
  PRIMARY KEY (player_id, season_id, turn_code)
)`,
  `ALTER TABLE players ADD COLUMN retired_season_id INTEGER REFERENCES seasons(season_id)`,
];
