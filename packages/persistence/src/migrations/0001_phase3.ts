/**
 * Migration 0001 (T3-02): the tables Phase 3 needs (docs/08 §3–5, §8; ADR-004 conferences):
 * the save's meta, the league, clubs and season, players with their attributes, position fit,
 * abilities and chemistry, depth charts, playbooks and game plans, matches with their plays and
 * team statistics. Later phases add their tables in later migrations.
 * @see docs/08_data_model.md
 */
import { ATTR_CODES } from '@etoile/engine';

/** The 48 attribute columns, from the engine's list (docs/04 §2), so they cannot drift. */
const attrColumns = ATTR_CODES.map((c) => `  ${c} INTEGER NOT NULL,`).join('\n');

export const MIGRATION_0001: readonly string[] = [
  `CREATE TABLE leagues (
  league_id    INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  short_name   TEXT NOT NULL,
  founded_year INTEGER NOT NULL
)`,
  `CREATE TABLE conferences (
  conference_id INTEGER PRIMARY KEY,
  league_id     INTEGER NOT NULL REFERENCES leagues(league_id),
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL
)`,
  `CREATE TABLE divisions (
  division_id   INTEGER PRIMARY KEY,
  conference_id INTEGER NOT NULL REFERENCES conferences(conference_id),
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL
)`,
  `CREATE TABLE teams (
  team_id          INTEGER PRIMARY KEY,
  league_id        INTEGER NOT NULL REFERENCES leagues(league_id),
  division_id      INTEGER NOT NULL REFERENCES divisions(division_id),
  city             TEXT NOT NULL,
  nickname         TEXT NOT NULL,
  abbr             TEXT NOT NULL UNIQUE,
  color_primary    TEXT NOT NULL,
  color_secondary  TEXT NOT NULL,
  color_accent     TEXT,
  logo_asset       TEXT,
  is_main          INTEGER NOT NULL DEFAULT 0,
  is_user          INTEGER NOT NULL DEFAULT 0,
  ai_mode          TEXT NOT NULL DEFAULT 'BALANCED',
  personality      TEXT NOT NULL,
  market_size      INTEGER NOT NULL DEFAULT 3,
  popularity       INTEGER NOT NULL DEFAULT 50,
  cash_m           REAL    NOT NULL DEFAULT 50,
  offense_identity TEXT    NOT NULL DEFAULT 'BALANCED',
  defense_identity TEXT    NOT NULL DEFAULT 'BALANCED',
  scheme_fam_off   REAL    NOT NULL DEFAULT 50,
  scheme_fam_def   REAL    NOT NULL DEFAULT 50,
  stadium_capacity INTEGER NOT NULL DEFAULT 65000
)`,
  `CREATE TABLE seasons (
  season_id         INTEGER PRIMARY KEY,
  league_id         INTEGER NOT NULL REFERENCES leagues(league_id),
  year              INTEGER NOT NULL,
  salary_cap_m      REAL    NOT NULL DEFAULT 200,
  cap_floor_m       REAL    NOT NULL DEFAULT 170,
  champion_team_id  INTEGER REFERENCES teams(team_id),
  runner_up_team_id INTEGER REFERENCES teams(team_id),
  summary_ja        TEXT,
  UNIQUE (league_id, year)
)`,
  `CREATE TABLE save_meta (
  id                INTEGER PRIMARY KEY CHECK (id = 1),
  schema_version    INTEGER NOT NULL,
  content_version   TEXT    NOT NULL,
  engine_version    TEXT    NOT NULL,
  balance_version   TEXT    NOT NULL,
  master_seed       TEXT    NOT NULL,
  user_team_id      INTEGER NOT NULL REFERENCES teams(team_id),
  current_season_id INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index        INTEGER NOT NULL,
  turn_code         TEXT    NOT NULL,
  turn_stage        TEXT    NOT NULL,
  difficulty        TEXT    NOT NULL,
  ironman           INTEGER NOT NULL DEFAULT 0,
  settings_json     TEXT    NOT NULL,
  created_at        TEXT    NOT NULL,
  updated_at        TEXT    NOT NULL
)`,
  `CREATE TABLE players (
  player_id         INTEGER PRIMARY KEY,
  first_name        TEXT NOT NULL,
  last_name         TEXT NOT NULL,
  birth_year        INTEGER NOT NULL,
  hometown          TEXT,
  region            TEXT NOT NULL,
  native_lang       TEXT NOT NULL DEFAULT 'en',
  height_cm         INTEGER NOT NULL,
  weight_kg         INTEGER NOT NULL,
  handedness        TEXT NOT NULL DEFAULT 'R',
  position          TEXT NOT NULL,
  archetype         TEXT NOT NULL,
  status            TEXT NOT NULL,
  team_id           INTEGER REFERENCES teams(team_id),
  jersey_no         INTEGER,
  growth_type       TEXT NOT NULL,
  potential_grade   TEXT NOT NULL,
  personality       TEXT NOT NULL,
  condition         TEXT NOT NULL DEFAULT 'NORMAL',
  season_fatigue    REAL    NOT NULL DEFAULT 0,
  morale            INTEGER NOT NULL DEFAULT 60,
  popularity        INTEGER NOT NULL DEFAULT 10,
  is_unique         INTEGER NOT NULL DEFAULT 0,
  created_season_id INTEGER REFERENCES seasons(season_id),
  portrait_seed     INTEGER NOT NULL,
  portrait_json     TEXT
)`,
  `CREATE INDEX idx_players_team_status ON players(team_id, status)`,
  `CREATE TABLE player_attributes (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
${attrColumns}
  ovr INTEGER NOT NULL,
  updated_turn_index INTEGER NOT NULL
)`,
  `CREATE TABLE player_position_fit (
  player_id   INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  position    TEXT    NOT NULL,
  proficiency INTEGER NOT NULL,
  PRIMARY KEY (player_id, position)
)`,
  `CREATE TABLE player_abilities (
  player_id          INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  ability_id         TEXT    NOT NULL,
  slot               INTEGER NOT NULL,
  acquired_season_id INTEGER REFERENCES seasons(season_id),
  acquired_via       TEXT    NOT NULL,
  PRIMARY KEY (player_id, ability_id)
)`,
  `CREATE TABLE chemistry (
  player_a_id INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  player_b_id INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL,
  value       REAL    NOT NULL,
  updated_turn_index INTEGER NOT NULL,
  CHECK (player_a_id < player_b_id),
  PRIMARY KEY (player_a_id, player_b_id, kind)
)`,
  `CREATE TABLE depth_charts (
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  slot      TEXT    NOT NULL,
  depth     INTEGER NOT NULL,
  player_id INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, slot, depth)
)`,
  `CREATE TABLE team_playbooks (
  team_id INTEGER NOT NULL REFERENCES teams(team_id),
  side    TEXT    NOT NULL,
  play_id TEXT    NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  weight  INTEGER NOT NULL DEFAULT 3,
  PRIMARY KEY (team_id, side, play_id)
)`,
  `CREATE TABLE gameplans (
  gameplan_id        INTEGER PRIMARY KEY,
  team_id            INTEGER NOT NULL REFERENCES teams(team_id),
  match_id           INTEGER REFERENCES matches(match_id),
  opponent_team_id   INTEGER REFERENCES teams(team_id),
  plan_json          TEXT    NOT NULL,
  updated_turn_index INTEGER NOT NULL
)`,
  `CREATE TABLE matches (
  match_id            INTEGER PRIMARY KEY,
  season_id           INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_code           TEXT    NOT NULL,
  kind                TEXT    NOT NULL,
  home_team_id        INTEGER NOT NULL REFERENCES teams(team_id),
  away_team_id        INTEGER NOT NULL REFERENCES teams(team_id),
  neutral             INTEGER NOT NULL DEFAULT 0,
  status              TEXT    NOT NULL,
  seed                TEXT    NOT NULL,
  engine_version      TEXT,
  content_version     TEXT,
  balance_version     TEXT,
  home_score          INTEGER,
  away_score          INTEGER,
  overtime            INTEGER,
  result_checksum     TEXT,
  halftime_state_json TEXT
)`,
  `CREATE INDEX idx_matches_season_turn ON matches(season_id, turn_code)`,
  `CREATE TABLE match_plays (
  match_id         INTEGER NOT NULL REFERENCES matches(match_id) ON DELETE CASCADE,
  play_no          INTEGER NOT NULL,
  period           INTEGER NOT NULL,
  clock_sec        INTEGER NOT NULL,
  offense_team_id  INTEGER NOT NULL REFERENCES teams(team_id),
  down             INTEGER,
  distance         INTEGER,
  ball_on          INTEGER NOT NULL,
  off_formation    TEXT,
  off_play         TEXT,
  audible_play     TEXT,
  def_front        TEXT,
  def_coverage     TEXT,
  def_blitz        TEXT,
  disguised_as     TEXT,
  result_type      TEXT    NOT NULL,
  yards            INTEGER NOT NULL DEFAULT 0,
  first_down       INTEGER NOT NULL DEFAULT 0,
  score_type       TEXT,
  turnover_type    TEXT,
  passer_id        INTEGER, target_id INTEGER, carrier_id INTEGER,
  defender_id      INTEGER, pressurer_id INTEGER,
  tacklers_json    TEXT,
  key_factors_json TEXT,
  probs_json       TEXT,
  abilities_json   TEXT,
  epa              REAL,
  text_ja          TEXT    NOT NULL,
  is_key           INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (match_id, play_no)
)`,
  `CREATE TABLE match_team_stats (
  match_id INTEGER NOT NULL REFERENCES matches(match_id) ON DELETE CASCADE,
  team_id  INTEGER NOT NULL REFERENCES teams(team_id),
  points INTEGER, first_downs INTEGER, plays INTEGER, total_yards INTEGER,
  pass_yards INTEGER, rush_yards INTEGER, third_att INTEGER, third_conv INTEGER,
  fourth_att INTEGER, fourth_conv INTEGER, rz_att INTEGER, rz_td INTEGER,
  turnovers INTEGER, penalties INTEGER, penalty_yards INTEGER, top_sec INTEGER,
  sacks_allowed INTEGER, epa_total REAL,
  PRIMARY KEY (match_id, team_id)
)`,
];
