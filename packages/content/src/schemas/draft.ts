/**
 * `content/draft.json` — scouting, the yearly class of prospects and the draft (T4-08): the class's
 * size and make-up (docs/05 §7.3), the talent thermostat (§7.1), the scouts' points and the
 * information levels (docs/02 §7.2), the AI clubs' boards (§7.6) and the picks' trade value.
 * @see docs/02_gdd.md §7.2–7.3, docs/05_balance.md §7
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';
import { POTENTIAL_GRADES } from './generation.ts';

const Share = z.number().min(0).max(1);
const IntRange = z.tuple([z.number().int(), z.number().int()]);
const Normal = z.strictObject({
  mean: z.number(),
  sd: z.number().min(0),
  min: z.number().int(),
  max: z.number().int(),
});
const Grades = z.partialRecord(z.enum(POTENTIAL_GRADES), z.number().min(0));

export const DraftSchema = z.strictObject({
  version: VersionSchema,
  /** Rounds of the draft (6–7, ADR-004). */
  rounds: z.number().int().min(6).max(7),
  class: z.strictObject({
    /** Draftable prospects a year (about 1.6 × the picks). */
    size: z.number().int().positive(),
    /** The weaker pool that only goes undrafted in practice. */
    udfa: z.number().int().min(0),
    ovr: Normal,
    udfaOvr: Normal,
    /** Ready to play (OVR 72+): how many and their OVR. */
    ready: z.strictObject({ count: IntRange, ovr: IntRange }),
    /** Potential A or better: how many, and the share of them that are S. */
    highPotential: z.strictObject({ count: IntRange, s: Share }),
    /** Hidden gems: low OVR, LATE growth, high potential. */
    sleepers: z.strictObject({
      count: IntRange,
      ovr: IntRange,
      potential: z.enum(POTENTIAL_GRADES),
    }),
    /** Potential grades of the rest (A and S only through the two groups above). */
    potential: Grades,
    udfaPotential: Grades,
    /** Chance a UDFA is a late bloomer (LATE growth, potential B). */
    lateBloomer: Share,
    /** Europe and Quebec: the class's share (uniform in the range) and the split by region. */
    foreign: z.strictObject({
      share: z.tuple([Share, Share]),
      regions: z.record(z.string(), z.number().min(0)),
    }),
    /** Position mix: (1 − demand) × the standard roster + demand × the league's need. */
    demand: Share,
  }),
  /** Class OVR shift = clamp((target − league starters' mean OVR) × k, ±max) (docs/05 §7.1). */
  thermostat: z.strictObject({
    target: z.number(),
    k: z.number().min(0),
    max: z.number().min(0),
    /** The potential shift (T7-01): × on the gap, and its limit, for the new players' peak OVR. */
    potentialK: z.number().min(0),
    potentialMax: z.number().min(0),
  }),
  scouting: z.strictObject({
    /** Scouts per club until the staff (T4-11). */
    scouts: z.number().int().min(0),
    /** Their scouting ability until T4-11. */
    ability: z.number().min(0).max(100),
    /** SP a week = base + ability × perAbility (docs/02 §7.2). */
    base: z.number().min(0),
    perAbility: z.number().min(0),
    /** SP to reach L1, L2, L3 from the level below. */
    levels: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]),
    /** ± OVR shown at L1, L2, L3. */
    ovrWidth: z.tuple([z.number().min(0), z.number().min(0), z.number().min(0)]),
    /** Share of prospects at the combine (their physical attributes become exact at O5). */
    combine: Share,
  }),
  /** AI boards: estimate (true OVR + noise) + potential bonus (× rebuild) + need bonus × weight. */
  ai: z.strictObject({
    noise: z.number().min(0),
    needBonus: z.number().min(0),
    needWeight: Share,
    potential: z.record(z.enum(POTENTIAL_GRADES), z.number()),
    rebuildPotential: z.number().min(0),
  }),
  /** A pick's trade value by round [$M-years] (docs/02 §7.5). */
  pickValue: z.array(z.number().min(0)).min(6),
});
export type Draft = z.infer<typeof DraftSchema>;
