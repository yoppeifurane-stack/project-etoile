/**
 * `content/staff.json` — the club's staff (T4-11): the roles and how many, generated coaches and
 * scouts (ratings, ages, contracts, the yearly market), salaries by rating, the staff's effects
 * (growth, the analytics department's in-game bonus, the specialist scout) and retired players
 * becoming coaches (D-06). @see docs/02_gdd.md §8.6, docs/03_football_engine.md §11.7
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';
import { PERSONALITIES } from './generation.ts';

export const STAFF_ROLES = ['HC', 'OC', 'DC', 'SCOUT'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

const Count = z.strictObject({ min: z.number().int().min(0), max: z.number().int().positive() });
const Age = z.tuple([z.number().int(), z.number().int()]);
const Pay = z.strictObject({ min: z.number().min(0), max: z.number().min(0) });
const Rarity = z.enum(['LEGENDARY', 'ELITE', 'RARE', 'UNCOMMON']);

export const StaffSchema = z.strictObject({
  version: VersionSchema,
  roles: z.strictObject({ HC: Count, OC: Count, DC: Count, SCOUT: Count }),
  generate: z.strictObject({
    /** Spread of each rating around the club's level. */
    sd: z.number().min(0),
    minRating: z.number(),
    maxRating: z.number(),
    age: z.strictObject({ HC: Age, OC: Age, DC: Age, SCOUT: Age }),
    /** The scouts' level at the start (the clubs' coach level is for coaches). */
    scoutLevel: z.number(),
    years: z.tuple([z.number().int().positive(), z.number().int().positive()]),
    /** Staff in the market each year, and their level range. */
    market: z.number().int().min(0),
    marketLevel: z.tuple([z.number(), z.number()]),
    /** Staff leave the game at this age. */
    retireAge: z.number().int(),
  }),
  salary: z.strictObject({
    HC: Pay,
    OC: Pay,
    DC: Pay,
    SCOUT: Pay,
    /** salary = min + (max − min) × ((rating − minRating) / (maxRating − minRating))^curve. */
    curve: z.number().positive(),
    /** Staff the game does not model (position coaches, physical, analysts) [$M a year]. */
    otherStaff: z.number().min(0),
    /** Share of the rest of a fired contract paid out. */
    severance: z.number().min(0).max(1),
  }),
  effect: z.strictObject({
    /** Growth × = clamp(1 + k × (development − base), min, max) (docs/02 §6.2 コーチ係数). */
    developmentBase: z.number(),
    developmentK: z.number(),
    developmentMin: z.number(),
    developmentMax: z.number(),
    /** The analytics department's bonus to the coaches' play-calling in games, Lv1..Lv5. */
    analyticsBonus: z.array(z.number()).length(5),
    /** A scout on the group or region of the specialty: points ×. */
    specialist: z.number().min(1),
  }),
  /** Retired players who become coaches (docs/02 §6.7, D-06). */
  former: z.strictObject({
    /** The mean of AWR and PRC at least this, or one of the personalities. */
    minMind: z.number(),
    personalities: z.array(z.enum(PERSONALITIES)),
    /** Ratings = mind × this (± the spread). */
    mindToRating: z.number(),
    /** The rarity a coach teaches each of her abilities at (one step down). */
    teachRarity: z.partialRecord(Rarity, Rarity),
  }),
  ai: z.strictObject({ renewMargin: z.number(), scoutCount: z.number().int().min(0) }),
  names: z.strictObject({ first: z.array(z.string()).min(1), last: z.array(z.string()).min(1) }),
});

export type Staff = z.infer<typeof StaffSchema>;
