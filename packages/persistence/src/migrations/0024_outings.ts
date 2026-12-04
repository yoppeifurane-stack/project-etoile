/**
 * Migration 0024 (T6-10): the outings. `outings` keeps each one (who, where, her answer and how she
 * enjoyed it); `pending_event.place` the spot's place of an outing's event (its background).
 * @see docs/02_gdd.md §11.9, docs/08_data_model.md §9.1
 */
export const MIGRATION_0024: readonly string[] = [
  `CREATE TABLE outings (
  outing_id INTEGER PRIMARY KEY,
  date      TEXT    NOT NULL,
  slot      TEXT    NOT NULL,
  player_id INTEGER NOT NULL,
  spot      TEXT    NOT NULL,
  accepted  INTEGER NOT NULL,
  reaction  TEXT,
  event_id  TEXT
)`,
  `CREATE INDEX idx_outings_player ON outings(player_id, date)`,
  `ALTER TABLE pending_event ADD COLUMN place TEXT`,
];
