/**
 * Counting run analyses: yards to first contact, penetration, broken tackles, breakaways,
 * fumbles, lane choice and the QB sneak (T1-13). Used by `pnpm matchup` and `pnpm calibrate`.
 * @see docs/calibration/T1-13.md, docs/03 §7
 */
import type { LaneId, RunAnalysis } from '../resolve/run/run.ts';

export interface RunDiagnostics {
  carries: number;
  ybcSum: number;
  ybcCount: number;
  penetrations: number;
  brokenTackles: number;
  breakaways: number;
  unblocked: number;
  fumblesLost: number;
  fumblesKept: number;
  lanes: Record<LaneId, number>;
  sneaks: number;
  sneaksMade: number;
}

export function emptyRunDiagnostics(): RunDiagnostics {
  return {
    carries: 0,
    ybcSum: 0,
    ybcCount: 0,
    penetrations: 0,
    brokenTackles: 0,
    breakaways: 0,
    unblocked: 0,
    fumblesLost: 0,
    fumblesKept: 0,
    lanes: { MAIN: 0, BOUNCE: 0, CUTBACK: 0 },
    sneaks: 0,
    sneaksMade: 0,
  };
}

/** Adds one run play to `d` (in place). */
export function addRunAnalysis(d: RunDiagnostics, a: RunAnalysis): void {
  d.carries++;
  d.unblocked += a.unblocked;
  if (a.ybc !== undefined) {
    d.ybcSum += a.ybc;
    d.ybcCount++;
  }
  if (a.penetration) d.penetrations++;
  d.brokenTackles += a.brokenTackles ?? 0;
  if (a.breakaway) d.breakaways++;
  if (a.fumble === 'LOST') d.fumblesLost++;
  if (a.fumble === 'KEPT') d.fumblesKept++;
  if (a.lane) d.lanes[a.lane]++;
  if (a.sneak !== undefined) {
    d.sneaks++;
    if (a.sneak) d.sneaksMade++;
  }
}

/** Adds `b` into `a` (in place). */
export function mergeRunDiagnostics(a: RunDiagnostics, b: RunDiagnostics): void {
  a.carries += b.carries;
  a.ybcSum += b.ybcSum;
  a.ybcCount += b.ybcCount;
  a.penetrations += b.penetrations;
  a.brokenTackles += b.brokenTackles;
  a.breakaways += b.breakaways;
  a.unblocked += b.unblocked;
  a.fumblesLost += b.fumblesLost;
  a.fumblesKept += b.fumblesKept;
  for (const k of Object.keys(b.lanes) as LaneId[]) a.lanes[k] += b.lanes[k];
  a.sneaks += b.sneaks;
  a.sneaksMade += b.sneaksMade;
}

const pct = (n: number, of: number) => (of ? `${((100 * n) / of).toFixed(1)}%` : '—');
const per = (n: number, of: number) => (of ? (n / of).toFixed(2) : '—');

/** A few readable lines. */
export function formatRunDiagnostics(d: RunDiagnostics): string[] {
  const c = d.carries;
  const lanes = d.lanes.MAIN + d.lanes.BOUNCE + d.lanes.CUTBACK;
  return [
    `runs: ${c} | yards to first contact ${per(d.ybcSum, d.ybcCount)} | penetration ${pct(d.penetrations, c)} | unblocked ${per(d.unblocked, c)} | broken tackles ${per(d.brokenTackles, c)} | breakaway ${pct(d.breakaways, c)}`,
    `lanes: main ${pct(d.lanes.MAIN, lanes)} | bounce ${pct(d.lanes.BOUNCE, lanes)} | cutback ${pct(d.lanes.CUTBACK, lanes)} | fumbles ${pct(d.fumblesLost + d.fumblesKept, c)} of runs (lost ${d.fumblesLost}, kept ${d.fumblesKept}) | QB sneak ${pct(d.sneaksMade, d.sneaks)} of ${d.sneaks}`,
  ];
}
