/**
 * Migration 0032 (Phase 15, ADR-021, T15-03): the scenes that begin on their own wait locked on the
 * stage (`state` LOCKED, the slot they began in) and become letters when the day goes on unopened
 * (`state` LETTER, at most `relationship.json` `letters.max`). `pending_event.letter`: the scene
 * playing was read from a letter (its effects a step smaller).
 * @see docs/08_data_model.md §9, docs/02_gdd.md §10.12 の2
 */
export const MIGRATION_0032: readonly string[] = [
  `CREATE TABLE scene_letters (
  letter_id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id  TEXT    NOT NULL,
  cast_json TEXT    NOT NULL,
  place     TEXT,
  date      TEXT    NOT NULL,
  slot      TEXT    NOT NULL,
  state     TEXT    NOT NULL CHECK (state IN ('LOCKED', 'LETTER'))
)`,
  `ALTER TABLE pending_event ADD COLUMN letter INTEGER NOT NULL DEFAULT 0`,
];
