/**
 * `content/history.json` — the league's history (T4-13): the generated decade before the first
 * season (D-18: team strength drift, game scores, the stars who win the awards and set the
 * records), the Hall of Fame's selection and what is shown of other clubs' players.
 * @see docs/02_gdd.md §12, docs/06_ui_ux.md §4.10, §4.16
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';

const MeanSd = z.tuple([z.number(), z.number().min(0)]);
const Stat = z.enum([
  'pass_yds',
  'pass_td',
  'rush_yds',
  'rush_td',
  'rec',
  'rec_yds',
  'rec_td',
  'sacks',
  'ints',
]);

export const HistorySchema = z.strictObject({
  version: VersionSchema,
  /** Years generated before the first season (D-18). */
  years: z.number().int().min(0).max(30),
  /** A club's level drifts each year: × (1 − revert) toward its own level, + N(0, sd), within ±max. */
  strength: z.strictObject({
    sd: z.number().min(0),
    revert: z.number().min(0).max(1),
    max: z.number().min(0),
  }),
  /** A generated game's points: base + perDiff × level difference (and home edge) + N(0, sd). */
  score: z.strictObject({ base: z.number(), perDiff: z.number(), sd: z.number().min(0) }),
  /** Each club's named stars (the award winners and record holders of the generated years). */
  stars: z.strictObject({
    positions: z.array(z.string().min(1)).min(1),
    career: z.tuple([z.number().int().positive(), z.number().int().positive()]),
    qualitySd: z.number().min(0),
  }),
  /** Generated records: the season leader's and a big game's value by stat (mean, sd). */
  records: z.strictObject({
    SEASON: z.partialRecord(Stat, MeanSd),
    GAME: z.partialRecord(Stat, MeanSd),
    /** A star's average season as a share of the leader's (career totals). */
    careerShare: z.number().positive(),
  }),
  /** Career value = Σ award weights + CHAMPION per title + SEASON per season played. */
  hallOfFame: z.strictObject({
    weights: z.record(z.string(), z.number()),
    minValue: z.number(),
    maxPerYear: z.number().int().min(0),
    /** Seasons after retirement before a player can be inducted. */
    afterYears: z.number().int().min(0),
  }),
  /** Other clubs' players: the OVR is shown as a band ± this (docs/06 §4.10). */
  otherClubs: z.strictObject({ ovrBand: z.number().int().min(0) }),
});

export type History = z.infer<typeof HistorySchema>;
export type HistoryStat = z.infer<typeof Stat>;
