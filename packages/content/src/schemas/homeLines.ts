/**
 * Her line on the home (T18-03, docs/06 §3.3・§4.0): by personality × closeness stage (the study
 * session's stages, `studyStage`) × time of day, each stage but LOVER with a friendship version
 * (romance 0; `SAME` when the lines have no romance), and a main character's own lines first
 * (`byCharacter`).
 * @see docs/06_ui_ux.md §4.0
 */
import { z } from 'zod';
import { PERSONALITIES } from './generation.ts';
import { STUDY_STAGES, type StudyStage } from './studyLines.ts';

export const HOME_TIMES = ['day', 'evening', 'night'] as const;
export type HomeTime = (typeof HOME_TIMES)[number];
/** Lines per cell at least (the instructions: 3 or more). */
export const HOME_LINES_MIN = 3;
/** A home line's length at most (characters). */
export const HOME_LINE_MAX = 40;

const Lines = z.array(z.string().min(1)).min(1);
const ByTime = z.strictObject({ day: Lines, evening: Lines, night: Lines });
const SomeTimes = z.partialRecord(z.enum(HOME_TIMES), Lines);

export const HomeCellSchema = z.strictObject({
  lines: ByTime,
  /** The friendship version (romance 0); `SAME` when the lines have no romance. */
  romance0: z.union([ByTime, z.literal('SAME')]).optional(),
});
export type HomeCell = z.infer<typeof HomeCellSchema>;

export const HomeLinesSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  /** The affinity level each stage starts at (LOVER = dating at romance 2), as the study lines. */
  stages: z.strictObject({ CLOSE: z.number().int(), BOND: z.number().int() }),
  personality: z.strictObject(
    Object.fromEntries(PERSONALITIES.map((p) => [p, z.strictObject(Object.fromEntries(STUDY_STAGES.map((s) => [s, HomeCellSchema])) as Record<StudyStage, typeof HomeCellSchema>)])) as Record<
      (typeof PERSONALITIES)[number],
      z.ZodObject<Record<StudyStage, typeof HomeCellSchema>>
    >,
  ),
  /** A main character's own lines (content id → stage → times), used before the template's. */
  byCharacter: z.record(z.string(), z.partialRecord(z.enum(STUDY_STAGES), z.strictObject({ lines: SomeTimes.optional(), romance0: SomeTimes.optional() }))),
});
export type HomeLines = z.infer<typeof HomeLinesSchema>;
