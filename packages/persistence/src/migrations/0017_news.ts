/**
 * Migration 0017 (T4-16): the league's news (docs/08 §10). A row per event; the screens build the
 * text from `kind` and `refs_json` (no text is stored, the words are in the ja dictionary). The
 * first kind is TRADE ({ tradeId, turnCode }), every accepted trade with or without the user.
 * @see docs/08_data_model.md §10
 */
export const MIGRATION_0017: readonly string[] = [
  `CREATE TABLE news (
  news_id    INTEGER PRIMARY KEY,
  season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index INTEGER NOT NULL,
  kind       TEXT    NOT NULL,
  importance INTEGER NOT NULL,
  refs_json  TEXT,
  is_read    INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE INDEX idx_news_turn ON news(turn_index)`,
];
