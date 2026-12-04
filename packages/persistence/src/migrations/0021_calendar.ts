/**
 * Migration 0021 (T6-03, ADR-008): the year by the day. The save's date and slot, the actions of
 * the nights and days off, the preseason games (exhibitions: not in the standings or the stats)
 * and the game's settings (key → value; T6-12 adds the others).
 * @see docs/02_gdd.md §16, docs/08_data_model.md §9.1
 */
export const MIGRATION_0021: readonly string[] = [
  `CREATE TABLE calendar_state (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  date TEXT    NOT NULL,
  slot TEXT    NOT NULL CHECK (slot IN ('DAY', 'NIGHT'))
)`,
  `CREATE TABLE day_log (
  date   TEXT NOT NULL,
  slot   TEXT NOT NULL,
  action TEXT NOT NULL,
  PRIMARY KEY (date, slot)
)`,
  `CREATE TABLE preseason_games (
  year             INTEGER NOT NULL,
  game_no          INTEGER NOT NULL,
  date             TEXT    NOT NULL,
  opponent_team_id INTEGER NOT NULL REFERENCES teams(team_id),
  is_home          INTEGER NOT NULL,
  user_score       INTEGER NOT NULL,
  opponent_score   INTEGER NOT NULL,
  PRIMARY KEY (year, game_no)
)`,
  `CREATE TABLE game_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
)`,
];
