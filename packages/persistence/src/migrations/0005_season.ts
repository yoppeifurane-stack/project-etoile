/**
 * Migration 0005 (T4-01): the awards (docs/08 §7, docs/02 §5.5). The season's turns live in
 * `save_meta` (`turn_index`, `turn_code`, `current_season_id`) and the playoff games in `matches`
 * (kind `PLAYOFF`), which were already there.
 * @see docs/08_data_model.md §7
 */
export const MIGRATION_0005: readonly string[] = [
  `CREATE TABLE awards (
  award_id   INTEGER PRIMARY KEY,
  season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  type       TEXT    NOT NULL,
  week_no    INTEGER,
  rank       INTEGER NOT NULL DEFAULT 1,
  player_id  INTEGER REFERENCES players(player_id),
  team_id    INTEGER REFERENCES teams(team_id),
  staff_id   INTEGER,
  value_json TEXT
)`,
  `CREATE INDEX idx_awards_season ON awards(season_id, type)`,
];
