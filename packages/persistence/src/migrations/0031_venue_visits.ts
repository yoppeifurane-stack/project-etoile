/**
 * Migration 0031 (Phase 13, ADR-018): the visits to the intimate spots — who invited the GM, whether
 * he went, the scene's choice and the photo shown. The week's limit reads the accepted rows.
 * The recovery facility is a `facilities` row of kind 'RECOVERY' (the table is unchanged).
 * @see docs/08_data_model.md §9, docs/02_gdd.md §11.13
 */
export const MIGRATION_0031: readonly string[] = [
  `CREATE TABLE venue_visits (
  visit_id   INTEGER PRIMARY KEY,
  date       TEXT    NOT NULL,
  slot       TEXT    NOT NULL,
  player_id  INTEGER NOT NULL,
  venue      TEXT    NOT NULL,
  accepted   INTEGER NOT NULL,
  choice     TEXT,
  photo_hash TEXT
)`,
  `CREATE INDEX idx_venue_visits_player ON venue_visits(player_id, date)`,
];
