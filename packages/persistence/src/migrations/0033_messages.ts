/**
 * Migration 0033 (Phase 15, T15-04): the messages that came while studying (the sender, the reply
 * chosen and whether it fit: null until answered) and the promises a right reply to an invite
 * makes (the partner, an outing to a date spot or a visit to an intimate spot, the day it was made,
 * the last day it keeps, and the day it was kept).
 * @see docs/08_data_model.md §9, docs/02_gdd.md §10.12 の3
 */
export const MIGRATION_0033: readonly string[] = [
  `CREATE TABLE learning_messages (
  message_id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id   TEXT    NOT NULL,
  player_id  INTEGER NOT NULL,
  date       TEXT    NOT NULL,
  slot       TEXT    NOT NULL,
  reply      INTEGER,
  is_right   INTEGER
)`,
  `CREATE TABLE promises (
  promise_id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id  INTEGER NOT NULL,
  kind       TEXT    NOT NULL CHECK (kind IN ('OUTING', 'VENUE')),
  target     TEXT    NOT NULL,
  made_date  TEXT    NOT NULL,
  expires    TEXT    NOT NULL,
  used_date  TEXT
)`,
];
