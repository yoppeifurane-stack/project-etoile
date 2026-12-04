/**
 * Migration 0025 (T6-11): knacks. `player_knacks` keeps a player's knack level by ability (1–5);
 * `knack_focus` the ability the GM points a player's knacks at (none: her nearest epiphany).
 * @see docs/02_gdd.md §11.10, docs/08_data_model.md §9.1
 */
export const MIGRATION_0025: readonly string[] = [
  `CREATE TABLE player_knacks (
  player_id  INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  ability_id TEXT    NOT NULL,
  level      INTEGER NOT NULL CHECK (level BETWEEN 1 AND 5),
  PRIMARY KEY (player_id, ability_id)
)`,
  `CREATE TABLE knack_focus (
  player_id  INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  ability_id TEXT    NOT NULL
)`,
];
