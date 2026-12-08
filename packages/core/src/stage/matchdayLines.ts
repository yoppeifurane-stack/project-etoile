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

/** A main character's personality for the match day's lines (the cell; LEADER when unknown). */
const cellOf = <T>(by: Readonly<Record<string, T>>, personality: string): T => by[personality] ?? by['LEADER']!;

/**
 * Her line as the game's MVP (T20-04), drawn by the game.
 * @see docs/02 §17.4
 */
export function mvpLine(m: MatchdayLines, key: string, personality: string, matchId: number): string | undefined {
  const ls = cellOf(m.mvp, personality);
  return ls.length ? ls[Number(hash64('mvp-line', key, matchId) % BigInt(ls.length))] : undefined;
}

/** The result of the user's game, from its score. */
export type AfterGameResult = 'WIN' | 'LOSS' | 'TIE';

/**
 * The night after the user's game (T20-04): a win celebrates in the locker room or the city at
 * night, a loss is quiet (the hotel away, the office at home), a tie the locker room; the stage's
 * place, drawn by the date.
 * @see docs/02 §17.4
 */
export function afterGameLocation(result: AfterGameResult, away: boolean, date: string): 'locker' | 'city' | 'hotel' | 'office' {
  if (result === 'WIN') return hash64('after-place', date) % 2n === 0n ? 'locker' : 'city';
  if (result === 'LOSS') return away ? 'hotel' : 'office';
  return 'locker';
}

/**
 * Her line the night after the game (T20-04): the result's cell of her personality, `{opponent}`
 * filled, drawn by the date.
 * @see docs/02 §17.4
 */
export function afterGameLine(m: MatchdayLines, key: string, personality: string, result: AfterGameResult, opponent: string, date: string): string | undefined {
  const ls = cellOf(m.after[result], personality);
  if (!ls.length) return undefined;
  return ls[Number(hash64('after-line', key, date) % BigInt(ls.length))]!.replaceAll('{opponent}', opponent);
}
