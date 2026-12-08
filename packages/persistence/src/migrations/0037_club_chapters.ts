/**
 * Migration 0037 (Phase 19, T19-02): the expansion club's chapters reached, once each — the year
 * and the day, and whether the GM saw its ceremony. The division's rival is kept in
 * `game_settings` (`chapter.rival`), chosen once.
 * @see docs/08_data_model.md §9, docs/02_gdd.md §17.1
 */
export const MIGRATION_0037: readonly string[] = [
  `CREATE TABLE club_chapters (
  chapter TEXT    PRIMARY KEY CHECK (chapter IN ('OPENING', 'FIRST_WIN', 'RIVAL', 'PLAYOFF', 'BOWL')),
  year    INTEGER NOT NULL,
  date    TEXT    NOT NULL,
  shown   INTEGER NOT NULL DEFAULT 0
)`,
];
