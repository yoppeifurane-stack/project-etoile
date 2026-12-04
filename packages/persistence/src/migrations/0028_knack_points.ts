/**
 * Migration 0028 (T7-01): knack points. A knack gain (an event's levels, the AI clubs' weekly
 * knack) adds points; the level is `points / knack.pointsPerLevel` (`ability_growth.json`, 2),
 * at most 5, so a row can hold points short of level 1. The table is rebuilt for the new CHECK;
 * the levels of an old save become `level × 2` points (the same level).
 * @see docs/02_gdd.md §11.10, docs/08_data_model.md §9.1, ADR-009
 */
export const MIGRATION_0028: readonly string[] = [
  `CREATE TABLE player_knacks_new (
  player_id  INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  ability_id TEXT    NOT NULL,
  points     INTEGER NOT NULL CHECK (points >= 1),
  level      INTEGER NOT NULL CHECK (level BETWEEN 0 AND 5),
  PRIMARY KEY (player_id, ability_id)
)`,
  `INSERT INTO player_knacks_new (player_id, ability_id, points, level)
  SELECT player_id, ability_id, level * 2, level FROM player_knacks`,
  `DROP TABLE player_knacks`,
  `ALTER TABLE player_knacks_new RENAME TO player_knacks`,
];
