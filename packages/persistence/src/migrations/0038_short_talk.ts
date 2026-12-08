/**
 * Migration 0038 (Phase 19, T19-04): `pending_event.short` — the event came in a short talk
 * without topics (its affinity a size smaller). The day's short talks are kept in `game_settings`
 * (`shortTalk.day`).
 * @see docs/08_data_model.md §9, docs/02_gdd.md §17.2
 */
export const MIGRATION_0038: readonly string[] = [`ALTER TABLE pending_event ADD COLUMN short INTEGER NOT NULL DEFAULT 0`];
