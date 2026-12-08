/**
 * The match day's lines (T20-01, docs/02 §17.4): the night before a game, the main character on the
 * home stage says a line about it — the stage from her affinity, dating and the settings (the study
 * session's `studyStage`), the cell of her personality (the romance-0 version at romance 0), one line
 * by the date (the display's own stream), `{opponent}` filled with the opponent's nickname.
 * @see docs/02_gdd.md §17.4
 */
import { hash64 } from '@etoile/engine';
import type { MatchdayLines } from '@etoile/content';
import { studyStage } from '../study/studyLines.ts';
import type { DayKind, DaySlot } from '../week/days.ts';
import type { HomeSpeaker } from './homeLines.ts';

/**
 * The night before a game: the travel day's night (the day before the game, `dayKind`).
 * @see docs/02 §17.4
 */
export function isGameEve(kind: DayKind, slot: DaySlot): boolean {
  return kind === 'TRAVEL' && slot === 'NIGHT';
}

/**
 * Her lines for the night before a game (the romance-0 version at romance 0), unfilled.
 * @see docs/02 §17.4
 */
export function eveLinesFor(m: MatchdayLines, a: HomeSpeaker): readonly string[] {
  const stage = studyStage(a, m);
  const cell = (m.eve[a.personality as keyof MatchdayLines['eve']] ?? m.eve.LEADER)[stage];
  return a.romance === 0 && cell.romance0 && cell.romance0 !== 'SAME' ? cell.romance0 : cell.lines;
}

/**
 * Her line the night before the game against `opponent` (the nickname), drawn by the date.
 * @see docs/02 §17.4
 */
export function eveLine(m: MatchdayLines, a: HomeSpeaker, opponent: string, date: string): string | undefined {
  const ls = eveLinesFor(m, a);
  if (!ls.length) return undefined;
  return ls[Number(hash64('eve-line', a.key, date) % BigInt(ls.length))]!.replaceAll('{opponent}', opponent);
}
