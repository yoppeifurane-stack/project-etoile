/**
 * The year by the day (docs/02 §16, ADR-008, T6-03): the turns (O1…PO4) on the NFL's calendar,
 * a day of two slots (day, night), the kind of each day and the user's game days. Pure: dates are
 * ISO strings ('YYYY-MM-DD') counted with civil-day arithmetic (no Date).
 * @see docs/02_gdd.md §16.1, §16.2
 */
import { hash64 } from '@etoile/engine';
import { TURN_CODES, turnOrdinal, turnPhase } from './calendar.ts';

export type DaySlot = 'DAY' | 'NIGHT';

/** What a day is for (docs/02 §16.2). */
export type DayKind = 'RECOVERY' | 'OFF' | 'PRACTICE' | 'TRAVEL' | 'GAME' | 'PRESEASON_GAME';

/** Days since 1970-01-01 of a civil date (proleptic Gregorian). */
export function dayNumber(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`not a date: ${iso}`);
  let y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  y -= mo <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The civil date of a day number. */
export function dateOf(n: number): string {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export const addDays = (iso: string, n: number) => dateOf(dayNumber(iso) + n);

/** 0 = Monday … 6 = Sunday. */
export function weekday(iso: string): number {
  return (((dayNumber(iso) + 3) % 7) + 7) % 7;
}

/** The first `wd` (0 = Monday) on or after a date. */
function onOrAfter(iso: string, wd: number): string {
  return addDays(iso, (wd - weekday(iso) + 7) % 7);
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The first day of each turn of season `year` (its O1 in late February of `year`, its PO4 the next
 * February). Each turn starts on a Monday; a turn lasts until the day before the next one.
 * @see docs/02 §16.1
 */
export function turnStarts(year: number): ReadonlyMap<string, string> {
  const d = (m: number, day: number) => `${year}-${pad(m)}-${pad(day)}`;
  const out = new Map<string, string>();
  out.set('O1', onOrAfter(d(2, 19), 0));
  out.set('O2', onOrAfter(d(3, 1), 0));
  out.set('O3', onOrAfter(d(3, 11), 0));
  out.set('O4', addDays(out.get('O3')!, 7));
  out.set('O5', onOrAfter(d(4, 1), 0));
  out.set('O6', onOrAfter(d(4, 20), 0));
  out.set('O7', onOrAfter(d(5, 4), 0));
  out.set('O8', onOrAfter(d(7, 22), 0));
  // W1's Sunday is September's second Sunday; the week starts on the Monday before.
  const w1 = addDays(addDays(onOrAfter(d(9, 1), 6), 7), -6);
  out.set('P1', addDays(w1, -35));
  for (let k = 1; k <= 18; k++) out.set(`W${k}`, addDays(w1, 7 * (k - 1)));
  out.set('PO1', addDays(w1, 7 * 18));
  out.set('PO2', addDays(w1, 7 * 19));
  out.set('PO3', addDays(w1, 7 * 20));
  // A week off before the Étoile Bowl.
  out.set('PO4', addDays(w1, 7 * 22));
  return out;
}

/** The turn a date of season `year` falls in, or undefined outside the season's turns. */
export function turnOfDate(year: number, iso: string): string | undefined {
  const starts = turnStarts(year);
  const n = dayNumber(iso);
  let found: string | undefined;
  for (const code of TURN_CODES) if (dayNumber(starts.get(code)!) <= n) found = code;
  if (found === undefined) return undefined;
  return n < dayNumber(nextTurnStart(year, found)) ? found : undefined;
}

/** The first day after turn `code` of season `year` (the next turn's start, the next O1 after PO4). */
export function nextTurnStart(year: number, code: string): string {
  const i = turnOrdinal(code);
  return i + 1 < TURN_CODES.length ? turnStarts(year).get(TURN_CODES[i + 1]!)! : turnStarts(year + 1).get('O1')!;
}

/**
 * The user's game day in a game turn: Sunday, some weeks Thursday or Monday night (by the save's
 * seed, docs/02 §16.2). The playoffs are on Sunday.
 */
export function gameDate(seed: bigint, year: number, code: string, share: { readonly thursday: number; readonly monday: number }): string {
  const start = turnStarts(year).get(code)!;
  const sunday = addDays(start, 6);
  if (turnPhase(code) !== 'REGULAR') return sunday;
  const u = Number(hash64(seed, 'game-day', year, code) % 10000n) / 10000;
  if (u < share.thursday) return addDays(start, 3);
  if (u < share.thursday + share.monday) return addDays(start, 7);
  return sunday;
}

/** The preseason games' days (three Saturdays of P1, docs/02 §16.1). */
export function preseasonDates(year: number): readonly string[] {
  const p1 = turnStarts(year).get('P1')!;
  return [addDays(p1, 12), addDays(p1, 19), addDays(p1, 26)];
}

/**
 * What a day is for. In a game week: Monday recovery, Tuesday off, Wednesday–Friday practice,
 * Saturday travel, the game day; at camp (O8) and in the preseason every weekday is practice; the
 * OTAs (O7, May–June) practise Tuesday–Thursday; the rest of the off-season is off.
 * @see docs/02 §16.2
 */
export function dayKind(iso: string, year: number, code: string, game: string | undefined): DayKind {
  const wd = weekday(iso);
  const phase = turnPhase(code);
  if (game === iso) return 'GAME';
  if (phase === 'REGULAR' || phase === 'PLAYOFF') {
    if (game === undefined) return wd === 1 || wd >= 5 ? 'OFF' : wd === 0 ? 'RECOVERY' : 'PRACTICE';
    if (dayNumber(iso) > dayNumber(game)) return dayNumber(iso) === dayNumber(game) + 1 ? 'RECOVERY' : 'OFF';
    if (wd === 0) return 'RECOVERY';
    if (wd === 1) return 'OFF';
    return dayNumber(iso) === dayNumber(game) - 1 ? 'TRAVEL' : 'PRACTICE';
  }
  if (code === 'P1') {
    if (preseasonDates(year).includes(iso)) return 'PRESEASON_GAME';
    return wd <= 4 ? 'PRACTICE' : 'OFF';
  }
  if (code === 'O8') return wd <= 5 ? 'PRACTICE' : 'OFF';
  if (code === 'O7' && iso < `${year}-06-27`) return wd >= 1 && wd <= 3 ? 'PRACTICE' : 'OFF';
  return 'OFF';
}

/** Whether the player chooses an action in this slot: nights, and the days off (docs/02 §16.3). */
export function actionSlot(kind: DayKind, slot: DaySlot): boolean {
  if (slot === 'NIGHT') return kind !== 'GAME' && kind !== 'PRESEASON_GAME';
  return kind === 'OFF';
}

/** The actions of a night or a day off (docs/02 §16.3). */
export const DAY_ACTIONS = ['TALK', 'OUTING', 'VENUE', 'COACHING', 'FRENCH', 'OFFICE', 'REST'] as const;
export type DayAction = (typeof DAY_ACTIONS)[number];
