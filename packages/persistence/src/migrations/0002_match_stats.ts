/**
 * Migration 0002 (T3-10): the drive chart and the player statistics of every game (docs/08 §5).
 * `match_drives` adds `end_ball_on` (the chart draws each drive from start to end); `match_plays`
 * adds the play kind, the drive number and the score after the play (the key plays list).
 * @see docs/08_data_model.md §5
 */
export const MIGRATION_0002: readonly string[] = [
  `CREATE TABLE match_drives (
  match_id      INTEGER NOT NULL REFERENCES matches(match_id) ON DELETE CASCADE,
  drive_no      INTEGER NOT NULL,
  team_id       INTEGER NOT NULL REFERENCES teams(team_id),
  start_ball_on INTEGER NOT NULL,
  end_ball_on   INTEGER NOT NULL,
  start_period  INTEGER NOT NULL,
  start_clock   INTEGER NOT NULL,
  plays         INTEGER NOT NULL,
  yards         INTEGER NOT NULL,
  time_sec      INTEGER NOT NULL,
  result        TEXT    NOT NULL,
  PRIMARY KEY (match_id, drive_no)
)`,
  `CREATE TABLE match_player_stats (
  match_id  INTEGER NOT NULL REFERENCES matches(match_id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(player_id),
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  snaps_off INTEGER DEFAULT 0, snaps_def INTEGER DEFAULT 0, snaps_st INTEGER DEFAULT 0,
  pass_att INTEGER DEFAULT 0, pass_cmp INTEGER DEFAULT 0, pass_yds INTEGER DEFAULT 0,
  pass_td INTEGER DEFAULT 0, pass_int INTEGER DEFAULT 0, sacked INTEGER DEFAULT 0,
  rush_att INTEGER DEFAULT 0, rush_yds INTEGER DEFAULT 0, rush_td INTEGER DEFAULT 0,
  fumbles INTEGER DEFAULT 0, fumbles_lost INTEGER DEFAULT 0, broken_tackles INTEGER DEFAULT 0,
  targets INTEGER DEFAULT 0, rec INTEGER DEFAULT 0, rec_yds INTEGER DEFAULT 0,
  rec_td INTEGER DEFAULT 0, yac INTEGER DEFAULT 0, drops INTEGER DEFAULT 0,
  tackles INTEGER DEFAULT 0, tfl INTEGER DEFAULT 0, sacks REAL DEFAULT 0, qb_hits INTEGER DEFAULT 0,
  ints INTEGER DEFAULT 0, pd INTEGER DEFAULT 0, ff INTEGER DEFAULT 0, fr INTEGER DEFAULT 0,
  def_td INTEGER DEFAULT 0, pressures INTEGER DEFAULT 0, missed_tackles INTEGER DEFAULT 0,
  fg_att INTEGER DEFAULT 0, fg_made INTEGER DEFAULT 0, fg_long INTEGER DEFAULT 0,
  xp_att INTEGER DEFAULT 0, xp_made INTEGER DEFAULT 0,
  punts INTEGER DEFAULT 0, punt_yds INTEGER DEFAULT 0,
  kr INTEGER DEFAULT 0, kr_yds INTEGER DEFAULT 0, pr INTEGER DEFAULT 0, pr_yds INTEGER DEFAULT 0,
  penalties INTEGER DEFAULT 0, epa REAL DEFAULT 0,
  PRIMARY KEY (match_id, player_id)
)`,
  `CREATE INDEX idx_mps_player ON match_player_stats(player_id)`,
  `ALTER TABLE match_plays ADD COLUMN play_kind TEXT`,
  `ALTER TABLE match_plays ADD COLUMN drive_no INTEGER`,
  `ALTER TABLE match_plays ADD COLUMN home_score INTEGER`,
  `ALTER TABLE match_plays ADD COLUMN away_score INTEGER`,
];
