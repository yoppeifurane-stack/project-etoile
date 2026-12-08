/**
 * The match day's lines (T20-01, docs/02 §17.4): the night before a game, the main character on the
 * home stage says a line about it — by personality × closeness stage (the study session's stages,
 * `studyStage`), each stage but LOVER with a friendship version (romance 0; `SAME` when the lines
 * have no romance). `{opponent}` is the opponent's nickname.
 * @see docs/02_gdd.md §17.4
 */
import { z } from 'zod';
import { PERSONALITIES } from './generation.ts';
import { STUDY_STAGES, type StudyStage } from './studyLines.ts';

/** Lines per cell at least (the instructions: 3 or more). */
export const MATCHDAY_LINES_MIN = 3;
/** Lines per cell that name the opponent at least. */
export const MATCHDAY_OPPONENT_MIN = 2;
/** A line's length at most (characters, `{opponent}` counted as `MATCHDAY_OPPONENT_LENGTH`). */
export const MATCHDAY_LINE_MAX = 40;
export const MATCHDAY_OPPONENT_LENGTH = 8;
/** The one placeholder. */
export const MATCHDAY_PLACEHOLDERS = ['opponent'] as const;

const Lines = z.array(z.string().min(1)).min(1);

export const MatchdayCellSchema = z.strictObject({
  lines: Lines,
  /** The friendship version (romance 0); `SAME` when the lines have no romance. */
  romance0: z.union([Lines, z.literal('SAME')]).optional(),
});
export type MatchdayCell = z.infer<typeof MatchdayCellSchema>;

const ByStage = z.strictObject(Object.fromEntries(STUDY_STAGES.map((s) => [s, MatchdayCellSchema])) as Record<StudyStage, typeof MatchdayCellSchema>);

export const MatchdayLinesSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  /** The affinity level each stage starts at (LOVER = dating at romance 2), as the study lines. */
  stages: z.strictObject({ CLOSE: z.number().int(), BOND: z.number().int() }),
  /** The night before a game. */
  eve: z.strictObject(
    Object.fromEntries(PERSONALITIES.map((p) => [p, ByStage])) as Record<(typeof PERSONALITIES)[number], typeof ByStage>,
  ),
});
export type MatchdayLines = z.infer<typeof MatchdayLinesSchema>;
