/**
 * `content/finance.json` — the club's money (T4-10): income and expenses a year (in $M of the
 * first year's cap, scaled with the cap), the automatic loan and the crisis, the clubs' popularity,
 * and the five facilities (cost, weeks, upkeep and effect by level). @see docs/02_gdd.md §8.2–8.5
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';

export const FACILITY_KINDS = ['TRAINING', 'MEDICAL', 'ANALYTICS', 'STADIUM', 'ACADEMY'] as const;
export type FacilityKind = (typeof FACILITY_KINDS)[number];

const M = z.number().min(0);
const Levels = z.array(z.number()).length(5);
const Facility = z.strictObject({
  /** The cost of the upgrade to Lv2..Lv5 [$M]. */
  cost: z.array(M).length(4),
  /** Turns the work takes to Lv2..Lv5 (the stadium: at least this, finished at a P1). */
  weeks: z.array(z.number().int().positive()).length(4),
  /** Upkeep a year at Lv1..Lv5 [$M]. */
  upkeep: Levels,
  /** The effect at Lv1..Lv5 (training exp ×, recovery ×, scouting points ×, seats, initial points). */
  effect: Levels,
  /** MEDICAL: the injury rate ×. */
  injury: Levels.optional(),
  /** ACADEMY: the AI board's noise ×. */
  noise: Levels.optional(),
});
const Modes = z.array(z.enum(FACILITY_KINDS)).length(5);

export const FinanceSchema = z.strictObject({
  version: VersionSchema,
  start: z.strictObject({
    cash: z.number(),
    /** The club's popularity at the start, by the club's personality (league.json). */
    popularity: z.record(z.string(), z.number().min(0).max(100)),
    levels: z.strictObject(
      Object.fromEntries(FACILITY_KINDS.map((k) => [k, z.number().int().min(1).max(5)])) as Record<
        FacilityKind,
        z.ZodNumber
      >,
    ),
  }),
  /** Market size 1–5 by club id (league.json). */
  markets: z.record(z.string(), z.number().int().min(1).max(5)),
  income: z.strictObject({
    /** The media rights, the same for every club. */
    media: M,
    tickets: z.strictObject({
      /** The price per seat [$] at Lv1, and its rise per stadium level. */
      price: M,
      pricePerLevel: M,
      attendance: z.strictObject({
        base: z.number(),
        perPopularity: z.number(),
        perWinShare: z.number(),
        perLevel: z.number(),
        min: z.number(),
        max: z.number(),
      }),
    }),
    sponsor: z.strictObject({
      base: z.number(),
      perMarket: z.number(),
      perPopularity: z.number(),
      min: M,
      max: M,
    }),
    /** The players' popularity: the top `top` weighted by decay^rank, × perPoint, + base, ≤ max. */
    merch: z.strictObject({
      base: M,
      top: z.number().int().positive(),
      decay: z.number().min(0).max(1),
      perPoint: M,
      max: M,
    }),
    prize: z.strictObject({ playoffs: M, final: M, champion: M }),
  }),
  expense: z.strictObject({
    /** Coaches and staff until the staff (T4-11). */
    staff: M,
    stadium: M,
    /** The scouting budget [$M a year]: scouting points × (1 + perM × (budget − default)). */
    scouting: z.strictObject({ default: M, min: M, max: M, perM: M }),
  }),
  loan: z.strictObject({ max: M, rate: M }),
  /**
   * League revenue sharing (T4-17, ADR-007): every club puts `share` of its tickets, sponsors and
   * merchandise of the turn in a pool that is split equally (the league's total is unchanged).
   */
  sharing: z.strictObject({ share: z.number().min(0).max(1) }),
  /**
   * The owner's injection (T4-17): a club still in the crisis at O1 gets the shortfall of its cash
   * plus `cushion` [$M, × the year's scale], which pays the loan down below its limit.
   */
  owner: z.strictObject({ cushion: M }),
  /** The club's popularity at the year's end: + perWinShare × (share − 0.5), playoffs, champion, regress to mean. */
  popularity: z.strictObject({
    perWinShare: z.number(),
    playoffs: z.number(),
    champion: z.number(),
    regress: z.number().min(0).max(1),
    mean: z.number(),
    min: z.number(),
    max: z.number(),
  }),
  facilities: z.strictObject(
    Object.fromEntries(FACILITY_KINDS.map((k) => [k, Facility])) as Record<
      FacilityKind,
      typeof Facility
    >,
  ),
  ai: z.strictObject({
    /** Cash the AI keeps after paying for an upgrade [$M]. */
    reserve: M,
    priority: z.strictObject({ CONTEND: Modes, MIDDLE: Modes, REBUILD: Modes }),
  }),
});

export type Finance = z.infer<typeof FinanceSchema>;
