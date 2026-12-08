/**
 * 「今日の鍵」 (T20-01, docs/02 §17.4): named sets of game-plan settings the GM picks one of before
 * watching a game. Only settings of the plan (no engine bonus, no matchup table: CLAUDE.md rule 5).
 * `lean` says which way a key goes, so the two shown beside the coach's are the other ways.
 * @see docs/02_gdd.md §17.4
 */
import { z } from 'zod';

export const KEY_LEANS = ['RUN', 'PASS', 'DEFENSE'] as const;
export type KeyLean = (typeof KEY_LEANS)[number];

export const GameplanKeySchema = z.strictObject({
  id: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
  lean: z.enum(KEY_LEANS),
  /** Offense settings it sets (the rest stay the plan's). */
  offense: z
    .strictObject({
      passRatio: z.number().int().min(30).max(70).optional(),
      deepShots: z.enum(['LOW', 'STANDARD', 'HIGH']).optional(),
      aggression: z.enum(['CAUTIOUS', 'STANDARD', 'AGGRESSIVE']).optional(),
      tempo: z.enum(['SLOW', 'NORMAL', 'HURRY']).optional(),
    })
    .default({}),
  /** Defense settings it sets. */
  defense: z
    .strictObject({
      blitzRate: z.number().min(0).max(0.5).optional(),
      coverageLean: z.enum(['MAN', 'BALANCED', 'ZONE']).optional(),
      shellLean: z.enum(['SINGLE_HIGH', 'BALANCED', 'TWO_HIGH']).optional(),
    })
    .default({}),
});
export type GameplanKey = z.infer<typeof GameplanKeySchema>;

export const GameplanKeysSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  /** The pass ratio from which the coach's plan counts as leaning to the pass (below: the run). */
  passLeanFrom: z.number().int().min(30).max(70),
  keys: z.array(GameplanKeySchema).min(3),
});
export type GameplanKeys = z.infer<typeof GameplanKeysSchema>;
