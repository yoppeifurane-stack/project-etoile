/**
 * The learning calendar in learning.db (ADR-026, T23-01): `learning_profile.calendar_start` (the
 * device's date of the switch) and `calendar_days` (the days moved on). A save keeps the date it
 * last counted (`game_settings` `learning.counted`); when its date moves on, the calendar moves on
 * by the same days and the save's mark follows. Nothing goes back: an older save, or another save,
 * only adds the days it moves on from its own mark.
 * @see docs/02_gdd.md §10.14, docs/08_data_model.md §11
 */
import { calendarDate, calendarStep } from '@etoile/learning';
import type { SqlExecutor } from '../index.ts';

/** The key of a save's date already counted into the learning calendar. */
export const LEARNING_COUNTED_KEY = 'learning.counted';

export interface LearningCalendar {
  readonly start: string;
  readonly days: number;
  /** The calendar's date (start + days). */
  readonly date: string;
}

/**
 * The learning calendar; the first time (no start yet), `deviceDate` becomes its start.
 * @see docs/02 §10.14
 */
export async function learningCalendar(db: SqlExecutor, deviceDate: string): Promise<LearningCalendar> {
  const [r] = await db.query('SELECT calendar_start, calendar_days FROM learning_profile WHERE id = 1');
  let start = r?.['calendar_start'] === null || r?.['calendar_start'] === undefined ? null : String(r['calendar_start']);
  const days = Number(r?.['calendar_days'] ?? 0);
  if (start === null) {
    start = deviceDate;
    await db.execBatch([{ sql: 'UPDATE learning_profile SET calendar_start = ? WHERE id = 1 AND calendar_start IS NULL', params: [start] }]);
  }
  return { start, days, date: calendarDate(start, days) };
}

/** Moves the learning calendar on by `days` (never back). */
export async function advanceLearningCalendar(db: SqlExecutor, days: number): Promise<void> {
  if (days > 0) await db.execBatch([{ sql: 'UPDATE learning_profile SET calendar_days = calendar_days + ? WHERE id = 1', params: [Math.trunc(days)] }]);
}

/**
 * Counts the open save's days into the learning calendar (docs/02 §10.14): the days from the save's
 * mark to its date (`calendar_state.date`). A save without a mark (new, or from before the switch)
 * is marked at its date and adds nothing. Without an open game, nothing. Returns the days added.
 */
export async function syncLearningCalendar(game: SqlExecutor, learning: SqlExecutor): Promise<number> {
  let date: string;
  let mark: string | null;
  try {
    const [c] = await game.query('SELECT date FROM calendar_state WHERE id = 1');
    if (!c?.['date']) return 0;
    date = String(c['date']);
    const [m] = await game.query('SELECT value FROM game_settings WHERE key = ?', [LEARNING_COUNTED_KEY]);
    mark = m?.['value'] === undefined || m['value'] === null ? null : String(m['value']);
  } catch {
    return 0; // no game open
  }
  const step = mark === null ? 0 : calendarStep(mark, date);
  if (mark !== null && step === 0) return 0;
  // The save's mark first: a failure between the two writes loses days rather than counting them twice.
  await game.execBatch([{ sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)', params: [LEARNING_COUNTED_KEY, date] }]);
  await advanceLearningCalendar(learning, step);
  return step;
}
