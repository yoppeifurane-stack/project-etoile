/**
 * Counting kicks: punt gross and net, touchbacks and fair catches, kickoff starting spots,
 * return touchdowns, field goals by distance, two-point tries and onside kicks (T1-14).
 * Used by `pnpm calibrate`.
 * @see docs/calibration/T1-14.md, docs/03 §8
 */
import type { PlayRecord } from '../match/types.ts';

export interface KickDiagnostics {
  punts: number;
  puntGross: number;
  puntNet: number;
  puntTouchbacks: number;
  fairCatches: number;
  puntBlocks: number;
  kickoffs: number;
  kickoffStart: number;
  kickoffTouchbacks: number;
  kickoffShort: number;
  returnTds: number;
  /** Field goals by distance: < 30, 30–39, 40–49, 50+ (attempts, makes). */
  fg: [number, number][];
  twoPoint: number;
  twoPointGood: number;
  onside: number;
  onsideGood: number;
}

export function emptyKickDiagnostics(): KickDiagnostics {
  return {
    punts: 0,
    puntGross: 0,
    puntNet: 0,
    puntTouchbacks: 0,
    fairCatches: 0,
    puntBlocks: 0,
    kickoffs: 0,
    kickoffStart: 0,
    kickoffTouchbacks: 0,
    kickoffShort: 0,
    returnTds: 0,
    fg: [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    twoPoint: 0,
    twoPointGood: 0,
    onside: 0,
    onsideGood: 0,
  };
}

/** Adds one play to `d` (in place); plays that are not kicks or tries are ignored. */
export function addKickPlay(d: KickDiagnostics, p: PlayRecord): void {
  const k = p.result.kick;
  const t = p.result.type;
  if (p.kind === 'PUNT' && k) {
    d.punts++;
    d.puntNet += k.net ?? 0;
    if (k.gross !== undefined) d.puntGross += k.gross;
    if (t === 'PUNT_TOUCHBACK') d.puntTouchbacks++;
    if (k.fairCatch) d.fairCatches++;
    if (k.blocked) d.puntBlocks++;
    if (k.returnTd) d.returnTds++;
  }
  if (p.kind === 'KICKOFF' && k) {
    d.kickoffs++;
    d.kickoffStart += k.start ?? 0;
    if (t === 'KICK_TOUCHBACK') d.kickoffTouchbacks++;
    if (t === 'KICK_SHORT') d.kickoffShort++;
    if (k.returnTd) d.returnTds++;
  }
  if (p.kind === 'FIELD_GOAL' && k?.distance !== undefined) {
    const i = k.distance < 30 ? 0 : k.distance < 40 ? 1 : k.distance < 50 ? 2 : 3;
    d.fg[i]![0]++;
    if (t === 'FG_GOOD') d.fg[i]![1]++;
  }
  if (p.kind === 'TWO_POINT') {
    d.twoPoint++;
    if (t === 'TWO_POINT_GOOD') d.twoPointGood++;
  }
  if (p.kind === 'ONSIDE_KICK') {
    d.onside++;
    if (t === 'ONSIDE_RECOVERED') d.onsideGood++;
  }
}

const pct = (n: number, of: number) => (of ? `${((100 * n) / of).toFixed(1)}%` : '—');
const per = (n: number, of: number) => (of ? (n / of).toFixed(1) : '—');

/** A few readable lines. */
export function formatKickDiagnostics(d: KickDiagnostics): string[] {
  const fg = ['<30', '30-39', '40-49', '50+']
    .map((b, i) => `${b} ${pct(d.fg[i]![1], d.fg[i]![0])} (${d.fg[i]![0]})`)
    .join(' | ');
  return [
    `punts: ${d.punts} | gross ${per(d.puntGross, d.punts - d.puntBlocks)} | net ${per(d.puntNet, d.punts)} | touchback ${pct(d.puntTouchbacks, d.punts)} | fair catch ${pct(d.fairCatches, d.punts)} | blocked ${d.puntBlocks}`,
    `kickoffs: ${d.kickoffs} | average start ${per(d.kickoffStart, d.kickoffs)} | touchback ${pct(d.kickoffTouchbacks, d.kickoffs)} | short ${pct(d.kickoffShort, d.kickoffs)} | return TDs (kicks and punts) ${d.returnTds}`,
    `field goals by distance: ${fg}`,
    `two-point: ${pct(d.twoPointGood, d.twoPoint)} of ${d.twoPoint} | onside: ${pct(d.onsideGood, d.onside)} of ${d.onside}`,
  ];
}
