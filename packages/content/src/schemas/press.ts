/**
 * The press conference after a game (T15-09, ADR-021, docs/02 §10.12 の7): a reporter's question in
 * French, three answers of which one fits its meaning (scored objectively), by the result and the
 * game's standout player; the club's popularity by the right answers (0–3).
 * @see docs/02_gdd.md §10.12
 */
import { z } from 'zod';

const Text = z.string().min(1);

/** A question's answer: French, its Japanese (shown after), the one that fits. */
export const PressAnswerSchema = z.strictObject({ textFr: Text, textJa: Text, right: z.literal(true).optional() });

/** `{opp}` the opponent, `{player}` the standout player (with `player`), `{score}` the club's score first. */
export const PressQuestionSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  /** The result it is asked after (ANY: any). */
  when: z.enum(['WIN', 'LOSS', 'TIE', 'ANY']),
  /** About the game's standout player of the club. */
  player: z.literal(true).optional(),
  textFr: Text,
  textJa: Text,
  answers: z.array(PressAnswerSchema).length(3),
});

export const PressSchema = z.strictObject({
  version: z.string(),
  /** The popularity a conference gives by its right answers: [0, 1, 2, 3] → points. */
  popularity: z.array(z.number().int().min(0)).length(4),
  questions: z.array(PressQuestionSchema).min(12),
});
export type PressQuestion = z.infer<typeof PressQuestionSchema>;
export type Press = z.infer<typeof PressSchema>;

/** The placeholders a question may use. */
export const PRESS_SLOTS = ['opp', 'player', 'score'] as const;
