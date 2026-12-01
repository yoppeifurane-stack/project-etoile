/**
 * PLACEHOLDER — temporary play calling and resolution so a whole match can run (T1-03).
 * Every function here is replaced by a real model, and every number below is deleted then:
 *
 *   chooseTempo                     → T1-19 coach AI clock tactics (docs/03 §11.5)
 *   callPlay: run/pass              → T1-17 coach AI offense (§11.2)
 *   callPlay: 4th down, two-point,
 *     kneel, spike, onside          → T1-19 situation tables (§11.5)
 *   resolve RUN                     → T1-12, T1-13 (§7)
 *   resolve PASS                    → T1-06 … T1-11 (§6)
 *   resolve kicks, PAT, two-point   → T1-14 (§8)
 *   penalties                       → T1-15 (§9)
 *
 * These numbers are deliberately NOT in balance.json (allowed for this placeholder only).
 * Randomness only from the 'sim' stream passed in.
 * @see docs/09_roadmap.md T1-03
 */
import type { RuleSet } from '@etoile/content';
import type { Rng } from '../rng/index.ts';
import {
  GOAL10,
  TENTHS,
  opp,
  type GameState,
  type PlayOutcome,
  type Tempo,
} from '../state/index.ts';
import type { PlayKind, ResultType } from './types.ts';

// ---------------------------------------------------------------- placeholder numbers

const P = {
  passRate: { base: 0.55, longThird: 0.8, longSecond: 0.65, short: 0.35, hurry: 0.85, milk: 0.3 },
  run: { mean: 3.4, sd: 3.6, bigChance: 0.1, bigMean: 10, fumbleLost: 0.005, outOfBounds: 0.08 },
  pass: {
    sack: 0.065,
    interception: 0.023,
    completion: 0.64, // of the passes that are neither sacks nor interceptions (≈ 0.64 overall)
    airMean: 6,
    airSd: 5,
    yacMean: 4.5,
    sackMean: 6.5,
    outOfBounds: 0.15,
    intDepthMean: 13,
    intReturnMean: 7,
  },
  penalty: { offensePreSnap: 0.025, defenseHolding: 0.015 },
  punt: {
    grossMean: 45,
    grossSd: 4.5,
    fairCatch: 0.35,
    returnMean: 9,
    returnSd: 5,
    muff: 0.01,
    breakaway: 0.02,
  },
  kickoff: {
    touchback: 0.3,
    short: 0.03,
    returnMean: 28,
    returnSd: 7,
    returnTd: 0.004,
    onsideRecovery: 0.1,
  },
  freeKickReturnMean: 33,
  pat: { kick: 0.94, twoPoint: 0.48 },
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
  seconds: {
    run: [4, 6],
    complete: [5, 8],
    incomplete: [4, 6],
    sack: [4, 6],
    punt: [8, 11],
    fg: [4, 5],
    kickReturn: [6, 10],
  },
} as const;

// ---------------------------------------------------------------- helpers

const yards = (gs: GameState) => gs.ballOn10 / TENTHS;
const toGo = (gs: GameState) => Math.ceil(gs.distance10 / TENTHS);
const lead = (gs: GameState) => gs.score[gs.possession] - gs.score[opp(gs.possession)];
const lateHalf = (gs: GameState) => gs.period === 2 || gs.period >= 4;
const lateGame = (gs: GameState) => gs.period >= 4;
const tenths = (y: number) => Math.round(y * TENTHS);
const secs = (rng: Rng, range: readonly [number, number], extra = 0) =>
  Math.max(1, rng.int(range[0], range[1]) + Math.round(extra));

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
}

function penaltyOrNull(rng: Rng): Resolved | null {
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

function run(gs: GameState, rng: Rng): Resolved {
  let gain = rng.normal(P.run.mean, P.run.sd);
  if (rng.chance(P.run.bigChance)) gain += rng.exponential(P.run.bigMean);
  const gain10 = Math.min(tenths(gain), GOAL10 - gs.ballOn10);
  const seconds = secs(rng, P.seconds.run, 0.1 * Math.max(0, gain));
  if (rng.chance(P.run.fumbleLost)) {
    const at10 = gs.ballOn10 + Math.max(0, gain10);
    return {
      outcome: {
        type: 'TURNOVER',
        kind: 'FUMBLE',
        at10,
        return10: tenths(rng.exponential(3)),
        seconds,
      },
      type: 'FUMBLE',
      yards: Math.round(Math.max(0, gain10) / TENTHS),
    };
  }
  const outOfBounds = rng.chance(P.run.outOfBounds);
  return {
    outcome: { type: 'SCRIMMAGE', yards10: gain10, seconds, outOfBounds },
    type: Math.round(gain10 / TENTHS) < 0 ? 'RUN_LOSS' : 'RUN',
    yards: Math.round(gain10 / TENTHS),
  };
}

function pass(gs: GameState, rng: Rng): Resolved {
  const p = P.pass;
  if (rng.chance(p.sack)) {
    const loss10 = tenths(Math.max(1, rng.normal(p.sackMean, 2)));
    return {
      outcome: { type: 'SCRIMMAGE', yards10: -loss10, seconds: secs(rng, P.seconds.sack) },
      type: 'SACK',
      yards: -Math.round(loss10 / TENTHS),
    };
  }
  if (rng.chance(p.interception)) {
    const at10 = gs.ballOn10 + tenths(Math.max(0, rng.normal(p.intDepthMean, 7)));
    const return10 = tenths(rng.exponential(p.intReturnMean));
    const outcome: PlayOutcome = {
      type: 'TURNOVER',
      kind: 'INTERCEPTION',
      at10,
      return10,
      seconds: secs(rng, P.seconds.complete),
    };
    return { outcome, type: 'INTERCEPTION', yards: 0 };
  }
  if (rng.chance(p.completion)) {
    const gain = rng.normal(p.airMean, p.airSd) + rng.exponential(p.yacMean);
    const gain10 = Math.min(tenths(gain), GOAL10 - gs.ballOn10);
    const outOfBounds = rng.chance(p.outOfBounds);
    return {
      outcome: {
        type: 'SCRIMMAGE',
        yards10: gain10,
        seconds: secs(rng, P.seconds.complete, 0.1 * gain),
        outOfBounds,
      },
      type: 'COMPLETE',
      yards: Math.round(gain10 / TENTHS),
    };
  }
  return {
    outcome: {
      type: 'SCRIMMAGE',
      yards10: 0,
      seconds: secs(rng, P.seconds.incomplete),
      incomplete: true,
    },
    type: 'INCOMPLETE',
    yards: 0,
  };
}

function punt(gs: GameState, rng: Rng): Resolved {
  const p = P.punt;
  const seconds = secs(rng, P.seconds.punt);
  const land10 = gs.ballOn10 + tenths(rng.normal(p.grossMean, p.grossSd));
  if (land10 >= GOAL10)
    return {
      outcome: { type: 'PUNT', result: 'TOUCHBACK', seconds },
      type: 'PUNT_TOUCHBACK',
      yards: 0,
    };
  if (rng.chance(p.muff)) {
    return {
      outcome: { type: 'PUNT', result: 'KICKING_RECOVERS', end10: land10, seconds },
      type: 'PUNT_MUFF',
      yards: 0,
    };
  }
  let ret = rng.chance(p.fairCatch) ? 0 : Math.max(0, rng.normal(p.returnMean, p.returnSd));
  if (rng.chance(p.breakaway)) ret += rng.exponential(25);
  const end10 = land10 - tenths(ret);
  return { outcome: { type: 'PUNT', result: 'RETURN', end10, seconds }, type: 'PUNT', yards: 0 };
}

function kickoff(kind: PlayKind, rng: Rng): Resolved {
  const k = P.kickoff;
  const seconds = secs(rng, P.seconds.kickReturn);
  if (kind === 'ONSIDE_KICK') {
    if (rng.chance(k.onsideRecovery)) {
      return {
        outcome: { type: 'KICKOFF', result: 'ONSIDE_RECOVERED', end10: tenths(46), seconds: 2 },
        type: 'ONSIDE_RECOVERED',
        yards: 0,
      };
    }
    return {
      outcome: { type: 'KICKOFF', result: 'RETURN', end10: tenths(54), seconds: 2 },
      type: 'ONSIDE_FAILED',
      yards: 0,
    };
  }
  if (kind === 'FREE_KICK') {
    const end = Math.round(Math.min(99, Math.max(1, rng.normal(P.freeKickReturnMean, 7))));
    return {
      outcome: { type: 'KICKOFF', result: 'RETURN', end10: tenths(end), seconds },
      type: 'KICK_RETURN',
      yards: end,
    };
  }
  if (rng.chance(k.touchback))
    return { outcome: { type: 'KICKOFF', result: 'TOUCHBACK' }, type: 'KICK_TOUCHBACK', yards: 0 };
  if (rng.chance(k.short))
    return { outcome: { type: 'KICKOFF', result: 'SHORT' }, type: 'KICK_SHORT', yards: 0 };
  const end = rng.chance(k.returnTd)
    ? 100
    : Math.round(Math.min(99, Math.max(1, rng.normal(k.returnMean, k.returnSd))));
  return {
    outcome: { type: 'KICKOFF', result: 'RETURN', end10: tenths(end), seconds },
    type: 'KICK_RETURN',
    yards: end,
  };
}

/** PLACEHOLDER (T1-06 … T1-15). The outcome of the called play. */
export function resolvePlay(kind: PlayKind, gs: GameState, rules: RuleSet, rng: Rng): Resolved {
  if (kind === 'RUN' || kind === 'PASS') {
    const foul = penaltyOrNull(rng);
    if (foul) return foul;
  }
  switch (kind) {
    case 'RUN':
      return run(gs, rng);
    case 'PASS':
      return pass(gs, rng);
    case 'PUNT':
      return punt(gs, rng);
    case 'FIELD_GOAL': {
      const good = rng.chance(fgChance(yards(gs), rules));
      return {
        outcome: { type: 'FIELD_GOAL', good, seconds: secs(rng, P.seconds.fg) },
        type: good ? 'FG_GOOD' : 'FG_MISS',
        yards: 0,
      };
    }
    case 'PAT_KICK': {
      const good = rng.chance(P.pat.kick);
      return {
        outcome: { type: 'PAT', attempt: 'KICK', good },
        type: good ? 'PAT_GOOD' : 'PAT_MISS',
        yards: 0,
      };
    }
    case 'TWO_POINT': {
      const good = rng.chance(P.pat.twoPoint);
      return {
        outcome: { type: 'PAT', attempt: 'TWO_POINT', good },
        type: good ? 'TWO_POINT_GOOD' : 'TWO_POINT_MISS',
        yards: 0,
      };
    }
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
    case 'KICKOFF':
    case 'ONSIDE_KICK':
    case 'FREE_KICK':
      return kickoff(kind, rng);
  }
}
