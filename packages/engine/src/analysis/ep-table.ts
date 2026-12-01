/**
 * Measuring the expected points table from the engine's own matches (`pnpm ep-table`, T1-25).
 * EP of a snap = the value of the next score in the same half for the team with the ball (+ its
 * own, − the opponent's; a touchdown counts 6 + the points of its try; nothing when the half ends
 * without a score). Also the receiving team's EP after a kickoff, the average try, 3rd/4th down
 * conversion by distance and where punts end. Thin cells are pulled toward the approximation of
 * `balance.ep` (weight `prior` samples).
 * @see docs/03_football_engine.md §11.6
 */
import type { BalanceConfig, EpTable } from '@etoile/content';
import type { MatchResult, PlayRecord } from '../match/types.ts';
import { expectedPoints } from '../situation/ep.ts';
import type { TeamSide } from '../state/game-state.ts';

export interface EpLayout {
  readonly ballOnStep: number;
  readonly distanceBuckets: readonly number[];
  /** Conversion rates for 1 … conversionMax yards to go (the last: that and longer). */
  readonly conversionMax: number;
}

/** The layout of content/ep_table.json. @see docs/03 §11.6 */
export const EP_LAYOUT: EpLayout = {
  ballOnStep: 5,
  distanceBuckets: [1, 2, 3, 4, 6, 8, 10, 13, 17, 99],
  conversionMax: 10,
};

export interface EpCounts {
  readonly layout: EpLayout;
  matches: number;
  readonly sum: number[][][];
  readonly n: number[][][];
  kickoffSum: number;
  kickoffN: number;
  patSum: number;
  patN: number;
  readonly convAtt: number[];
  readonly convMade: number[];
  readonly puntSum: number[];
  readonly puntN: number[];
}

const rowsOf = (l: EpLayout) => Math.ceil(100 / l.ballOnStep);
const grid = (l: EpLayout) =>
  [0, 1, 2, 3].map(() => Array.from({ length: rowsOf(l) }, () => l.distanceBuckets.map(() => 0)));

export function emptyEpCounts(layout: EpLayout = EP_LAYOUT): EpCounts {
  return {
    layout,
    matches: 0,
    sum: grid(layout),
    n: grid(layout),
    kickoffSum: 0,
    kickoffN: 0,
    patSum: 0,
    patN: 0,
    convAtt: Array(layout.conversionMax).fill(0) as number[],
    convMade: Array(layout.conversionMax).fill(0) as number[],
    puntSum: Array(rowsOf(layout)).fill(0) as number[],
    puntN: Array(rowsOf(layout)).fill(0) as number[],
  };
}

const other = (s: TeamSide): TeamSide => (s === 'HOME' ? 'AWAY' : 'HOME');
const half = (period: number) => (period <= 2 ? 1 : period <= 4 ? 2 : period);
const SNAPS = new Set(['RUN', 'PASS', 'PUNT', 'FIELD_GOAL', 'KNEEL', 'SPIKE']);
const TRY = new Set(['PAT_KICK', 'TWO_POINT']);

/**
 * The next score after each play (index-aligned), in the same half: the scoring team and its
 * value (a touchdown with the points of its try), or null.
 */
function nextScores(plays: readonly PlayRecord[]): ({ team: TeamSide; value: number } | null)[] {
  const out: ({ team: TeamSide; value: number } | null)[] = Array(plays.length).fill(null);
  let next: { team: TeamSide; value: number } | null = null;
  for (let i = plays.length - 1; i >= 0; i--) {
    const p = plays[i]!;
    if (i < plays.length - 1 && half(plays[i + 1]!.period) !== half(p.period)) next = null;
    const r = p.result;
    if (!TRY.has(p.kind) && r.points && r.scoringTeam) {
      let value = r.points;
      const t = plays[i + 1];
      if (r.score === 'TOUCHDOWN' && t && TRY.has(t.kind) && t.result.scoringTeam === r.scoringTeam)
        value += t.result.points ?? 0;
      next = { team: r.scoringTeam, value };
    }
    out[i] = next;
  }
  return out;
}

/** Adds one match. @see docs/03 §11.6 */
export function addMatchEp(c: EpCounts, r: MatchResult): void {
  const L = c.layout;
  c.matches++;
  const next = nextScores(r.plays);
  const row = (ballOn: number) =>
    Math.min(rowsOf(L) - 1, Math.max(0, Math.floor(ballOn / L.ballOnStep)));
  r.plays.forEach((p, i) => {
    // The next score from this snap on: a score on this very play counts.
    const s = next[i];
    const valueFor = (team: TeamSide) => (s ? (s.team === team ? s.value : -s.value) : 0);
    if (SNAPS.has(p.kind) && p.down >= 1 && p.down <= 4) {
      const col = L.distanceBuckets.findIndex((b) => p.distance <= b);
      const k = col < 0 ? L.distanceBuckets.length - 1 : col;
      c.sum[p.down - 1]![row(p.ballOn)]![k]! += valueFor(p.offense);
      c.n[p.down - 1]![row(p.ballOn)]![k]!++;
    }
    if (p.kind === 'KICKOFF') {
      c.kickoffSum += valueFor(other(p.offense));
      c.kickoffN++;
    }
    if (TRY.has(p.kind)) {
      c.patSum += p.result.scoringTeam === p.offense ? (p.result.points ?? 0) : 0;
      c.patN++;
    }
    const scrimmage = p.kind === 'RUN' || p.kind === 'PASS';
    if (scrimmage && (p.down === 3 || p.down === 4) && !p.result.type.startsWith('PENALTY')) {
      const d = Math.min(L.conversionMax, Math.max(1, p.distance)) - 1;
      c.convAtt[d]!++;
      if (p.result.firstDown || p.result.score === 'TOUCHDOWN') c.convMade[d]!++;
    }
    const net = p.result.kick?.net;
    if (p.kind === 'PUNT' && net !== undefined && !p.result.turnover) {
      c.puntSum[row(p.ballOn)]! += Math.min(100, p.ballOn + net);
      c.puntN[row(p.ballOn)]!++;
    }
  });
}

/**
 * The table: each cell's mean, pulled toward the approximation by `prior` samples
 * ((sum + prior × approx) / (n + prior)); conversions and punt ends likewise toward the
 * neighbours' overall mean. @see docs/03 §11.6
 */
export function buildEpTable(
  c: EpCounts,
  balance: BalanceConfig,
  meta: { engineVersion: string; seed: string; prior: number },
): EpTable {
  const L = c.layout;
  const k = meta.prior;
  const round = (x: number) => Math.round(x * 1000) / 1000;
  const ep = c.sum.map((down, d) =>
    down.map((row, r) =>
      row.map((sum, j) => {
        const ballOn = (r + 0.5) * L.ballOnStep;
        const lo = j === 0 ? 1 : L.distanceBuckets[j - 1]! + 1;
        const distance = Math.min(Math.max(lo, (lo + L.distanceBuckets[j]!) / 2), 25);
        const approx = expectedPoints(ballOn, d + 1, distance, balance);
        return round((sum + k * approx) / (c.n[d]![r]![j]! + k));
      }),
    ),
  );
  const convAll =
    c.convMade.reduce((a, b) => a + b, 0) /
    Math.max(
      1,
      c.convAtt.reduce((a, b) => a + b, 0),
    );
  return {
    engineVersion: meta.engineVersion,
    matches: c.matches,
    seed: meta.seed,
    ballOnStep: L.ballOnStep,
    distanceBuckets: [...L.distanceBuckets],
    ep,
    kickoff: round(
      c.kickoffN
        ? c.kickoffSum / c.kickoffN
        : expectedPoints(balance.ep.kickoffStart, 1, 10, balance),
    ),
    pat: round(c.patN ? c.patSum / c.patN : balance.ep.patValue),
    conversion: c.convAtt.map((a, i) => round((c.convMade[i]! + k * convAll) / (a + k))),
    puntEnd: c.puntSum.map((s, i) =>
      round((s + k * Math.min(100, (i + 0.5) * L.ballOnStep + 40)) / (c.puntN[i]! + k)),
    ),
  };
}
