/**
 * The learning partner's lines on the learning screen (T9-01, docs/02 §10.8, docs/06 §4.15): per
 * French-speaking main character (and `default` for the other French speakers), a few lines for
 * each moment of a session, in French with a Japanese translation. The French is read aloud.
 * @see docs/06_ui_ux.md §4.15
 */
import { z } from 'zod';

/** When she speaks (not after every card: the start, the first right answer, a run, a miss…). */
export const PARTNER_MOMENTS = ['START', 'CORRECT', 'STREAK', 'WRONG', 'END', 'MILESTONE'] as const;
export type PartnerMoment = (typeof PARTNER_MOMENTS)[number];

export const PartnerLineSchema = z.strictObject({
  fr: z.string().min(1),
  ja: z.string().min(1),
});
export type PartnerLine = z.infer<typeof PartnerLineSchema>;

const lines = z.array(PartnerLineSchema).min(5).max(10);

export const PartnerLineSetSchema = z.strictObject({
  START: lines,
  CORRECT: lines,
  STREAK: lines,
  WRONG: lines,
  END: lines,
  MILESTONE: lines,
});
export type PartnerLineSet = z.infer<typeof PartnerLineSetSchema>;

export const PartnerLinesSchema = z.strictObject({
  version: z.string(),
  /** A character id (a main character whose language is French) or `default`. */
  sets: z.record(z.string(), PartnerLineSetSchema).refine((s) => 'default' in s, { message: 'a default set is required' }),
});
export type PartnerLines = z.infer<typeof PartnerLinesSchema>;
