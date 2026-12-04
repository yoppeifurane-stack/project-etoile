/**
 * The expansion club's start (`content/expansion.json`; docs/02 §4.3, ADR-008): the club that
 * leaves the league after the generated decade, the expansion draft, the undrafted rookies, and
 * the bounds of the quality search that sets the starting TSI (the gaps are in `balance.json`).
 * @see docs/02_gdd.md §4.3
 */
import { z } from 'zod';

const Hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const ExpansionSchema = z.strictObject({
  version: z.string(),
  /** In the generated decade it holds the user's slot (division, roster, coach of the user's entry). */
  departed: z.strictObject({
    id: z.string().regex(/^[A-Z]{2,4}$/),
    city: z.string().min(1),
    nickname: z.string().min(1),
    colors: z.strictObject({ primary: Hex, secondary: Hex, accent: Hex.optional() }),
  }),
  /** Each AI club protects `protect` players; the user picks `picks`, at most `maxPerClub` from one club. */
  draft: z.strictObject({
    protect: z.number().int().positive(),
    maxPerClub: z.number().int().positive(),
    picks: z.number().int().positive(),
  }),
  /** The undrafted rookies filling the rest of the roster: their OVR level and spread. */
  udfa: z.strictObject({ level: z.number().min(40).max(80), sd: z.number().min(0) }),
  /** The range of the pick-quality cap searched for the TSI target. */
  minCap: z.number().min(40).max(99),
  maxCap: z.number().min(40).max(99),
});
export type Expansion = z.infer<typeof ExpansionSchema>;
