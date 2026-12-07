/**
 * Unique characters, one file each (`content/characters/<id>.json`; docs/02 §11.1, §11.7,
 * ADR-008): the user's main fifteen (ADR-011) and the other clubs' seven. T6-01 uses who they are as players
 * (position, age, potential, starting OVR); T6-08 adds the profile.
 * @see docs/02_gdd.md §11
 */
import { z } from 'zod';
import { VOCAB_GENRES } from './vocab.ts';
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
  nativeLang: z.enum(['en', 'fr', 'ja']),
  hometownJa: z.string().min(1),
  potential: z.enum(POTENTIAL_GRADES),
  growthType: z.enum(GROWTH_TYPES),
  personality: z.enum(PERSONALITIES),
  /**
   * Starting OVR at the position (the main characters: raw now, with room to grow). A rival has none:
   * she takes the place and the ratings of her club's best at her position (T6-08).
   */
  ovr: z.number().int().min(40).max(95).optional(),
  jersey: z.number().int().min(0).max(99).optional(),
  // The profile (docs/02 §11.2, T6-08).
  /** 'MM-DD'. */
  birthday: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
  heightCm: z.number().int().min(150).max(205),
  /** A rival's main character (the story between them). */
  rivalOf: z.string().optional(),
  personalityJa: z.string().min(1),
  hobbiesJa: z.array(z.string().min(1)).min(1),
  likesJa: z.array(z.string().min(1)).min(1),
  dislikesJa: z.array(z.string().min(1)).min(1),
  backgroundJa: z.string().min(1),
  goalJa: z.string().min(1),
  /** The catchphrase (the lines' templates use it). */
  catchphraseJa: z.string().min(1),
  /** The story's axis. */
  storyJa: z.string().min(1),
  /**
   * The looks (docs/11 §5.1, T7-11): hair, eyes, skin, body, the air about her, and `en`, the same in
   * English for the memorial prompts (a MAIN character's is required, by the lint).
   */
  looks: z.strictObject({
    hairJa: z.string().min(1),
    eyesJa: z.string().min(1),
    skinJa: z.string().min(1).optional(),
    bodyJa: z.string().min(1).optional(),
    vibeJa: z.string().min(1),
    en: z.string().min(1).optional(),
  }),
  /**
   * Her generated portrait (docs/11 §6), the nearest the generator's lists come to her looks; else
   * the player's drawn one. Values of `@etoile/core`'s lists, checked in its test.
   */
  appearance: z
    .strictObject({
      hairColor: z.string(),
      hairStyle: z.string(),
      hairLength: z.enum(['SHORT', 'MEDIUM', 'LONG']),
      eyeColor: z.string(),
      skinTone: z.number().int().min(1).max(10),
      build: z.enum(['SLIM', 'ATHLETIC', 'STRONG', 'HEAVY']),
      features: z.array(z.string()),
    })
    .optional(),
  /** Her own ability (T7-12, ADR-011): a `signature` ability of her position, held from the start. */
  ability: z.string().optional(),
  /** The outings' spots (ids of `dates.json`) she likes and dislikes (docs/02 §11.9, T6-10; the main characters). */
  dateLikes: z.array(z.string()).optional(),
  dateDislikes: z.array(z.string()).optional(),
  /** The topics' genres she likes (T15-08, docs/02 §10.12 の6; the main characters, 2–3). */
  topicLikes: z.array(z.enum(VOCAB_GENRES)).min(2).max(3).optional(),
});
export type CharacterDef = z.infer<typeof CharacterSchema>;
