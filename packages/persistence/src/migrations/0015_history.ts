/**
 * Migration 0015 (T4-13): the league's history (docs/08 §10, docs/02 §12). One table of years and
 * one of final standings for the generated decade (D-18) and every finished season alike; awards
 * and records of the generated years by name (their stars are not players of the save); the Hall
 * of Fame with either a player of the save or a generated legend. Live records of the save's games
 * are read from the stats. The generated rows are made by the worker on first use.
 * @see docs/08_data_model.md §10, docs/02_gdd.md §12
 */
export const MIGRATION_0015: readonly string[] = [
  `CREATE TABLE league_years (
  year              INTEGER PRIMARY KEY,
  champion_team_id  INTEGER REFERENCES teams(team_id),
  runner_up_team_id INTEGER REFERENCES teams(team_id),
  generated         INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE TABLE history_standings (
  year           INTEGER NOT NULL,
  team_id        INTEGER NOT NULL REFERENCES teams(team_id),
  wins           INTEGER NOT NULL,
  losses         INTEGER NOT NULL,
  ties           INTEGER NOT NULL,
  pf             INTEGER NOT NULL,
  pa             INTEGER NOT NULL,
  division_place INTEGER NOT NULL,
  seed           INTEGER,
  playoff_result TEXT,
  PRIMARY KEY (year, team_id)
)`,
  `CREATE TABLE history_awards (
  year      INTEGER NOT NULL,
  type      TEXT    NOT NULL,
  name      TEXT    NOT NULL,
  position  TEXT    NOT NULL,
  team_id   INTEGER REFERENCES teams(team_id),
  player_id INTEGER REFERENCES players(player_id)
)`,
  `CREATE INDEX idx_history_awards_year ON history_awards(year, type)`,
  `CREATE TABLE history_records (
  scope    TEXT    NOT NULL,
  stat_key TEXT    NOT NULL,
  value    REAL    NOT NULL,
  name     TEXT    NOT NULL,
  team_id  INTEGER REFERENCES teams(team_id),
  year     INTEGER NOT NULL,
  PRIMARY KEY (scope, stat_key)
)`,
  `CREATE TABLE hall_of_fame (
  hof_id          INTEGER PRIMARY KEY,
  player_id       INTEGER REFERENCES players(player_id),
  name            TEXT    NOT NULL,
  position        TEXT    NOT NULL,
  primary_team_id INTEGER REFERENCES teams(team_id),
  inducted_year   INTEGER NOT NULL,
  career_value    REAL    NOT NULL,
  generated       INTEGER NOT NULL DEFAULT 0
)`,
];
