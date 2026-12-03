/**
 * Migration 0003 (T3-11): the appearance profile of every player (docs/11 §5.1, §7.3). The
 * generated portrait is drawn from it and the portrait seed; a player without a row (a save made
 * before this migration) gets the profile the seed gives.
 * @see docs/11_art_pipeline.md §7.3
 */
export const MIGRATION_0003: readonly string[] = [
  `CREATE TABLE player_appearance (
  player_id    INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  hair_color   TEXT NOT NULL,
  hair_style   TEXT NOT NULL,
  hair_length  TEXT NOT NULL,
  eye_color    TEXT NOT NULL,
  skin_tone    INTEGER NOT NULL,
  build        TEXT NOT NULL,
  features_json TEXT NOT NULL DEFAULT '[]',
  memo         TEXT,
  updated_turn_index INTEGER NOT NULL
)`,
];
