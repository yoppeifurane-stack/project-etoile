/**
 * The clock, periods and overtime around advanceState (docs/03 §5.6 rows 12–14):
 *   beforeSnap  — run the time between plays (tempo), two-minute warning, period ending before a snap
 *   afterPlay   — advanceState + play time, when the clock stops, two-minute warning,
 *                 end of period / halftime / overtime / game
 *   callTimeout — stop the clock and use a timeout (when to call one is T1-19)
 * Pure: returns new states; randomness only from the given rng. Whole seconds throughout.
 * @see docs/03_football_engine.md §2.1, §2.2, §5.6, §10
 */
import type { BalanceConfig, RuleSet } from '@etoile/content';
import type { Rng } from '../rng/index.ts';
import { advanceState } from './advance.ts';
import {
  FIRST_DOWN10,
  TENTHS,
  opp,
  type ClockStatus,
  type GameState,
  type MatchResult,
  type TeamSide,
} from './game-state.ts';
import type { PlayOutcome } from './outcome.ts';

/** Pace between plays, chosen by the coach AI (T1-19). @see docs/03 §10.2 */
export type Tempo = 'HURRY' | 'NORMAL' | 'MILK';

/** Everything the clock needs besides the state. */
export interface MatchRules {
  readonly rules: RuleSet;
  readonly balance: BalanceConfig;
  readonly playoff: boolean;
}

/** Overtime periods follow the 4th-quarter out-of-bounds rule (docs/03 §2.2). */
const LAST_REGULATION_PERIOD = 4;

/** Winner of a coin toss, from the match rng. */
export function coinToss(rng: Rng): TeamSide {
  return rng.chance(0.5) ? 'HOME' : 'AWAY';
}

function assertLive(gs: GameState): void {
  if (gs.phase === 'END') throw new Error('the game is over (phase END)');
}

const leader = (gs: GameState): MatchResult =>
  gs.score.HOME > gs.score.AWAY ? 'HOME' : gs.score.AWAY > gs.score.HOME ? 'AWAY' : 'TIE';

const endGame = (gs: GameState): GameState => ({
  ...gs,
  phase: 'END',
  clock: 0,
  clockStatus: 'STOPPED',
  untimedDown: false,
  result: leader(gs),
});

const hasWarning = (gs: GameState, m: MatchRules) =>
  (m.rules.twoMinuteWarning.periods as readonly number[]).includes(gs.period) &&
  !gs.twoMinuteWarningDone[gs.period as 2 | 4];

const warned = (gs: GameState) => ({ ...gs.twoMinuteWarningDone, [gs.period]: true });

function startOvertime(gs: GameState, m: MatchRules, rng: Rng): GameState {
  const receiver = coinToss(rng);
  const ot = m.playoff ? m.rules.overtime.playoff : m.rules.overtime.regular;
  const t = m.rules.timeouts.perOvertime;
  return {
    ...gs,
    period: LAST_REGULATION_PERIOD + 1,
    clock: ot.periodSeconds,
    clockStatus: 'STOPPED',
    timeouts: { HOME: t, AWAY: t },
    phase: 'KICKOFF',
    possession: opp(receiver),
    ballOn10: m.rules.kickoff.spot * TENTHS,
    down: 1,
    distance10: FIRST_DOWN10,
    untimedDown: false,
    otState: {
      firstPossession: receiver,
      possessionsDone: { HOME: 0, AWAY: 0 },
      suddenDeath: false,
    },
  };
}

/**
 * The period has run out (clock 0). Quarters 1 and 3 carry the drive over; the 2nd is halftime;
 * after the 4th, a tie goes to overtime; overtime ends tied in the regular season and continues
 * in the playoffs. @see docs/03 §5.6 rows 12, 14
 */
function endPeriod(gs: GameState, m: MatchRules, rng: Rng): GameState {
  const { rules } = m;
  const nextPeriod = (seconds: number): GameState => ({
    ...gs,
    period: gs.period + 1,
    clock: seconds,
    clockStatus: 'STOPPED',
    untimedDown: false,
  });
  if (gs.period === 1 || gs.period === 3) return nextPeriod(rules.game.periodSeconds);
  if (gs.period === 2) {
    const t = rules.timeouts.perHalf;
    return {
      ...nextPeriod(rules.game.periodSeconds),
      timeouts: { HOME: t, AWAY: t },
      phase: 'KICKOFF',
      possession: opp(gs.openingKicker),
      ballOn10: rules.kickoff.spot * TENTHS,
      down: 1,
      distance10: FIRST_DOWN10,
    };
  }
  if (leader(gs) !== 'TIE') return endGame(gs);
  if (gs.period === LAST_REGULATION_PERIOD) return startOvertime(gs, m, rng);
  if (m.playoff) return nextPeriod(rules.overtime.playoff.periodSeconds);
  const played = gs.period - LAST_REGULATION_PERIOD;
  return played >= rules.overtime.regular.maxPeriods
    ? endGame(gs)
    : nextPeriod(rules.overtime.regular.periodSeconds);
}

/**
 * Time between plays: the tempo time while the clock runs (minus the ready discount after an
 * early out of bounds), nothing while it is stopped. Stops at 2:00 for the two-minute warning;
 * ends the period when the time runs out before the snap.
 * @see docs/03 §10.2, §5.6 rows 12–13
 */
export function beforeSnap(gs: GameState, tempo: Tempo, m: MatchRules, rng: Rng): GameState {
  assertLive(gs);
  if (gs.clockStatus === 'STOPPED' || gs.untimedDown) return gs;
  const range = m.balance.clock[tempo === 'HURRY' ? 'hurry' : tempo === 'MILK' ? 'milk' : 'normal'];
  const discount = gs.clockStatus === 'RESTART_ON_READY' ? m.balance.clock.oobRestartDiscount : 0;
  const runoff = Math.max(0, rng.int(range.min, range.max) - discount);
  const warning = m.rules.twoMinuteWarning.seconds;
  if (hasWarning(gs, m) && gs.clock > warning && gs.clock - runoff <= warning) {
    return { ...gs, clock: warning, clockStatus: 'STOPPED', twoMinuteWarningDone: warned(gs) };
  }
  const clock = gs.clock - runoff;
  if (clock <= 0) return endPeriod({ ...gs, clock: 0 }, m, rng);
  return { ...gs, clock };
}

/** Out of bounds stops the clock fully only late in a half (rules.outOfBoundsFullStop). */
function outOfBoundsStops(period: number, clock: number, rules: RuleSet): boolean {
  const p = Math.min(period, LAST_REGULATION_PERIOD);
  return rules.outOfBoundsFullStop.some((e) => e.period === p && clock <= e.underSeconds);
}

/** How the clock stands after the play. @see docs/03 §2.1 */
function statusAfter(
  prev: GameState,
  moved: GameState,
  out: PlayOutcome,
  clock: number,
  rules: RuleSet,
): ClockStatus {
  if (out.type !== 'SCRIMMAGE') return 'STOPPED'; // kicks, turnovers, tries, penalties
  const scored = moved.score.HOME !== prev.score.HOME || moved.score.AWAY !== prev.score.AWAY;
  const changed = moved.phase !== 'SCRIMMAGE' || moved.possession !== prev.possession;
  if (scored || changed || out.incomplete) return 'STOPPED';
  if (out.outOfBounds)
    return outOfBoundsStops(prev.period, clock, rules) ? 'STOPPED' : 'RESTART_ON_READY';
  return 'RUNNING';
}

/**
 * Overtime: count finished possessions and decide whether the game is over.
 * @see docs/03 §5.6 row 14, §2.2 (a game-deciding touchdown has no try)
 */
function overtime(prev: GameState, next: GameState): GameState {
  const ot = prev.otState;
  if (!ot || next.phase === 'END') return next;
  const first = ot.firstPossession;
  const second = opp(first);
  const offense = prev.possession;
  const onOffense = prev.phase === 'SCRIMMAGE' || prev.phase === 'PAT';
  const keeps = (next.phase === 'SCRIMMAGE' || next.phase === 'PAT') && next.possession === offense;
  const done = { ...ot.possessionsDone };
  if (onOffense && !keeps) done[offense] += 1;

  const defenseScoredOnFirst =
    prev.phase === 'SCRIMMAGE' &&
    offense === first &&
    ot.possessionsDone[first] === 0 &&
    next.score[second] > prev.score[second];
  const secondTakesLead =
    done[first] >= 1 && offense === second && next.score[second] > next.score[first];
  const bothDone = done[first] >= 1 && done[second] >= 1;
  const differ = leader(next) !== 'TIE';

  if (defenseScoredOnFirst || secondTakesLead || ((ot.suddenDeath || bothDone) && differ))
    return endGame(next);
  return {
    ...next,
    otState: { ...ot, possessionsDone: done, suddenDeath: ot.suddenDeath || bothDone },
  };
}

/**
 * The state after a play: position and score (advanceState), then the clock.
 * The try after a touchdown and an untimed down take no time; when the period has run out, the
 * try is still played, and a defensive foul on the last play gives one untimed down.
 * @see docs/03 §5.6 rows 1–14, §10
 */
export function afterPlay(gs: GameState, out: PlayOutcome, m: MatchRules, rng: Rng): GameState {
  assertLive(gs);
  const moved = advanceState(gs, out, m.rules);
  const untimed = gs.untimedDown || gs.phase === 'PAT';
  const clock = Math.max(0, gs.clock - (untimed ? 0 : (out.seconds ?? 0)));
  let next: GameState = {
    ...moved,
    clock,
    clockStatus: statusAfter(gs, moved, out, clock, m.rules),
    untimedDown: false,
  };

  const warning = m.rules.twoMinuteWarning.seconds;
  if (hasWarning(gs, m) && gs.clock > warning && clock <= warning && clock > 0) {
    next = { ...next, clockStatus: 'STOPPED', twoMinuteWarningDone: warned(gs) };
  }

  next = overtime(gs, next);
  if (next.phase === 'END' || clock > 0 || next.phase === 'PAT') return next;

  const defensiveFoulOnLastPlay =
    out.type === 'PENALTY' && out.by === 'DEFENSE' && (gs.clock > 0 || gs.untimedDown);
  if (defensiveFoulOnLastPlay) return { ...next, untimedDown: true };
  return endPeriod(next, m, rng);
}

/**
 * `side` calls a timeout: the clock stops and one timeout is used.
 * @see docs/03 §2.1, §11.5
 */
export function callTimeout(gs: GameState, side: TeamSide): GameState {
  assertLive(gs);
  if (gs.timeouts[side] <= 0) throw new Error(`${side} has no timeouts left`);
  return {
    ...gs,
    clockStatus: 'STOPPED',
    timeouts: { ...gs.timeouts, [side]: gs.timeouts[side] - 1 },
  };
}
