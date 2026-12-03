/**
 * Migration 0012 (T4-08): scouting and the draft (docs/08 §7). The class of a year is players with
 * status `PROSPECT` and a `prospects` row. Picks are keyed by the draft's year (its season does not
 * exist yet while the class is scouted). Scouts are slots per club until the staff (T4-11).
 * @see docs/08_data_model.md §7, docs/02_gdd.md §7.2–7.3
 */
export const MIGRATION_0012: readonly string[] = [
  `ALTER TABLE players ADD COLUMN draft_season_id INTEGER REFERENCES seasons(season_id)`,
  `ALTER TABLE players ADD COLUMN draft_round INTEGER`,
  `ALTER TABLE players ADD COLUMN draft_pick INTEGER`,
  `ALTER TABLE players ADD COLUMN draft_team_id INTEGER REFERENCES teams(team_id)`,
  `CREATE TABLE prospects (
  player_id  INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  draft_year INTEGER NOT NULL,
  udfa       INTEGER NOT NULL DEFAULT 0,
  combine    INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE INDEX idx_prospects_year ON prospects(draft_year)`,
  `CREATE TABLE scout_assignments (
  team_id      INTEGER NOT NULL REFERENCES teams(team_id),
  slot         INTEGER NOT NULL,
  target_type  TEXT    NOT NULL,
  target_value TEXT    NOT NULL,
  PRIMARY KEY (team_id, slot)
)`,
  `CREATE TABLE scouting_knowledge (
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  player_id INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  level     INTEGER NOT NULL DEFAULT 0,
  points    REAL    NOT NULL DEFAULT 0,
  est_json  TEXT,
  revealed_abilities_json TEXT,
  updated_turn_index INTEGER NOT NULL,
  PRIMARY KEY (team_id, player_id)
)`,
  `CREATE TABLE draft_picks (
  pick_id          INTEGER PRIMARY KEY,
  year             INTEGER NOT NULL,
  round            INTEGER NOT NULL,
  pick_no          INTEGER,
  original_team_id INTEGER NOT NULL REFERENCES teams(team_id),
  current_team_id  INTEGER NOT NULL REFERENCES teams(team_id),
  player_id        INTEGER REFERENCES players(player_id)
)`,
  `CREATE INDEX idx_draft_picks_year ON draft_picks(year, round, pick_no)`,
  `CREATE TABLE draft_board (
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  year      INTEGER NOT NULL,
  player_id INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  rank      INTEGER NOT NULL,
  PRIMARY KEY (team_id, year, player_id)
)`,
];
