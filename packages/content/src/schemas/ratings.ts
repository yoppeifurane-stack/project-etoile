/**
 * `content/ratings.json` — how ratings are shown (T2-01): the six display stats by position group
 * (three for K and P) as weighted averages of the internal attributes, the OVR weights by
 * position, the rank letters S–G and the ★ ranks. Display only: the engine never reads them.
 * @see docs/04_players_abilities.md §1, §3, §4
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';

export const POSITIONS = [
  'QB',
  'RB',
  'FB',
  'WR',
  'TE',
  'OT',
  'OG',
  'C',
  'DE',
  'DT',
  'OLB',
  'ILB',
  'CB',
  'S',
  'K',
  'P',
] as const;
export const PositionSchema = z.enum(POSITIONS);

/** Attribute code → weight; the weights add up to 1. Codes are checked against the engine's list in core's tests. */
const WeightsSchema = z
  .record(
    z.string().regex(/^[A-Z]{3}$/, 'attribute codes are three capital letters'),
    z.number().positive().max(1),
  )
  .refine(
    (w) => Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 1) < 1e-9,
    'weights must add up to 1',
  );

const GroupId = z.string().regex(/^[A-Z]+$/);

export const RatingsSchema = z
  .strictObject({
    version: VersionSchema,
    displayGroup: z.record(PositionSchema, GroupId),
    displayStats: z.record(
      GroupId,
      z
        .array(
          z.strictObject({
            key: z.string().regex(/^[A-Z][A-Z_]*$/),
            ja: z.string().min(1),
            weights: WeightsSchema,
          }),
        )
        .min(1),
    ),
    ovrGroup: z.record(PositionSchema, GroupId),
    ovrWeights: z.record(GroupId, WeightsSchema),
    /** Rank letters, best first: a value at or above `min` gets the letter. */
    ranks: z
      .array(z.strictObject({ rank: z.string().min(1), min: z.number().int().min(1).max(99) }))
      .min(1),
    /** ★ ranks by OVR, best first. */
    stars: z
      .array(
        z.strictObject({
          stars: z.number().int().min(1).max(5),
          min: z.number().int().min(1).max(99),
        }),
      )
      .min(1),
  })
  .superRefine((r, ctx) => {
    for (const [pos, g] of Object.entries(r.displayGroup))
      if (!(g in r.displayStats))
        ctx.addIssue({
          code: 'custom',
          path: ['displayGroup', pos],
          message: `no display stats for ${g}`,
        });
    for (const [pos, g] of Object.entries(r.ovrGroup))
      if (!(g in r.ovrWeights))
        ctx.addIssue({
          code: 'custom',
          path: ['ovrGroup', pos],
          message: `no OVR weights for ${g}`,
        });
    for (const key of ['ranks', 'stars'] as const) {
      const mins = r[key].map((x) => x.min);
      if (mins.some((m, i) => i > 0 && m >= mins[i - 1]!))
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'must be best first (descending min)',
        });
      if (mins.at(-1) !== 1)
        ctx.addIssue({ code: 'custom', path: [key], message: 'the last one must start at 1' });
    }
  });

export type Ratings = z.infer<typeof RatingsSchema>;
export type Position = z.infer<typeof PositionSchema>;
