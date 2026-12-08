/**
 * The study session's lines (ADR-023, docs/02 §10.13, T17-04): her lines by personality × stage
 * (FRIEND Lv1–2, CLOSE Lv3, BOND Lv4+, LOVER dating at romance 2) × scene, each stage with a
 * friendship version for romance 0 (`SAME` when the lines have no romance in them; LOVER, reached
 * only at romance 2, has none), and a character's own lines over the template (`byCharacter`).
 * @see docs/02_gdd.md §10.13
 */
import { z } from 'zod';
import { PERSONALITIES } from './generation.ts';

export const STUDY_SCENES = ['start', 'right', 'streak5', 'streak10', 'wrong', 'act2', 'act3', 'toast', 'end'] as const;
export type StudyScene = (typeof STUDY_SCENES)[number];
export const STUDY_STAGES = ['FRIEND', 'CLOSE', 'BOND', 'LOVER'] as const;
export type StudyStage = (typeof STUDY_STAGES)[number];

const Lines = z.array(z.string().min(1)).min(1);
const ByScene = z.strictObject(Object.fromEntries(STUDY_SCENES.map((s) => [s, Lines])) as Record<StudyScene, typeof Lines>);
const SomeScenes = z.partialRecord(z.enum(STUDY_SCENES), Lines);

export const StudyCellSchema = z.strictObject({
  lines: ByScene,
  /** The friendship version (romance 0); `SAME` when the lines have no romance. */
  romance0: z.union([ByScene, z.literal('SAME')]).optional(),
});
export type StudyCell = z.infer<typeof StudyCellSchema>;

export const StudyLinesSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  /** The affinity level each stage starts at (LOVER = dating at romance 2). */
  stages: z.strictObject({ CLOSE: z.number().int(), BOND: z.number().int() }),
  personality: z.strictObject(
    Object.fromEntries(PERSONALITIES.map((p) => [p, z.strictObject(Object.fromEntries(STUDY_STAGES.map((s) => [s, StudyCellSchema])) as Record<StudyStage, typeof StudyCellSchema>)])) as Record<
      (typeof PERSONALITIES)[number],
      z.ZodObject<Record<StudyStage, typeof StudyCellSchema>>
    >,
  ),
  /** A main character's own lines (content id → stage → scenes), used before the template's. */
  byCharacter: z.record(z.string(), z.partialRecord(z.enum(STUDY_STAGES), z.strictObject({ lines: SomeScenes.optional(), romance0: SomeScenes.optional() }))),
});
export type StudyLines = z.infer<typeof StudyLinesSchema>;
