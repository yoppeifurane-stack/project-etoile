/**
 * `content/commentary.ja.json` — play-by-play templates (`{team}`, `{opp}`, `{yards}`).
 * Which template keys must exist is decided by the engine (and checked by its tests).
 * @see docs/03_football_engine.md §13.3, docs/08_data_model.md §12
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';

export const CommentarySchema = z.strictObject({
  version: VersionSchema,
  /** Display names of the two sides until real team names exist. */
  teams: z.strictObject({ HOME: z.string().min(1), AWAY: z.string().min(1) }),
  /** Template key → variants (one is picked with the commentary rng). */
  templates: z.record(z.string().regex(/^[A-Z][A-Z0-9_]*$/), z.array(z.string().min(1)).min(1)),
});

export type Commentary = z.infer<typeof CommentarySchema>;
