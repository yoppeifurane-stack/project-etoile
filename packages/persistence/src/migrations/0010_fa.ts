/**
 * Migration 0010 (T4-06): free agency's sealed offers (docs/08 §6 fa_offers).
 * @see docs/08_data_model.md §6, docs/02_gdd.md §7.4
 */
export const MIGRATION_0010: readonly string[] = [
  `CREATE TABLE fa_offers (
  offer_id      INTEGER PRIMARY KEY,
  player_id     INTEGER NOT NULL REFERENCES players(player_id),
  team_id       INTEGER NOT NULL REFERENCES teams(team_id),
  season_id     INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_code     TEXT    NOT NULL,
  salary_m      REAL    NOT NULL,
  years         INTEGER NOT NULL,
  guarantee_pct INTEGER NOT NULL,
  score         REAL,
  status        TEXT    NOT NULL
)`,
  `CREATE INDEX idx_fa_offers_turn ON fa_offers(season_id, turn_code, status)`,
];
