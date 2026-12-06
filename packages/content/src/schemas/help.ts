/**
 * The glossary and the tutorial (docs/02 §15, docs/06 §8, T7-04): the football and game terms
 * shown on hover (`glossary.ja.json`, the text in Japanese inside the content), and the assistant
 * GM who guides the first season — who she is, her lines for each screen's first visit (three at
 * most), the stage and the first game's 「なぜ？」 panel (`tutorial.json`).
 * @see docs/02_gdd.md §15, docs/06_ui_ux.md §8
 */
import { z } from 'zod';

export const GLOSSARY_CATEGORIES = [
  'RULES',
  'POSITION',
  'FORMATION',
  'DEFENSE',
  'ROUTE',
  'OFFENSE',
  'RATING',
  'SYSTEM',
] as const;

export const GlossarySchema = z.strictObject({
  version: z.string(),
  categories: z
    .array(z.strictObject({ id: z.enum(GLOSSARY_CATEGORIES), nameJa: z.string().min(1) }))
    .length(GLOSSARY_CATEGORIES.length),
  terms: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[A-Z0-9_]+$/),
        term: z.string().min(1),
        /** Other ways the term is written (an English name, a short form): they find it too. */
        aliases: z.array(z.string().min(1)).optional(),
        category: z.enum(GLOSSARY_CATEGORIES),
        text: z.string().min(4).max(140),
      }),
    )
    .min(100),
});
export type Glossary = z.infer<typeof GlossarySchema>;

/** The screens of the left menu (docs/06 §2.1) and the guided moments. */
export const TUTORIAL_SCREENS = [
  'DASHBOARD', 'ROSTER', 'PLAYERS', 'TACTICS', 'TRAINING', 'MATCHES', 'LEAGUE', 'SCOUTING',
  'CONTRACTS', 'FINANCE', 'CHARACTERS', 'VOCABULARY', 'HISTORY', 'SETTINGS', 'MATCH_WHY',
] as const; // prettier-ignore

const Line = z.string().min(1).max(80);
export const TutorialSchema = z.strictObject({
  version: z.string(),
  assistant: z.strictObject({
    nameJa: z.string().min(1),
    nicknameJa: z.string().min(1),
    /** An adult (docs/01: every character is an adult). */
    age: z.number().int().min(20).max(70),
    roleJa: z.string().min(1),
    profileJa: z.string().min(1),
    portrait: z.strictObject({
      seed: z.number().int().nonnegative(),
      appearance: z.strictObject({
        hairColor: z.string(),
        hairStyle: z.string(),
        hairLength: z.enum(['SHORT', 'MEDIUM', 'LONG']),
        eyeColor: z.string(),
        skinTone: z.number().int().min(1).max(10),
        build: z.enum(['SLIM', 'ATHLETIC', 'STRONG', 'HEAVY']),
        features: z.array(z.string()),
      }),
    }),
  }),
  /** Each screen's guide: three lines at most (docs/02 §15). */
  screens: z.strictObject(
    Object.fromEntries(TUTORIAL_SCREENS.map((s) => [s, z.array(Line).min(1).max(3)])) as Record<
      (typeof TUTORIAL_SCREENS)[number],
      z.ZodArray<typeof Line>
    >,
  ),
});
export type Tutorial = z.infer<typeof TutorialSchema>;
