/**
 * Migration 0016 (T4-15): the AI club's contend–rebuild cycle. `teams.ai_mode` (CONTEND / MIDDLE /
 * REBUILD, set at O1) gets the year the mode began; NULL until the first O1 (the mode then comes
 * from the record and age). The club's style and GM's eye are not stored: they follow from the
 * save's seed and the club's personality.
 * @see docs/02_gdd.md §7.6, docs/08_data_model.md §2
 */
export const MIGRATION_0016: readonly string[] = ['ALTER TABLE teams ADD COLUMN ai_mode_since INTEGER'];
