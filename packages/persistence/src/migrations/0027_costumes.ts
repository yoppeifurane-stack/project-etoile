/**
 * Migration 0027 (T6-15): outfits. `player_costumes` keeps the outfits a player has unlocked
 * (beyond those every player has from the start) and how; `player_dress` the one the GM chose for
 * her days off and nights.
 * @see docs/02_gdd.md §11.3, docs/08_data_model.md §9.1
 */
export const MIGRATION_0027: readonly string[] = [
  `CREATE TABLE player_costumes (
  player_id INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  outfit    TEXT    NOT NULL,
  source    TEXT    NOT NULL CHECK (source IN ('LEVEL', 'CHAMPION', 'EVENT', 'ETOILE')),
  date      TEXT    NOT NULL,
  PRIMARY KEY (player_id, outfit)
)`,
  `CREATE TABLE player_dress (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  outfit    TEXT    NOT NULL
)`,
];
