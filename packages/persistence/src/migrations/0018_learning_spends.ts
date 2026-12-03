/**
 * Migration 0018 (T5-04): the learning points used in this save, matched with learning.db's
 * `wallet_ledger` by `ref` (the two-phase spend, docs/08 §11.1).
 * @see docs/08_data_model.md §8, §11.1
 */
export const MIGRATION_0018: readonly string[] = [
  `CREATE TABLE learning_spends (
  spend_id    INTEGER PRIMARY KEY,
  ref         TEXT    NOT NULL UNIQUE,
  team_id     INTEGER NOT NULL REFERENCES teams(team_id),
  season_id   INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index  INTEGER NOT NULL,
  point_type  TEXT    NOT NULL,
  amount      REAL    NOT NULL,
  action      TEXT    NOT NULL,
  target_json TEXT    NOT NULL,
  status      TEXT    NOT NULL
)`,
  `CREATE INDEX idx_learning_spends_turn ON learning_spends(season_id, turn_index)`,
];
