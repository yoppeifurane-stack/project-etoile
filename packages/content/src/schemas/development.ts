/**
 * `content/development.json` — the players' life cycle (T4-03): weekly growth by experience,
 * hidden caps by potential grade, decline and retirement at O1, condition, season fatigue, morale
 * and popularity. Every coefficient of docs/02 §6 lives here.
 * @see docs/02_gdd.md §6
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';
import { GROWTH_TYPES, PERSONALITIES, POTENTIAL_GRADES } from './generation.ts';
import { PositionSchema } from './ratings.ts';

const Share = z.number().min(0).max(1);
/** Age → factor, from `from` on (the last value holds after the table). */
const AgeTable = z.strictObject({
  from: z.number().int().min(16),
  factors: z.array(z.number().min(0)).min(1),
});
const Range = z.tuple([z.number(), z.number()]);

export const DevelopmentSchema = z.strictObject({
  version: VersionSchema,
  growth: z.strictObject({
    /** Experience every attribute gets from the week's team practice (T4-04 replaces it). */
    weeklyPractice: z.number().min(0),
    /** Experience per snap played that week (offense, defense and special teams). */
    perSnap: z.number().min(0),
    /** cost(v) = base × (1 + max(0, v − pivot) / scale)^1.5 (docs/02 §6.2). */
    cost: z.strictObject({
      base: z.number().positive(),
      pivot: z.number(),
      scale: z.number().positive(),
    }),
    /** Age factors of physical/technical attributes and of the mental ones. */
    age: AgeTable,
    mentalAge: AgeTable,
    /** The mental attributes of docs/02 §6.2 (their own age table, growth until mentalUntil). */
    mental: z.array(z.string().regex(/^[A-Z]{3}$/)).min(1),
    mentalUntil: z.number().int(),
    /** A factor by the hidden potential grade (judgment, T4-03: the spread of docs/02 §6.2's goals). */
    potential: z.record(z.enum(POTENTIAL_GRADES), z.number().min(0)),
    /** Growth types (docs/02 §6.2): a factor up to `youngUntil`, another in the prime years. */
    types: z.record(
      z.enum(GROWTH_TYPES),
      z.strictObject({
        youngUntil: z.number().int(),
        young: z.number().min(0),
        prime: Range,
        primeFactor: z.number().min(0),
        declineShift: z.number().int(),
        declineSpeed: z.number().min(0),
      }),
    ),
  }),
  caps: z.strictObject({
    /** The OVR a grade can reach (drawn uniformly in the range). */
    peak: z.record(z.enum(POTENTIAL_GRADES), Range),
    /** Noise of each attribute's cap around the player's headroom. */
    sd: z.number().min(0),
    max: z.number().int().max(99),
  }),
  decline: z.strictObject({
    /** The age decline starts (docs/02 §6.1), before the growth type's shift. */
    start: z.record(PositionSchema, z.number().int()),
    /** Physical attributes that decline (docs/02 §6.3). */
    physical: z.array(z.string().regex(/^[A-Z]{3}$/)).min(1),
    /** Points lost in the 1st, 2nd, 3rd+ year past the start (uniform in the range). */
    byYear: z.array(Range).min(1),
    /** Other attributes lose this share of the physical loss (technique fades slower). */
    otherShare: Share,
  }),
  retirement: z.strictObject({
    /** P = sigmoid(bias + age × (age − agePivot) + ovr × (ovrPivot − OVR) + injury × serious). */
    bias: z.number(),
    age: z.number(),
    agePivot: z.number(),
    ovr: z.number(),
    ovrPivot: z.number(),
    injury: z.number(),
    /** An injury of at least this many weeks counts as serious. */
    seriousWeeks: z.number().int().min(1),
    minAge: z.number().int(),
    maxAge: z.number().int(),
    personality: z.record(z.enum(PERSONALITIES), z.number()),
  }),
  condition: z.strictObject({
    /** Base chances of moving up and down a step (the rest stays). */
    up: Share,
    down: Share,
    /** Shift of (up − down) per morale point from 50. */
    morale: z.number(),
    /** Extra down chance with season fatigue at or above `fatigue.high`. */
    tired: Share,
  }),
  fatigue: z.strictObject({
    perSnap: z.number().min(0),
    weeklyRecovery: z.number().min(0),
    high: z.number().min(0).max(100),
  }),
  morale: z.strictObject({
    /** Toward this value by `drift` a week. */
    rest: z.number().int(),
    drift: z.number().int().min(0),
    win: z.number(),
    loss: z.number(),
    /** A starter by OVR who played less than `benchShare` of the team's snaps loses `benched`. */
    benched: z.number(),
    benchShare: Share,
    /** How strongly the personality feels results and playing time. */
    results: z.record(z.enum(PERSONALITIES), z.number().min(0)),
    playingTime: z.record(z.enum(PERSONALITIES), z.number().min(0)),
  }),
  popularity: z.strictObject({
    rest: z.number().int(),
    /** Share of (popularity − rest) lost each week. */
    decay: Share,
    touchdown: z.number(),
    win: z.number(),
    playoffWin: z.number(),
    playerOfWeek: z.number(),
    seasonAward: z.number(),
  }),
});
export type Development = z.infer<typeof DevelopmentSchema>;
