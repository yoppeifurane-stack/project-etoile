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
    /** + this for a free agent nobody signed (at O1; T4-14, the league-sim: the unsigned veterans leave). */
    freeAgent: z.number(),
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
    /** Injury chance × in games at or above `high` (docs/02 §6.5). */
    injury: z.number().min(0),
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
  /** The weekly practice plan (T4-04, docs/02 §9.6). */
  practice: z.strictObject({
    /** Experience × and season fatigue added per week (LIGHT recovers). */
    intensity: z.record(
      z.enum(['LIGHT', 'NORMAL', 'HARD']),
      z.strictObject({ exp: z.number().min(0), fatigue: z.number(), injury: z.number().min(0) }),
    ),
    /**
     * The week's focus unit (T12-04, ADR-016): its players' practice experience × `unitExp`
     * (their unit attributes × `unitAttr` more), the other players' less, so that the club's
     * total stays the baseline's. Chemistry + for the unit's pair kinds.
     */
    units: z.record(
      z.enum(['PASS_GAME', 'RUN_GAME', 'PASS_RUSH', 'COVERAGE', 'KICKING']),
      z.strictObject({
        positions: z.array(z.string().regex(/^[A-Z]{1,3}$/)).min(1),
        attrs: z.array(z.string().regex(/^[A-Z]{3}$/)).min(1),
        chemistry: z.array(z.enum(['PASS', 'OL', 'LB', 'DB'])),
      }),
    ),
    unitExp: z.number().min(1),
    unitAttr: z.number().min(1),
    /** The floor of the other players' × (a unit too big to balance). */
    otherMin: z.number().min(0).max(1),
    /** Practice levels Lv1–5 (T12-04): points to reach each level, the unit players' growth ×. */
    level: z.strictObject({
      points: z.array(z.number().int().min(0)).length(5),
      growth: z.array(z.number().min(1)).length(5),
      /** Points a week the unit is chosen. */
      gain: z.number().int().min(1),
    }),
    chemistryGain: z.number().min(0),
    /** Individual menus: their attributes get `menuFocus` ×, the rest `menuOther` ×. */
    menus: z.record(z.string(), z.array(z.string().regex(/^[A-Z]{3}$/)).min(1)),
    menuFocus: z.number().min(0),
    menuOther: z.number().min(0),
    /** REST: no practice experience, this much season fatigue taken off. */
    restFatigue: z.number().min(0),
    /** GRANT_OPTION FAST_LEARNER: practice experience ×. */
    fastLearner: z.number().min(0),
    /** OVERCOME: weekly chance to lose the red ability. */
    overcome: Share,
    /** Auto (the coach): REST from this season fatigue, LIGHT when the team's mean is above it. */
    autoRest: z.number().min(0).max(100),
    autoLight: z.number().min(0).max(100),
    /** Auto: the whole club rests (the REST unit) when the team's mean is at or above it. */
    autoRestTeam: z.number().min(0).max(100),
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

export const INTENSITIES = ['LIGHT', 'NORMAL', 'HARD'] as const;
/** The trained units (T12-04), and the week's choices (the units and REST). */
export const TRAIN_UNITS = ['PASS_GAME', 'RUN_GAME', 'PASS_RUSH', 'COVERAGE', 'KICKING'] as const;
export const FOCUS_UNITS = [...TRAIN_UNITS, 'REST'] as const;
export const MENUS = [
  'AUTO', 'ACCURACY', 'ROUTE', 'CATCH', 'BLOCK', 'TACKLE', 'SPEED', 'STRENGTH', 'READ',
  'CONVERT', 'OVERCOME', 'REST',
] as const; // prettier-ignore
export type Intensity = (typeof INTENSITIES)[number];
export type TrainUnit = (typeof TRAIN_UNITS)[number];
export type FocusUnit = (typeof FOCUS_UNITS)[number];
export type Menu = (typeof MENUS)[number];
