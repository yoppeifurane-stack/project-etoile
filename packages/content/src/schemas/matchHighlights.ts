/**
 * 見どころ観戦 (T20-02, docs/02 §17.4): the thresholds of a highlight — a main character's big
 * gain, the rarities of an ability worth showing, and the late, close downs.
 * @see docs/02_gdd.md §17.4
 */
import { z } from 'zod';
import { RARITIES } from './ability.ts';

export const MatchHighlightsSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  /** A main character's gain (or catch) of at least this many yards is a highlight. */
  bigYards: z.number().int().min(1).max(99),
  /** An ability of these rarities by a principal of the play is a highlight. */
  abilityRarities: z.array(z.enum(RARITIES)),
  /** A down in this period or later, at this much clock or less, within this margin, of these downs. */
  late: z.strictObject({
    period: z.number().int().min(1).max(5),
    clock: z.number().int().min(0).max(900),
    margin: z.number().int().min(0),
    downs: z.array(z.number().int().min(1).max(4)).min(1),
  }),
});
export type MatchHighlights = z.infer<typeof MatchHighlightsSchema>;
