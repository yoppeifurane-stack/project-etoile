/**
 * Migration 0030 (T12-04, ADR-016): the week's focus unit on the plan, and each club's practice
 * levels (points by unit; the level is read from the points with `practice.level.points`).
 * A plan saved before has no unit and goes back to the coach's.
 * @see docs/08_data_model.md §5, §8, docs/02_gdd.md §9.6
 */
export const MIGRATION_0030: readonly string[] = [
  `ALTER TABLE training_plans ADD COLUMN unit TEXT`,
  `CREATE TABLE practice_levels (
  team_id INTEGER NOT NULL REFERENCES teams(team_id),
  unit    TEXT    NOT NULL,
  points  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (team_id, unit)
)`,
];
