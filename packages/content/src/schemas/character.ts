/**
 * Unique characters, one file each (`content/characters/<id>.json`; docs/02 §11.1, §11.7,
 * ADR-008): the user's main nine and the other clubs' seven. T6-01 uses who they are as players
 * (position, age, potential, starting OVR); T6-08 adds the profile.
 * @see docs/02_gdd.md §11
 */
import { z } from 'zod';
import { GROWTH_TYPES, PERSONALITIES, POTENTIAL_GRADES } from './generation.ts';
import { PositionSchema } from './ratings.ts';

export const CHARACTER_ROLES = ['MAIN', 'RIVAL'] as const;

export const CharacterSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
  /** MAIN: the user's expansion club; RIVAL: another club's (ADR-008). */
  role: z.enum(CHARACTER_ROLES),
  /** 'USER' or a club id of `league.json`. */
  team: z.string().min(1),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  nameJa: z.string().min(1),
  nicknameJa: z.string().min(1),
  /** Every character is a clear adult (ADR-008: 20 or older). */
  age: z.number().int().min(20).max(40),
  position: PositionSchema,
  region: z.string().regex(/^[A-Z]{2}$/),
  nativeLang: z.enum(['en', 'fr']),
  hometownJa: z.string().min(1),
  potential: z.enum(POTENTIAL_GRADES),
  growthType: z.enum(GROWTH_TYPES),
  personality: z.enum(PERSONALITIES),
  /** Starting OVR at the position (the main nine: raw now, with room to grow). */
  ovr: z.number().int().min(40).max(95),
  jersey: z.number().int().min(0).max(99).optional(),
});
export type CharacterDef = z.infer<typeof CharacterSchema>;
