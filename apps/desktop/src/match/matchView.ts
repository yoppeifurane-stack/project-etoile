/**
 * The match viewer's reading of the plays (T20-03, docs/06 §5・§3.3): the result of a play in a
 * few big words and its colour, the current drive, and the momentum — from the user's side.
 * @see docs/06_ui_ux.md §5
 */
import type { PlayView } from '../ipc/protocol.ts';

/** The result's tone (docs/06 §3.2): a score gold, a turnover or a sack red, a gain green, the rest plain. */
export type ResultTone = 'gold' | 'red' | 'green' | 'plain';

/** A play's result in big words: the key (`match.big.*` in ja.json), the yards and the tone. */
export function resultOf(p: Pick<PlayView, 'kind' | 'result' | 'yards' | 'firstDown' | 'scoreType' | 'turnover'>): { key: string; yards?: number; tone: ResultTone } {
  if (p.scoreType === 'TOUCHDOWN') return { key: 'TD', tone: 'gold' };
  if (p.scoreType === 'FIELD_GOAL') return { key: 'FG', tone: 'gold' };
  if (p.scoreType === 'SAFETY') return { key: 'SAFETY', tone: 'gold' };
  if (p.scoreType === 'PAT' || p.scoreType === 'TWO_POINT') return { key: 'TRY', tone: 'gold' };
  if (p.result === 'INTERCEPTION') return { key: 'INT', tone: 'red' };
  if (p.turnover === 'FUMBLE') return { key: 'FUMBLE', tone: 'red' };
  if (p.turnover === 'DOWNS') return { key: 'DOWNS', tone: 'red' };
  if (p.result === 'SACK') return { key: 'SACK', yards: p.yards, tone: 'red' };
  if (p.result.startsWith('PENALTY')) return { key: 'PENALTY', tone: 'plain' };
  if (p.kind === 'PUNT') return { key: 'PUNT', tone: 'plain' };
  if (p.kind === 'FIELD_GOAL') return { key: 'FG_MISS', tone: 'red' };
  if (p.kind === 'PAT' || p.kind === 'TWO_POINT') return { key: 'TRY_MISS', tone: 'plain' };
  if (p.kind === 'KICKOFF' || p.kind === 'ONSIDE_KICK' || p.kind === 'FREE_KICK') return { key: 'KICK', tone: 'plain' };
  if (p.result === 'INCOMPLETE') return { key: 'INCOMPLETE', tone: 'plain' };
  if (p.firstDown) return { key: 'FIRST', yards: p.yards, tone: 'green' };
  return { key: 'GAIN', yards: p.yards, tone: p.yards > 0 ? 'green' : 'plain' };
}

/** The plays of the drive the last play belongs to (the same offense and drive number), in order. */
export function driveOf(plays: readonly PlayView[]): PlayView[] {
  const last = plays.at(-1);
  if (!last) return [];
  const out: PlayView[] = [];
  for (let i = plays.length - 1; i >= 0; i--) {
    const p = plays[i]!;
    if (p.offense !== last.offense || p.drive !== last.drive) break;
    out.unshift(p);
  }
  return out;
}

/** How many of the last plays the momentum reads, and their weights. */
export const MOMENTUM = { plays: 8, score: 4, turnover: 12, firstDown: 3, yardCap: 15 } as const;

/**
 * The momentum from the user's side, −100 to 100 (whole): the last plays' points, turnovers, first
 * downs and yards, for the side that made them; the newer ones count more.
 * @see docs/06 §5
 */
export function momentumOf(plays: readonly PlayView[], userSide: 'HOME' | 'AWAY'): number {
  const recent = plays.slice(-MOMENTUM.plays);
  let sum = 0;
  let max = 0;
  recent.forEach((p, i) => {
    const w = (i + 1) / recent.length;
    const before = i > 0 ? recent[i - 1]!.score : (plays[plays.length - recent.length - 1]?.score ?? { home: 0, away: 0 });
    const pts = userSide === 'HOME' ? p.score.home - before.home - (p.score.away - before.away) : p.score.away - before.away - (p.score.home - before.home);
    const mine = p.offense === userSide ? 1 : -1;
    let v = pts * MOMENTUM.score;
    if (p.turnover === 'INTERCEPTION' || p.turnover === 'FUMBLE' || p.turnover === 'DOWNS') v -= mine * MOMENTUM.turnover;
    else if (p.kind === 'RUN' || p.kind === 'PASS') v += mine * ((p.firstDown ? MOMENTUM.firstDown : 0) + Math.max(-MOMENTUM.yardCap, Math.min(MOMENTUM.yardCap, p.yards)) / 3);
    sum += w * v;
    max += w * (MOMENTUM.score * 7 + MOMENTUM.turnover);
  });
  return max === 0 ? 0 : Math.max(-100, Math.min(100, Math.round((100 * sum) / (max / 2))));
}

/** Yards with their sign, as the cards show them (+12, −3, 0). */
export function signedYards(yards: number): string {
  return `${yards > 0 ? '+' : yards < 0 ? '−' : ''}${Math.abs(yards)}`;
}
