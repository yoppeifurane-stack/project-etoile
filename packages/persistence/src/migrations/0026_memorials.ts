/**
 * Migration 0026 (T6-13, ADR-008): memorial pictures. A milestone (`key`, once each: `FIRST_WIN`,
 * `BOWL:<season>`, `BOND5:<player>` …) keeps its prompt; the picture the user made from it is
 * imported later (`asset_hash`, NULL until then).
 * @see docs/02_gdd.md §11.11, docs/11_art_pipeline.md §5.3, docs/08_data_model.md §9
 */
export const MIGRATION_0026: readonly string[] = [
  `CREATE TABLE memorial_art (
  memorial_id INTEGER PRIMARY KEY,
  memorial_key TEXT   NOT NULL UNIQUE,
  kind        TEXT    NOT NULL CHECK (kind IN ('FIRST_WIN', 'FIRST_PLAYOFF', 'BOWL', 'AWARD', 'RECORD', 'BOND5', 'FINALE', 'RETIRE', 'HOF')),
  date        TEXT    NOT NULL,
  cast_json   TEXT    NOT NULL,
  detail      TEXT    NOT NULL DEFAULT '',
  weather     TEXT    NOT NULL DEFAULT '',
  prompt_en   TEXT    NOT NULL,
  asset_hash  TEXT,
  unlocked_at TEXT    NOT NULL
)`,
];
