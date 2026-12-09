/**
 * Decision cards (T21-06, ADR-025 E, docs/02 §17.6): the numbers of each card's three choices
 * that are not the real action's own (the affinity and the morale the choice gives).
 * @see docs/02_gdd.md §17.6
 */
import { z } from 'zod';

export const CONTRACT_CHOICE_IDS = ['FULL', 'LOW', 'LET_GO'] as const;

const Effect = z.strictObject({
  /** Affinity points with her (relationship.json's scale). */
  affinity: z.number().int().min(-30).max(30),
  /** Her morale (0–100 scale). */
  morale: z.number().int().min(-20).max(20),
});

export const DecisionsSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  /** A main character's expiring contract (O1–O2). */
  contract: z.strictObject({
    /** The lower offer: this share of her ask (the answer is the negotiation's own). */
    lowShare: z.number().gt(0.5).lt(1),
    /** What each choice gives when it goes through (the lower offer: when she accepts it). */
    effects: z.strictObject(
      Object.fromEntries(CONTRACT_CHOICE_IDS.map((c) => [c, Effect])) as Record<(typeof CONTRACT_CHOICE_IDS)[number], typeof Effect>,
    ),
  }),
});
export type Decisions = z.infer<typeof DecisionsSchema>;
