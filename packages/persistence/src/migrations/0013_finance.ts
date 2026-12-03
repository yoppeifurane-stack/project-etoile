/**
 * Migration 0013 (T4-10): the ledger, the facilities and the loan (docs/08 §8), and the club's
 * scouting budget. The rows of an older save are made by the worker on first use.
 * @see docs/08_data_model.md §8, docs/02_gdd.md §8
 */
export const MIGRATION_0013: readonly string[] = [
  `CREATE TABLE finance_ledger (
  entry_id   INTEGER PRIMARY KEY,
  team_id    INTEGER NOT NULL REFERENCES teams(team_id),
  season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index INTEGER NOT NULL,
  category   TEXT    NOT NULL,
  amount_m   REAL    NOT NULL,
  memo       TEXT
)`,
  `CREATE INDEX idx_ledger_team_season ON finance_ledger(team_id, season_id)`,
  `CREATE TABLE facilities (
  team_id             INTEGER NOT NULL REFERENCES teams(team_id),
  kind                TEXT    NOT NULL,
  level               INTEGER NOT NULL,
  upgrading_to        INTEGER,
  complete_turn_index INTEGER,
  PRIMARY KEY (team_id, kind)
)`,
  `CREATE TABLE loans (
  team_id   INTEGER PRIMARY KEY REFERENCES teams(team_id),
  balance_m REAL NOT NULL,
  rate      REAL NOT NULL
)`,
  `ALTER TABLE teams ADD COLUMN scouting_budget_m REAL NOT NULL DEFAULT 4`,
];
