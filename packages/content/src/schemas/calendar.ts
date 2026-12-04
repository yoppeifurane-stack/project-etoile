/**
 * The year by the day (docs/02 §16, T6-03): the user's games on Thursday or Monday night (shares of
 * the regular-season weeks) and the venues' climate (T6-04).
 * @see docs/02_gdd.md §16.2
 */
import { z } from 'zod';

export const CalendarSchema = z.strictObject({
  version: z.string(),
  gameDay: z.strictObject({
    thursday: z.number().min(0).max(0.5),
    monday: z.number().min(0).max(0.5),
  }),
  /**
   * The venues' climate (T6-04, display only): by zone, each month's (January first) chance of rain
   * and of snow and mean temperature (°C), and a chance of fog; each club's city in a zone.
   */
  climate: z.strictObject({
    zones: z.record(
      z.string(),
      z.strictObject({
        rain: z.array(z.number().min(0).max(1)).length(12),
        snow: z.array(z.number().min(0).max(1)).length(12),
        temp: z.array(z.number()).length(12),
        fog: z.number().min(0).max(1),
      }),
    ),
    clubs: z.record(z.string(), z.string()),
    tempSd: z.number().min(0),
  }),
});
export type Calendar = z.infer<typeof CalendarSchema>;
