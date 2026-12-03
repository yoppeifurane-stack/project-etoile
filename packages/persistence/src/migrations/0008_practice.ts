/**
 * Migration 0008 (T4-04): the team's weekly practice plan and each player's menu (docs/08 §8).
 * The latest plan of a team holds until it is changed.
 * @see docs/08_data_model.md §8, docs/02_gdd.md §9.6
 */
export const MIGRATION_0008: readonly string[] = [
  `CREATE TABLE training_plans (
  team_id          INTEGER NOT NULL REFERENCES teams(team_id),
  season_id        INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index       INTEGER NOT NULL,
  intensity        TEXT    NOT NULL,
  focus            TEXT    NOT NULL,
  unit_drills_json TEXT    NOT NULL,
  auto             INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (team_id, season_id, turn_index)
)`,
  `CREATE TABLE player_training (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  menu      TEXT    NOT NULL,
  auto      INTEGER NOT NULL DEFAULT 1
)`,
];
