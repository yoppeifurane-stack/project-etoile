/**
 * The feel of the moments (ADR-024, docs/06 §3.3, T18-01): each moment's ceremony tier (small,
 * medium, big, unlock), its sound (a synthesized effect, or a jingle event that a user's file can
 * take over) and its haptic. The screens ask for a moment by key; the tier is never written in code.
 * @see docs/06_ui_ux.md §3.3
 */
import { z } from 'zod';

export const FEEL_TIERS = ['SMALL', 'MEDIUM', 'BIG', 'UNLOCK'] as const;
export type FeelTier = (typeof FEEL_TIERS)[number];
export const FEEL_HAPTICS = ['LIGHT', 'MEDIUM', 'STRONG', 'SUCCESS'] as const;
export type FeelHaptic = (typeof FEEL_HAPTICS)[number];

/** The synthesized effects (`apps/desktop/src/audio/synth.ts`; a desktop test keeps the two lists equal). */
export const FEEL_SYNTH = [
  'tap',
  'decide',
  'cancel',
  'up',
  'correct',
  'wrong',
  'point',
  'ticket',
  'flip',
  'rankup',
  'sack',
  'intercept',
  'cutin',
  'touchdown',
  'win',
  'toast',
] as const;

/** The moments the game has (each must be in the file). */
export const FEEL_EVENTS = [
  'tap',
  'decide',
  'answer_correct',
  'answer_wrong',
  'training_right',
  'training_wrong',
  'points_gain',
  'topic_gain',
  'bond_gain',
  'bond_level',
  'morale_gain',
  'knack_gain',
  'knack_level',
  'rank_up',
  'ability_gain',
  'session_complete',
  'streak',
  'goal_complete',
  'chapter',
  'win',
  'playoff_berth',
  'champion',
  'art_unlock',
  'star_cutin',
] as const;
export type FeelEvent = (typeof FEEL_EVENTS)[number];

export const FeelEntrySchema = z.strictObject({
  tier: z.enum(FEEL_TIERS),
  /** A synthesized effect (`FEEL_SYNTH`) or a jingle event (`assets/vocabulary.json` jingle.events). */
  sound: z.string().min(1),
  haptic: z.enum(FEEL_HAPTICS).nullable(),
});
export type FeelEntry = z.infer<typeof FeelEntrySchema>;

export const FeelSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  /** How long each tier's count-up runs (ms; SMALL's float, MEDIUM's band, BIG's screen). */
  countUpMs: z.strictObject({
    SMALL: z.number().int().positive(),
    MEDIUM: z.number().int().positive(),
    BIG: z.number().int().positive(),
    UNLOCK: z.number().int().positive(),
  }),
  /** A main character's big play: her picture across the field this long (ms, T20-04; none with reduced motion). */
  cutInMs: z.number().int().positive(),
  /** The home's recent pictures (T21-03, docs/02 §17.5): taken in within `days`, shown on `shows` game days at most. */
  homeRecent: z.strictObject({
    days: z.number().int().positive(),
    shows: z.number().int().positive(),
  }),
  /**
   * The training (T24-03, docs/02 §10.15): her next photo after every `photoEvery` right answers, a
   * crossfade of `crossfadeMs` (no flash, no shake).
   */
  training: z.strictObject({
    photoEvery: z.number().int().positive(),
    crossfadeMs: z.number().int().positive(),
  }),
  events: z.strictObject(
    Object.fromEntries(FEEL_EVENTS.map((e) => [e, FeelEntrySchema])) as Record<
      FeelEvent,
      typeof FeelEntrySchema
    >,
  ),
});
export type Feel = z.infer<typeof FeelSchema>;

/** A sound the file names that is neither a synthesized effect nor a jingle event. @see docs/06 §3.3 */
export function checkFeel(
  f: Feel,
  jingleEvents: readonly string[],
): { file: string; where: string; message: string }[] {
  return Object.entries(f.events)
    .filter(
      ([, e]) =>
        !(FEEL_SYNTH as readonly string[]).includes(e.sound) && !jingleEvents.includes(e.sound),
    )
    .map(([k, e]) => ({
      file: 'ui/feel.json',
      where: `events.${k}.sound`,
      message: `${e.sound} is neither a synthesized effect nor a jingle event`,
    }));
}
