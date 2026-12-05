/**
 * The expansion club's start (`content/expansion.json`; docs/02 §4.3, ADR-008, ADR-010): the club
 * that leaves the league after the generated decade, and the user's young club at the start.
 * @see docs/02_gdd.md §4.3
 */
import { z } from 'zod';
import { POTENTIAL_GRADES } from './generation.ts';

const Hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const ExpansionSchema = z.strictObject({
  version: z.string(),
  /** In the generated decade it holds the user's slot (division, roster, coach of the user's entry). */
  departed: z.strictObject({
    id: z.string().regex(/^[A-Z]{2,4}$/),
    city: z.string().min(1),
    nickname: z.string().min(1),
    colors: z.strictObject({ primary: Hex, secondary: Hex, accent: Hex.optional() }),
  }),
  /**
   * The user's club at the start (ADR-010): everyone `age`, the new players' OVR around the
   * difficulty's `level` (spread `sd`, kept in `min`–`max`; the main characters move by the
   * difficulty's level over NORMAL's), and the new players' potential grades by share.
   */
  start: z.strictObject({
    age: z.number().int().min(20).max(23),
    level: z.strictObject({
      ROOKIE: z.number().min(30).max(80),
      NORMAL: z.number().min(30).max(80),
      VETERAN: z.number().min(30).max(80),
      LEGEND: z.number().min(30).max(80),
    }),
    sd: z.number().min(0),
    min: z.number().int().min(30).max(80),
    max: z.number().int().min(30).max(80),
    potential: z.partialRecord(z.enum(POTENTIAL_GRADES), z.number().positive()),
  }),
});
export type Expansion = z.infer<typeof ExpansionSchema>;
