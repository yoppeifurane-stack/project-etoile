/**
 * Migration 0034 (Phase 15, T15-08): the event waiting on the stage remembers that it came from a
 * talk or an outing on a topic of a genre she likes (her affinity one size larger when it is chosen).
 * @see docs/08_data_model.md §9, docs/02_gdd.md §10.12 の6
 */
export const MIGRATION_0034: readonly string[] = [`ALTER TABLE pending_event ADD COLUMN liked INTEGER NOT NULL DEFAULT 0`];
