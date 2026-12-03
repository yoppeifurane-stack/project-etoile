/**
 * Migration 0019 (T5-09): inherited abilities (a coach's teaching, held with weaker effects) and
 * the coach-teaching programmes bought with learning points (four weeks, then a roll).
 * @see docs/04_players_abilities.md §12 ③⑦, docs/02_gdd.md §10.6, docs/08_data_model.md §8
 */
export const MIGRATION_0019: readonly string[] = [
  `ALTER TABLE player_abilities ADD COLUMN inherited INTEGER NOT NULL DEFAULT 0`,
  `CREATE TABLE learning_programs (
  program_id       INTEGER PRIMARY KEY,
  kind             TEXT    NOT NULL,
  team_id          INTEGER NOT NULL REFERENCES teams(team_id),
  player_id        INTEGER NOT NULL REFERENCES players(player_id),
  staff_id         INTEGER NOT NULL REFERENCES staff(staff_id),
  ability_id       TEXT    NOT NULL,
  season_id        INTEGER NOT NULL REFERENCES seasons(season_id),
  start_turn_index INTEGER NOT NULL,
  end_turn_index   INTEGER NOT NULL,
  chance           REAL    NOT NULL,
  status           TEXT    NOT NULL
)`,
  `CREATE INDEX idx_learning_programs_status ON learning_programs(status, end_turn_index)`,
];
