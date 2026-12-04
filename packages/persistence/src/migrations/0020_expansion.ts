/**
 * Migration 0020 (T6-01, ADR-008): the expansion club's start. The club that left the league after
 * the generated decade is a former club (its history rows keep its id), so the history tables no
 * longer reference `teams`; the unique characters are linked to their players. Saves made before
 * Phase 6 are not migrated (see `PHASE6_SCHEMA`).
 * @see docs/02_gdd.md §4.3, §12, docs/08_data_model.md §9.1, §10
 */
export const MIGRATION_0020: readonly string[] = [
  `CREATE TABLE former_teams (
  team_id         INTEGER PRIMARY KEY,
  city            TEXT    NOT NULL,
  nickname        TEXT    NOT NULL,
  abbr            TEXT    NOT NULL UNIQUE,
  color_primary   TEXT    NOT NULL,
  color_secondary TEXT    NOT NULL,
  color_accent    TEXT,
  left_year       INTEGER NOT NULL
)`,
  `DROP TABLE league_years`,
  `DROP TABLE history_standings`,
  `DROP TABLE history_awards`,
  `DROP TABLE history_records`,
  `DROP TABLE hall_of_fame`,
  `CREATE TABLE league_years (
  year              INTEGER PRIMARY KEY,
  champion_team_id  INTEGER,
  runner_up_team_id INTEGER,
  generated         INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE TABLE history_standings (
  year           INTEGER NOT NULL,
  team_id        INTEGER NOT NULL,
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
  team_id   INTEGER,
  player_id INTEGER REFERENCES players(player_id)
)`,
  `CREATE INDEX idx_history_awards_year ON history_awards(year, type)`,
  `CREATE TABLE history_records (
  scope    TEXT    NOT NULL,
  stat_key TEXT    NOT NULL,
  value    REAL    NOT NULL,
  name     TEXT    NOT NULL,
  team_id  INTEGER,
  year     INTEGER NOT NULL,
  PRIMARY KEY (scope, stat_key)
)`,
  `CREATE TABLE hall_of_fame (
  hof_id          INTEGER PRIMARY KEY,
  player_id       INTEGER REFERENCES players(player_id),
  name            TEXT    NOT NULL,
  position        TEXT    NOT NULL,
  primary_team_id INTEGER,
  inducted_year   INTEGER NOT NULL,
  career_value    REAL    NOT NULL,
  generated       INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE TABLE characters (
  character_id INTEGER PRIMARY KEY,
  content_key  TEXT    NOT NULL UNIQUE,
  player_id    INTEGER UNIQUE REFERENCES players(player_id) ON DELETE SET NULL,
  role         TEXT    NOT NULL
)`,
];
