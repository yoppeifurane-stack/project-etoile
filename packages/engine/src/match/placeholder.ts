/**
 * PLACEHOLDER — temporary play calling and resolution so a whole match can run (T1-03).
 * Every function here is replaced by a real model, and every number below is deleted then:
 *
 *   chooseTempo                     → T1-19 coach AI clock tactics (docs/03 §11.5)
 *   callPlay: run/pass              → T1-17 coach AI offense (§11.2)
 *   callPlay: 4th down, two-point,
 *     kneel, spike, onside          → T1-19 situation tables (§11.5)
 *   pickPassCall, pickRunCall, pickTwoPointCall (which play / defensive call) → T1-17, T1-18
 *   kickoffStrategy (deep or landing zone) → T1-19 (§8.1)
 *   penalties                       → T1-15 (§9)
 * Resolution is real: passes since T1-10, runs since T1-13, kicks and two-point tries since T1-14.
 *
 * These numbers are deliberately NOT in balance.json (allowed for this placeholder only).
 * Randomness only from the 'sim' stream passed in.
 * @see docs/09_roadmap.md T1-03
 */
import type { ContentPack, DefCall, OffPlay, RuleSet } from '@etoile/content';
import type { Rng } from '../rng/index.ts';
import { TENTHS, opp, type GameState, type PlayOutcome, type Tempo } from '../state/index.ts';
import type { PassAnalysis } from '../resolve/pass/pass.ts';
import type { RunAnalysis } from '../resolve/run/run.ts';
import type { KickAnalysis } from '../resolve/kick/kick.ts';
import type { PlayKind, ResultType } from './types.ts';

// ---------------------------------------------------------------- placeholder numbers

const P = {
  passRate: { base: 0.55, longThird: 0.8, longSecond: 0.65, short: 0.35, hurry: 0.85, milk: 0.3 },
  penalty: { offensePreSnap: 0.025, defenseHolding: 0.015 },
  kickoffDeep: 0.25,
  /** FG make rate by kick distance (yd): 25 → 98%, 35 → 92%, 45 → 82%, 52 → 68% (docs/03 §8.3). */
  fg: [
    [25, 0.98],
    [35, 0.92],
    [45, 0.82],
    [52, 0.68],
    [60, 0.36],
    [66, 0.05],
  ] as const,
  /** Two-point tries in the 4th quarter by the margin after the touchdown (docs/03 §11.5). */
  twoPointMargins: [-2, -5, -10, -13, 1, 5, 12],
} as const;

// ---------------------------------------------------------------- helpers

const yards = (gs: GameState) => gs.ballOn10 / TENTHS;
const toGo = (gs: GameState) => Math.ceil(gs.distance10 / TENTHS);
const lead = (gs: GameState) => gs.score[gs.possession] - gs.score[opp(gs.possession)];
const lateHalf = (gs: GameState) => gs.period === 2 || gs.period >= 4;
const lateGame = (gs: GameState) => gs.period >= 4;
const tenths = (y: number) => Math.round(y * TENTHS);

/** Placeholder FG make rate for a kick from the line of scrimmage `ballOn` (yards). */
export function fgChance(ballOn: number, rules: RuleSet): number {
  const d = 100 - ballOn + rules.fieldGoal.snapDepth + 10;
  const table = P.fg;
  if (d <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [d1, p1] = table[i]!;
    const [d0, p0] = table[i - 1]!;
    if (d <= d1) return p0 + ((p1 - p0) * (d - d0)) / (d1 - d0);
  }
  return 0;
}

// ---------------------------------------------------------------- calling

/** PLACEHOLDER (T1-19). */
export function chooseTempo(gs: GameState): Tempo {
  if (gs.phase !== 'SCRIMMAGE') return 'NORMAL';
  if (lateHalf(gs) && gs.clock <= 120 && (gs.period === 2 || lead(gs) <= 0)) return 'HURRY';
  if (lateGame(gs) && gs.clock <= 300 && lead(gs) > 0) return 'MILK';
  return 'NORMAL';
}

function fourthDown(gs: GameState, rules: RuleSet): 'GO' | 'PUNT' | 'FIELD_GOAL' {
  const y = yards(gs);
  const d = toGo(gs);
  const fg = fgChance(y, rules);
  if (lateGame(gs) && gs.clock <= 300 && lead(gs) < 0) {
    return lead(gs) >= -3 && fg >= 0.5 ? 'FIELD_GOAL' : 'GO';
  }
  if (y < 30) return 'PUNT';
  if (y < 45) return d <= 1 ? 'GO' : 'PUNT';
  if (y < 60) return d <= 2 ? 'GO' : 'PUNT';
  if (y < 68) return d <= 4 ? 'GO' : fg >= 0.55 ? 'FIELD_GOAL' : 'PUNT';
  if (d <= 2 || (y >= 95 && d <= 3)) return 'GO';
  return 'FIELD_GOAL';
}

function runOrPass(gs: GameState, tempo: Tempo, rng: Rng): 'RUN' | 'PASS' {
  const r = P.passRate;
  const d = toGo(gs);
  let p: number = r.base;
  if (d <= 2) p = r.short;
  else if (gs.down >= 3 && d >= 7) p = r.longThird;
  else if (gs.down === 2 && d >= 8) p = r.longSecond;
  if (tempo === 'HURRY') p = r.hurry;
  if (tempo === 'MILK') p = r.milk;
  return rng.chance(p) ? 'PASS' : 'RUN';
}

/** PLACEHOLDER (T1-17, T1-19). The play called for the current state. */
export function callPlay(gs: GameState, tempo: Tempo, rules: RuleSet, rng: Rng): PlayKind {
  switch (gs.phase) {
    case 'KICKOFF': {
      const behind = -lead(gs);
      return lateGame(gs) && gs.clock <= 180 && behind >= 1 && behind <= 16
        ? 'ONSIDE_KICK'
        : 'KICKOFF';
    }
    case 'FREE_KICK':
      return 'FREE_KICK';
    case 'PAT':
      return lateGame(gs) && (P.twoPointMargins as readonly number[]).includes(lead(gs))
        ? 'TWO_POINT'
        : 'PAT_KICK';
    case 'END':
      throw new Error('no play after the end of the game');
    case 'SCRIMMAGE':
      break;
  }
  if (lateGame(gs) && lead(gs) > 0 && gs.clock <= 120 && gs.down < 4) return 'KNEEL';
  const fg = fgChance(yards(gs), rules);
  if (
    lateHalf(gs) &&
    gs.clock <= 8 &&
    fg >= 0.5 &&
    (gs.period === 2 || (lead(gs) <= 0 && lead(gs) >= -3))
  ) {
    return 'FIELD_GOAL';
  }
  if (
    tempo === 'HURRY' &&
    gs.clockStatus === 'RUNNING' &&
    gs.clock <= 40 &&
    gs.clock > 8 &&
    gs.down < 4
  ) {
    return 'SPIKE';
  }
  if (gs.down === 4) {
    const choice = fourthDown(gs, rules);
    if (choice !== 'GO') return choice;
  }
  return runOrPass(gs, tempo, rng);
}

// ---------------------------------------------------------------- resolution

export interface Resolved {
  readonly outcome: PlayOutcome;
  readonly type: ResultType;
  /** Gain for the record (whole yards); kick results use the start spot. */
  readonly yards: number;
  /** The quarterback was hit while throwing (T1-10b). */
  readonly qbHit?: boolean;
  /** Pass analysis (pass plays only, T1-10c). */
  readonly pass?: PassAnalysis;
  /** Run analysis (run plays only, T1-13). */
  readonly run?: RunAnalysis;
  /** Kick analysis (kicks only, T1-14). */
  readonly kick?: KickAnalysis;
}

/** PLACEHOLDER (T1-15): a pre-snap or holding penalty on a run or pass. */
export function penaltyOrNull(rng: Rng): Resolved | null {
  if (rng.chance(P.penalty.offensePreSnap)) {
    return {
      outcome: { type: 'PENALTY', by: 'OFFENSE', yards10: tenths(5) },
      type: 'PENALTY_OFFENSE',
      yards: 5,
    };
  }
  if (rng.chance(P.penalty.defenseHolding)) {
    const outcome: PlayOutcome = {
      type: 'PENALTY',
      by: 'DEFENSE',
      yards10: tenths(5),
      autoFirstDown: true,
      seconds: 6,
    };
    return { outcome, type: 'PENALTY_DEFENSE', yards: 5 };
  }
  return null;
}

/**
 * PLACEHOLDER (T1-17, T1-18): a pass play and a defensive call, each chosen evenly from the
 * content. Screens wait for T1-11.
 */
/**
 * PLACEHOLDER (T1-17, T1-18): a run play and a defensive call, each chosen evenly; the QB sneak
 * only with a yard or less to go (T1-13).
 */
export function pickRunCall(
  content: ContentPack,
  gs: GameState,
  rng: Rng,
): { play: OffPlay; call: DefCall } {
  const sneakOk = gs.distance10 <= TENTHS;
  const plays = content.offPlays.filter(
    (p) =>
      p.kind === 'RUN' &&
      (sneakOk || content.runConcepts.find((c) => c.id === p.run?.concept)?.scheme !== 'PUSH'),
  );
  const play = plays[rng.int(0, plays.length - 1)]!;
  const call = content.defCalls[rng.int(0, content.defCalls.length - 1)]!;
  return { play, call };
}

export function pickPassCall(content: ContentPack, rng: Rng): { play: OffPlay; call: DefCall } {
  const plays = content.offPlays.filter((p) => p.kind === 'PASS');
  const play = plays[rng.int(0, plays.length - 1)]!;
  const call = content.defCalls[rng.int(0, content.defCalls.length - 1)]!;
  return { play, call };
}

/** PLACEHOLDER (T1-19): deep kickoffs 25% of the time, else the landing zone (docs/03 §8.1). */
export function kickoffStrategy(rng: Rng): 'LANDING' | 'DEEP' {
  return rng.chance(P.kickoffDeep) ? 'DEEP' : 'LANDING';
}

/**
 * PLACEHOLDER (T1-17, T1-19): a two-point play (docs/03 §8.4) — half runs, half passes, from the
 * goal-line and short-yardage plays (no sneak) and the quick passes; any defensive call.
 */
export function pickTwoPointCall(content: ContentPack, rng: Rng): { play: OffPlay; call: DefCall } {
  const push = (p: OffPlay) =>
    content.runConcepts.find((c) => c.id === p.run?.concept)?.scheme === 'PUSH';
  const tagged = (p: OffPlay) => p.aiTags.includes('goalLine') || p.aiTags.includes('shortYardage');
  const runs = content.offPlays.filter((p) => p.kind === 'RUN' && tagged(p) && !push(p));
  const passes = content.offPlays.filter(
    (p) => p.kind === 'PASS' && (tagged(p) || p.family === 'QUICK'),
  );
  const pool = rng.chance(0.5) ? runs : passes;
  const play = pool[rng.int(0, pool.length - 1)]!;
  const call = content.defCalls[rng.int(0, content.defCalls.length - 1)]!;
  return { play, call };
}

/** The outcome of a kneel-down or a spike (other plays are resolved in match.ts). */
export function resolvePlay(kind: PlayKind): Resolved {
  switch (kind) {
    case 'KNEEL':
      return {
        outcome: { type: 'SCRIMMAGE', yards10: -TENTHS, seconds: 1 },
        type: 'KNEEL',
        yards: -1,
      };
    case 'SPIKE':
      return {
        outcome: { type: 'SCRIMMAGE', yards10: 0, seconds: 1, incomplete: true },
        type: 'SPIKE',
        yards: 0,
      };
    default:
      throw new Error(`${kind} is resolved in match.ts`);
  }
}
