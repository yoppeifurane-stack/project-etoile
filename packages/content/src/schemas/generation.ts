/**
 * `content/generation.json` — player generation (T2-11): how attributes spread around the target
 * OVR and the play style, the starting abilities by OVR band (docs/04 §12.1), and the profile
 * (body by position, growth type, potential, personality, region and name pools).
 * @see docs/04_players_abilities.md §12.1, docs/05_balance.md §7, docs/02_gdd.md §6
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';
import { PositionSchema } from './ratings.ts';

const Share = z.number().min(0).max(1);
const Shares = <K extends string>(keys: readonly [K, ...K[]]) =>
  z
    .record(z.enum(keys), Share)
    .refine(
      (s) => Math.abs(Object.values(s).reduce<number>((a, b) => a + (b as number), 0) - 1) < 1e-9,
      'shares must add up to 1',
    );
const MeanSd = z.tuple([z.number().positive(), z.number().min(0)]);

export const RARITIES_GENERATED = ['UNCOMMON', 'RARE', 'ELITE', 'LEGENDARY'] as const;
export const GROWTH_TYPES = ['EARLY', 'NORMAL', 'LATE', 'LASTING'] as const;
export const POTENTIAL_GRADES = ['S', 'A', 'B', 'C', 'D', 'E'] as const;
export const PERSONALITIES = [
  'LEADER', 'FIERY', 'COOL', 'EASYGOING', 'HARDWORKER', 'GENIUS', 'MOODMAKER', 'SENSITIVE',
] as const; // prettier-ignore

const Name = z.string().min(1);

export const GenerationSchema = z
  .strictObject({
    version: VersionSchema,
    /**
     * The new league's shape (T4-18): OVR points added to every player of a roster group (QB, RB,
     * WR, TE, OL, DL, LB, DB, K) of the generated league, on top of the club's own offsets, so that
     * the first season starts near the league the draft and development settle into (better QBs,
     * fewer good RBs; the mean is about 0).
     */
    leagueShape: z.record(z.string(), z.number()),
    attributes: z.strictObject({
      /** Noise of each attribute around the player's level. */
      attrSd: z.number().min(0),
      /** Points one unit of the play style's template moves an attribute. */
      styleAmp: z.number().min(0),
      /** Passes that shift every attribute by (target − OVR). */
      fitPasses: z.number().int().min(0).max(10),
      min: z.number().int().min(1).max(99),
      max: z.number().int().min(1).max(99),
    }),
    abilities: z.strictObject({
      /** docs/04 §12.1: from `minOvr` up, the mean number of positive abilities and their rarity. */
      bands: z
        .array(
          z.strictObject({
            minOvr: z.number().int().min(0).max(99),
            mean: z.number().min(0),
            rarity: Shares(RARITIES_GENERATED),
          }),
        )
        .min(1),
      /** At most this many positive abilities (the count is binomial over these). */
      maxPositive: z.number().int().min(1),
      /** Weight of an ability = max(minWeight, 1 + affinity × (its attributes − the player's mean)). */
      affinity: z.number().min(0),
      minWeight: z.number().positive(),
      /** One red ability with this chance (highRate from OVR highOvr up). */
      red: z.strictObject({
        rate: Share,
        highRate: Share,
        highOvr: z.number().int().min(0).max(99),
      }),
    }),
    profile: z.strictObject({
      rookieAge: z.strictObject({ min: z.number().int().min(18), max: z.number().int().max(40) }),
      body: z.record(PositionSchema, z.strictObject({ heightCm: MeanSd, weightKg: MeanSd })),
      leftHanded: Share,
      growthTypes: Shares(GROWTH_TYPES),
      potential: Shares(POTENTIAL_GRADES),
      personalities: z.record(z.enum(PERSONALITIES), z.number().min(0)),
      regions: z
        .array(
          z.strictObject({
            id: z.string().regex(/^[A-Z]{2}$/),
            weight: z.number().positive(),
            lang: z.enum(['en', 'fr']),
            first: z.array(Name).min(1),
            last: z.array(Name).min(1),
          }),
        )
        .min(1),
    }),
  })
  .superRefine((g, ctx) => {
    const b = g.abilities.bands;
    if (b[0]!.minOvr !== 0)
      ctx.addIssue({
        code: 'custom',
        path: ['abilities', 'bands', 0, 'minOvr'],
        message: 'the first band starts at 0',
      });
    for (let i = 1; i < b.length; i++)
      if (b[i]!.minOvr <= b[i - 1]!.minOvr)
        ctx.addIssue({
          code: 'custom',
          path: ['abilities', 'bands', i, 'minOvr'],
          message: 'bands must rise',
        });
    if (g.attributes.min > g.attributes.max)
      ctx.addIssue({ code: 'custom', path: ['attributes', 'min'], message: 'min above max' });
    if (g.profile.rookieAge.min > g.profile.rookieAge.max)
      ctx.addIssue({ code: 'custom', path: ['profile', 'rookieAge'], message: 'min above max' });
  });

export type Generation = z.infer<typeof GenerationSchema>;
export type GrowthType = (typeof GROWTH_TYPES)[number];
export type PotentialGrade = (typeof POTENTIAL_GRADES)[number];
export type Personality = (typeof PERSONALITIES)[number];
