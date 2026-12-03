/**
 * Migration 0014 (T4-11): the staff (docs/08 §6). A club's scouts are its SCOUT rows; the scouting
 * slots of `scout_assignments` (T4-08) follow them in `staff_id` order. The rows are made by the
 * worker on first use (a new league, or an older save).
 * @see docs/08_data_model.md §6, docs/02_gdd.md §8.6
 */
export const MIGRATION_0014: readonly string[] = [
  `CREATE TABLE staff (
  staff_id         INTEGER PRIMARY KEY,
  first_name       TEXT NOT NULL,
  last_name        TEXT NOT NULL,
  birth_year       INTEGER NOT NULL,
  role             TEXT NOT NULL,
  team_id          INTEGER REFERENCES teams(team_id),
  former_player_id INTEGER REFERENCES players(player_id),
  ratings_json     TEXT NOT NULL,
  teachable_json   TEXT NOT NULL DEFAULT '[]',
  personality      TEXT NOT NULL,
  salary_m         REAL NOT NULL,
  contract_years   INTEGER NOT NULL,
  contract_start_season_id INTEGER REFERENCES seasons(season_id),
  status           TEXT NOT NULL
)`,
  `CREATE INDEX idx_staff_team ON staff(team_id, role)`,
];
