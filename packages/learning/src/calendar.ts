/**
 * The learning calendar (ADR-026, T23-01): learning's own day, shared by every save. It starts on
 * the device's date of the switch and moves on by the days the played save's date moved on, never
 * back. Pure: the dates come in as arguments.
 * @see docs/02_gdd.md §10.14
 */

const DAY_MS = 86_400_000;
const dayNo = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY_MS;

/** 'YYYY-MM-DD' plus `days` (a whole number). */
export function addDays(date: string, days: number): string {
  return new Date((dayNo(date) + Math.trunc(days)) * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round(dayNo(to) - dayNo(from));
}

/** The learning calendar's date: the start and the days it has moved on. @see docs/02 §10.14 */
export function calendarDate(start: string, days: number): string {
  return addDays(start, days);
}

/**
 * How far the learning calendar moves when the save's date goes from `counted` (the save's date
 * already counted) to `now`: the days it moved on, never back (0 when earlier or the same).
 * @see docs/02 §10.14
 */
export function calendarStep(counted: string, now: string): number {
  return Math.max(0, daysBetween(counted, now));
}

/** The last minute of a day the clock stops at (the in-day time, docs/02 §10.14). */
export const DAY_END_MS = DAY_MS - 60_000;

/**
 * The learning clock's time within a calendar day (docs/02 §10.14): the real time passed since
 * the day's study began (`base`, ms into the day), stopping at 23:59. Returns ms into the day.
 */
export function inDayMs(base: number, startedAt: number, nowMs: number): number {
  return Math.min(DAY_END_MS, Math.max(0, base) + Math.max(0, nowMs - startedAt));
}
