/**
 * Game management by the coach: tempo, 4th down, two-point tries, kneel-downs, spikes,
 * last-second kicks and Hail Marys, onside and deep kickoffs, and timeouts.
 * @see docs/03_football_engine.md §11.5, §8.1, §8.5
 */
import type { BalanceConfig, RuleSet } from '@etoile/content';
import { clamp } from '../rng/dmath.ts';
import type { Rng } from '../rng/index.ts';
import { fieldGoalChance } from '../resolve/kick/kick.ts';
import { timeSituation } from '../situation/classify.ts';
import type { Tempo } from '../state/clock.ts';
import { TENTHS, opp, type GameState, type TeamSide } from '../state/game-state.ts';
import { DEFAULT_COACH, DEFAULT_OFFENSE_PLAN, type TeamSnapshot } from '../team/types.ts';

/** What comes next: a kind of play, a run or pass for the coach to call (SNAP), or a Hail Mary. */
export type CallKind =
  | 'SNAP'
  | 'HAIL_MARY'
  | 'KICKOFF'
  | 'ONSIDE_KICK'
  | 'FREE_KICK'
  | 'PAT_KICK'
  | 'TWO_POINT'
  | 'PUNT'
  | 'FIELD_GOAL'
  | 'KNEEL'
  | 'SPIKE';

export interface ManagementInput {
  readonly state: GameState;
  /** The team with the ball (kicking team on kicks). */
  readonly offense: TeamSnapshot;
  readonly defense: TeamSnapshot;
  readonly rules: RuleSet;
  readonly balance: BalanceConfig;
  readonly rng: Rng;
}

const margin = (gs: GameState, side: TeamSide = gs.possession) =>
  gs.score[side] - gs.score[opp(side)];

/** Tempo (§11.5): two-minute or desperation → HURRY, four-minute → MILK, else the plan's tempo. */
export function chooseTempo(gs: GameState, offense: TeamSnapshot): Tempo {
  if (gs.phase !== 'SCRIMMAGE') return 'NORMAL';
  const t = timeSituation(gs);
  if (t === 'TWO_MIN' || t === 'DESPERATION') return 'HURRY';
  if (t === 'FOUR_MIN') return 'MILK';
  const plan = (offense.plan ?? DEFAULT_OFFENSE_PLAN).tempo;
  return plan === 'HURRY' ? 'HURRY' : plan === 'SLOW' ? 'MILK' : 'NORMAL';
}

function fgChance(input: ManagementInput): number {
  return fieldGoalChance({
    kicking: input.offense,
    receiving: input.defense,
    state: input.state,
    balance: input.balance,
    rules: input.rules,
    rng: input.rng,
    situation: { offenseHome: false, clutch: false, neutral: true },
  });
}

/**
 * 4th down (§11.5): the table by ball position and distance (columns 1 / 2 / 3–4 / 5+), shifted
 * one column by the plan's aggression (aggressive: shorter, cautious or leading in the 4th:
 * longer). Inside the 5 it goes for it up to `goalLineGoDistance`. Late and behind by more than
 * the possessions left can make up: go (or a tying field goal at fgMinChance with 3 or fewer
 * behind). A weak game manager turns a GO one step cautious with max(0, cautiousBase − cautiousK
 * × GM) (one draw, only when that is above 0).
 */
export function fourthDownCall(input: ManagementInput): 'GO' | 'PUNT' | 'FIELD_GOAL' {
  const { state: gs, balance, rng } = input;
  const A = balance.ai;
  const toGo = Math.ceil(gs.distance10 / TENTHS);
  const ballOn = Math.round(gs.ballOn10 / TENTHS);
  const behind = -margin(gs);
  if (gs.period >= 4 && behind > 0) {
    const needed = Math.ceil(behind / A.pointsPerPossession);
    const left = Math.floor(gs.clock / A.secondsPerPossession);
    if (needed > left) return behind <= 3 && fgChance(input) >= A.fgMinChance ? 'FIELD_GOAL' : 'GO';
  }
  const plan = input.offense.plan ?? DEFAULT_OFFENSE_PLAN;
  const leading = gs.period >= 4 && behind < 0;
  const shift =
    (plan.aggression === 'AGGRESSIVE' ? -1 : plan.aggression === 'CAUTIOUS' ? 1 : 0) +
    (leading ? 1 : 0);
  const column = toGo <= 1 ? 0 : toGo <= 2 ? 1 : toGo <= 4 ? 2 : 3;
  const row = A.fourthDown.rows.findIndex((r) => ballOn <= r);
  const decide = (col: number): 'GO' | 'PUNT' | 'FIELD_GOAL' => {
    if (ballOn >= 95 && toGo <= A.goalLineGoDistance) return 'GO';
    const cell =
      A.fourthDown.table[row < 0 ? A.fourthDown.table.length - 1 : row]![clamp(col, 0, 3)]!;
    if (cell === 'GO') return 'GO';
    if (cell === 'PUNT') return 'PUNT';
    if (cell === 'FG') return 'FIELD_GOAL';
    return fgChance(input) >= A.fgMinChance ? 'FIELD_GOAL' : 'PUNT';
  };
  const call = decide(column + shift);
  if (call !== 'GO') return call;
  const gm = (input.offense.coach ?? DEFAULT_COACH).gameManagement;
  const p = Math.max(0, A.cautiousBase - A.cautiousK * gm);
  return p > 0 && rng.next() < p ? decide(column + shift + 1) : 'GO';
}

/**
 * Two-point try (§11.5): in the 4th quarter (and overtime) when the margin after the touchdown is
 * in `twoPointMargins`; an aggressive plan also goes when the success estimate is over 50%.
 */
export function twoPointGo(gs: GameState, offense: TeamSnapshot, balance: BalanceConfig): boolean {
  const A = balance.ai;
  if (
    (offense.plan ?? DEFAULT_OFFENSE_PLAN).aggression === 'AGGRESSIVE' &&
    A.twoPointEstimate > 0.5
  )
    return true;
  return gs.period >= 4 && A.twoPointMargins.includes(margin(gs));
}

/**
 * The lead can be kept by kneeling (§11.5): ahead in the 4th quarter (or overtime), and the clock
 * is no more than (downs before 4th + 1 if the clock runs − the opponent's timeouts) ×
 * `kneelSeconds`.
 */
export function canKneelOut(gs: GameState, balance: BalanceConfig): boolean {
  if (gs.phase !== 'SCRIMMAGE' || gs.period < 4 || margin(gs) <= 0) return false;
  const kneels =
    4 - gs.down + (gs.clockStatus === 'RUNNING' ? 1 : 0) - gs.timeouts[opp(gs.possession)];
  return kneels > 0 && gs.clock <= kneels * balance.ai.kneelSeconds;
}

/** Deep kickoff share: deepKickBase + deepKickK × (KPW − 70) of the kicker (§8.1). One draw. */
export function kickoffStrategy(
  kicking: TeamSnapshot,
  balance: BalanceConfig,
  rng: Rng,
): 'LANDING' | 'DEEP' {
  const id = kicking.depth.K?.[0];
  const kpw = kicking.players.find((p) => p.id === id)?.attrs.KPW ?? 70;
  const deep = clamp(balance.ai.deepKickBase + balance.ai.deepKickK * (kpw - 70), 0, 1);
  return rng.chance(deep) ? 'DEEP' : 'LANDING';
}

/**
 * What comes next (§11.5): onside or regular kickoff, free kick, two-point or PAT, kneel, the
 * last-second field goal or Hail Mary, spike, 4th-down decision, else a run or pass (SNAP).
 */
export function callKind(input: ManagementInput): CallKind {
  const { state: gs, balance } = input;
  const A = balance.ai;
  switch (gs.phase) {
    case 'KICKOFF': {
      const behind = -margin(gs);
      return gs.period >= 4 &&
        gs.clock <= A.onsideSeconds &&
        behind >= 1 &&
        behind <= A.onsideMaxDeficit
        ? 'ONSIDE_KICK'
        : 'KICKOFF';
    }
    case 'FREE_KICK':
      return 'FREE_KICK';
    case 'PAT':
      return twoPointGo(gs, input.offense, balance) ? 'TWO_POINT' : 'PAT_KICK';
    case 'END':
      throw new Error('no play after the end of the game');
    case 'SCRIMMAGE':
      break;
  }
  if (canKneelOut(gs, balance)) return 'KNEEL';
  const halfEnds = gs.period === 2 || gs.period >= 4;
  if (halfEnds && gs.clock <= A.lastPlaySeconds) {
    const m = margin(gs);
    const wantsPoints = gs.period === 2 || (m <= 0 && m >= -3);
    if (wantsPoints && fgChance(input) >= A.lastKickMinChance) return 'FIELD_GOAL';
    if ((gs.period === 2 || m <= 0) && gs.ballOn10 >= A.hailMaryFrom * TENTHS) return 'HAIL_MARY';
  }
  if (
    chooseTempo(gs, input.offense) === 'HURRY' &&
    gs.clockStatus === 'RUNNING' &&
    gs.clock <= A.spikeSeconds &&
    gs.clock > A.lastPlaySeconds &&
    gs.down < 4 &&
    gs.timeouts[gs.possession] === 0
  )
    return 'SPIKE';
  if (gs.down === 4) {
    const c = fourthDownCall(input);
    if (c !== 'GO') return c;
  }
  return 'SNAP';
}

/**
 * A timeout before the next snap (§11.5), with the clock running: the defense when behind or
 * tied in the last `defenseTimeoutSeconds` of the 4th quarter; the offense in its two-minute
 * drill (last `offenseTimeoutSeconds` of a half, behind or tied). Null: nobody.
 */
export function timeoutCall(gs: GameState, balance: BalanceConfig): TeamSide | null {
  if (gs.phase !== 'SCRIMMAGE' || gs.clockStatus !== 'RUNNING') return null;
  const A = balance.ai;
  const def = opp(gs.possession);
  if (
    gs.period >= 4 &&
    gs.clock <= A.defenseTimeoutSeconds &&
    margin(gs, def) <= 0 &&
    gs.timeouts[def] > 0
  )
    return def;
  const off = gs.possession;
  if (
    (gs.period === 2 || gs.period >= 4) &&
    gs.clock <= A.offenseTimeoutSeconds &&
    margin(gs, off) <= 0 &&
    gs.timeouts[off] > 0
  )
    return off;
  return null;
}
