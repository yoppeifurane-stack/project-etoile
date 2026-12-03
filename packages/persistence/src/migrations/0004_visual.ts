/**
 * Migration 0004 (T3-12): which imported pictures a player uses (docs/11 §7.3). The pictures
 * themselves live in the art library (`art.db` and its files, shared by every save); a save keeps
 * the slot → picture rows with the crop, every version (the history, docs/11 §4.1 ⑤).
 * @see docs/11_art_pipeline.md §7.3
 */
export const MIGRATION_0004: readonly string[] = [
  `CREATE TABLE player_visual (
  player_id     INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  unlocked      INTEGER NOT NULL DEFAULT 0,
  show_custom_elsewhere INTEGER NOT NULL DEFAULT 1
)`,
  `CREATE TABLE player_visual_slots (
  player_id  INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  slot       TEXT    NOT NULL,
  variant    TEXT    NOT NULL DEFAULT '',
  version    INTEGER NOT NULL,
  asset_hash TEXT    NOT NULL,
  crop_json  TEXT,
  era_tag    TEXT,
  active     INTEGER NOT NULL DEFAULT 1,
  created_turn_index INTEGER NOT NULL,
  PRIMARY KEY (player_id, slot, variant, version)
)`,
  'CREATE INDEX idx_visual_active ON player_visual_slots(player_id, active)',
];
