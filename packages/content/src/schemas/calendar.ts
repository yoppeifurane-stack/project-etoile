/**
 * The year by the day (docs/02 §16, T6-03): the user's games on Thursday or Monday night (shares of
 * the regular-season weeks). T6-04 adds the venues' climate.
 * @see docs/02_gdd.md §16.2
 */
import { z } from 'zod';

export const CalendarSchema = z.strictObject({
  version: z.string(),
  gameDay: z.strictObject({ thursday: z.number().min(0).max(0.5), monday: z.number().min(0).max(0.5) }),
});
export type Calendar = z.infer<typeof CalendarSchema>;
