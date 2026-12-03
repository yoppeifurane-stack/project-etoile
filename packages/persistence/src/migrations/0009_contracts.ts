/**
 * Migration 0009 (T4-05): contracts, dead money and negotiations (docs/08 §6). A contract covers
 * the seasons from its start for `years` seasons. Saves made before get their contracts the first
 * time the game needs them. The cap of every season is set from content/economy.json then.
 * @see docs/08_data_model.md §6, docs/02_gdd.md §8.4
 */
export const MIGRATION_0009: readonly string[] = [
  `CREATE TABLE contracts (
  contract_id       INTEGER PRIMARY KEY,
  player_id         INTEGER NOT NULL REFERENCES players(player_id),
  team_id           INTEGER NOT NULL REFERENCES teams(team_id),
  type              TEXT    NOT NULL,
  start_season_id   INTEGER NOT NULL REFERENCES seasons(season_id),
  years             INTEGER NOT NULL,
  salary_m          REAL    NOT NULL,
  guarantee_pct     INTEGER NOT NULL,
  option_year       INTEGER NOT NULL DEFAULT 0,
  status            TEXT    NOT NULL,
  signed_turn_index INTEGER NOT NULL
)`,
  `CREATE UNIQUE INDEX uq_active_contract ON contracts(player_id) WHERE status = 'ACTIVE'`,
  `CREATE TABLE dead_cap (
  entry_id  INTEGER PRIMARY KEY,
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  season_id INTEGER NOT NULL REFERENCES seasons(season_id),
  player_id INTEGER NOT NULL REFERENCES players(player_id),
  amount_m  REAL    NOT NULL,
  reason    TEXT    NOT NULL
)`,
  `CREATE TABLE negotiations (
  negotiation_id  INTEGER PRIMARY KEY,
  player_id       INTEGER NOT NULL REFERENCES players(player_id),
  team_id         INTEGER NOT NULL REFERENCES teams(team_id),
  kind            TEXT    NOT NULL,
  season_id       INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index      INTEGER NOT NULL,
  round           INTEGER NOT NULL DEFAULT 0,
  ask_json        TEXT    NOT NULL,
  last_offer_json TEXT,
  status          TEXT    NOT NULL
)`,
];
