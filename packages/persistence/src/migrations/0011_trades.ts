/**
 * Migration 0011 (T4-07): trades and what changes hands (docs/08 §6). Side A gives the A assets.
 * Draft picks join with T4-08.
 * @see docs/08_data_model.md §6, docs/02_gdd.md §7.5
 */
export const MIGRATION_0011: readonly string[] = [
  `CREATE TABLE trades (
  trade_id     INTEGER PRIMARY KEY,
  season_id    INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index   INTEGER NOT NULL,
  team_a_id    INTEGER NOT NULL REFERENCES teams(team_id),
  team_b_id    INTEGER NOT NULL REFERENCES teams(team_id),
  proposed_by  INTEGER NOT NULL REFERENCES teams(team_id),
  status       TEXT    NOT NULL,
  ai_eval_json TEXT
)`,
  `CREATE TABLE trade_assets (
  asset_id   INTEGER PRIMARY KEY,
  trade_id   INTEGER NOT NULL REFERENCES trades(trade_id) ON DELETE CASCADE,
  side       TEXT    NOT NULL,
  asset_type TEXT    NOT NULL,
  player_id  INTEGER REFERENCES players(player_id),
  pick_id    INTEGER
)`,
];
