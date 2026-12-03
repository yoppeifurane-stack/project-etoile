/**
 * `content/learning.json` — the numbers of the French learning (Phase 5): the spaced repetition
 * (T5-02) and, from T5-03, the rewards.
 * @see docs/02_gdd.md §10.3–10.7
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';

const Pct = z.number().min(0).max(100);

export const LearningSchema = z.strictObject({
  version: VersionSchema,
  srs: z.strictObject({
    /** FSRS: the wanted chance of recall at the due date, and the longest interval. */
    retention: z.number().min(0.7).max(0.99),
    maxIntervalDays: z.number().int().positive(),
    /** New cards a day (the setting's range). */
    newPerDay: z.strictObject({ default: z.number().int().positive(), min: z.number().int().positive(), max: z.number().int().positive() }),
    /**
     * The answer's speed, against the player's own times in the form (the last `window`): at or
     * under the `fast` percentile → Easy, over the `slow` percentile → Hard; with fewer than
     * `minSamples` times, a right answer is Good.
     */
    speed: z.strictObject({ fast: Pct, slow: Pct, minSamples: z.number().int().min(1), window: z.number().int().min(1) }),
  }),
});
export type LearningConfig = z.infer<typeof LearningSchema>;
