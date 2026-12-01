/**
 * Counting pass analyses: separation at the catch and its distribution, pressure rate and what
 * pressured dropbacks ended in, where interceptions came from; play-action bites and screen
 * blocking (T1-11). Used by `pnpm matchup` and
 * `pnpm calibrate`.
 * @see docs/calibration/T1-10c.md, docs/03 §13.4
 */
import type { PassAnalysis, PressureResult } from '../resolve/pass/pass.ts';

export interface PassDiagnostics {
  dropbacks: number;
  throwsArrived: number;
  sepSum: number;
  /** Separation at the catch: < 1, 1–3, 3–5, ≥ 5 yards. */
  sepBuckets: [number, number, number, number];
  pressured: number;
  pressureResults: Record<PressureResult, number>;
  intWild: number;
  intContested: number;
  /** Play-action plays and the defenders who bit (T1-11). */
  paPlays: number;
  paBites: number;
  /** Screens thrown: blockers, nearby defenders, free defenders, and screens with one free. */
  screens: number;
  screenBlockers: number;
  screenNear: number;
  screenUnblocked: number;
  screensWithFree: number;
}

export function emptyPassDiagnostics(): PassDiagnostics {
  return {
    dropbacks: 0,
    throwsArrived: 0,
    sepSum: 0,
    sepBuckets: [0, 0, 0, 0],
    pressured: 0,
    pressureResults: {
      POCKET_THROW: 0,
      HURRIED_THROW: 0,
      ESCAPE: 0,
      THROW_AWAY: 0,
      SACK: 0,
      HIT_THROW: 0,
    },
    intWild: 0,
    intContested: 0,
    paPlays: 0,
    paBites: 0,
    screens: 0,
    screenBlockers: 0,
    screenNear: 0,
    screenUnblocked: 0,
    screensWithFree: 0,
  };
}

/** Adds one pass play to `d` (in place). */
export function addPassAnalysis(d: PassDiagnostics, a: PassAnalysis): void {
  d.dropbacks++;
  if (a.sepCatch !== undefined) {
    d.throwsArrived++;
    d.sepSum += a.sepCatch;
    d.sepBuckets[a.sepCatch < 1 ? 0 : a.sepCatch < 3 ? 1 : a.sepCatch < 5 ? 2 : 3]++;
  }
  if (a.pressured) d.pressured++;
  if (a.pressureResult) d.pressureResults[a.pressureResult]++;
  if (a.intSource === 'WILD') d.intWild++;
  if (a.intSource === 'CONTESTED') d.intContested++;
  if (a.paBites !== undefined) {
    d.paPlays++;
    d.paBites += a.paBites;
  }
  if (a.screen) {
    d.screens++;
    d.screenBlockers += a.screen.blockers;
    d.screenNear += a.screen.near;
    d.screenUnblocked += a.screen.unblocked;
    if (a.screen.unblocked > 0) d.screensWithFree++;
  }
}

/** Adds `b` into `a` (in place). */
export function mergePassDiagnostics(a: PassDiagnostics, b: PassDiagnostics): void {
  a.dropbacks += b.dropbacks;
  a.throwsArrived += b.throwsArrived;
  a.sepSum += b.sepSum;
  for (let i = 0; i < 4; i++) a.sepBuckets[i as 0 | 1 | 2 | 3] += b.sepBuckets[i as 0 | 1 | 2 | 3];
  a.pressured += b.pressured;
  for (const k of Object.keys(b.pressureResults) as PressureResult[])
    a.pressureResults[k] += b.pressureResults[k];
  a.intWild += b.intWild;
  a.intContested += b.intContested;
  a.paPlays += b.paPlays;
  a.paBites += b.paBites;
  a.screens += b.screens;
  a.screenBlockers += b.screenBlockers;
  a.screenNear += b.screenNear;
  a.screenUnblocked += b.screenUnblocked;
  a.screensWithFree += b.screensWithFree;
}

const pct = (n: number, of: number) => (of ? `${((100 * n) / of).toFixed(1)}%` : '—');

/** A few readable lines. */
export function formatPassDiagnostics(d: PassDiagnostics): string[] {
  const s = d.throwsArrived;
  const r = d.pressureResults;
  const ints = d.intWild + d.intContested;
  const per = (n: number, of: number) => (of ? (n / of).toFixed(2) : '—');
  return [
    `separation at the catch: mean ${s ? (d.sepSum / s).toFixed(2) : '—'} yd | <1 ${pct(d.sepBuckets[0], s)} | 1-3 ${pct(d.sepBuckets[1], s)} | 3-5 ${pct(d.sepBuckets[2], s)} | 5+ ${pct(d.sepBuckets[3], s)}  (${s} throws)`,
    `pressure: ${pct(d.pressured, d.dropbacks)} of ${d.dropbacks} dropbacks → pocket throw ${pct(r.POCKET_THROW, d.pressured)} | hurried ${pct(r.HURRIED_THROW, d.pressured)} | escape ${pct(r.ESCAPE, d.pressured)} | throw-away ${pct(r.THROW_AWAY, d.pressured)} | sack ${pct(r.SACK, d.pressured)} | hit throw ${pct(r.HIT_THROW, d.pressured)}`,
    `interceptions: ${ints} → wild ${pct(d.intWild, ints)} | contested ${pct(d.intContested, ints)} | hit throw 0 (always incomplete)`,
    `play-action: ${d.paPlays} plays | ${per(d.paBites, d.paPlays)} defenders bit per play`,
    `screens: ${d.screens} thrown | blockers ${per(d.screenBlockers, d.screens)} | near ${per(d.screenNear, d.screens)} | free ${per(d.screenUnblocked, d.screens)} | with a free defender ${pct(d.screensWithFree, d.screens)}`,
  ];
}
