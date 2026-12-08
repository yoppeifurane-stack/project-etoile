/**
 * The goals' spine (T19-01, ADR-025 A, docs/02 §17.1): the owner's goal of the season by tiers,
 * and each tier's reward (next season's money and the club's popularity; a memorial-art slot).
 * @see docs/02_gdd.md §17.1
 */
import { z } from 'zod';

export const GOAL_TIER_IDS = ['WINS3', 'WINNING', 'PLAYOFF', 'DIVISION', 'BOWL'] as const;

const Reward = z.strictObject({
  /** Next season's money from the owner ($M). */
  cashM: z.number().min(0).max(50),
  /** The club's popularity (0–100 scale). */
  popularity: z.number().int().min(0).max(20),
});

export const GoalsSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  /** The first season's tier. */
  first: z.enum(GOAL_TIER_IDS),
  /** The wins of WINS3. */
  wins: z.number().int().min(1).max(17),
  /** Playoffs in a row that make the goal the Bowl (from the division's tier). */
  bowlStreak: z.number().int().min(1).max(5),
  rewards: z.strictObject(Object.fromEntries(GOAL_TIER_IDS.map((t) => [t, Reward])) as Record<(typeof GOAL_TIER_IDS)[number], typeof Reward>),
});
export type Goals = z.infer<typeof GoalsSchema>;
