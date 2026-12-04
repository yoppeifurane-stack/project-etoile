/**
 * Defensive play calling by the coach: the front from the offense's personnel, the coverage
 * from the situation, the plan and the expected pass rate, a blitz by the plan's rate and the
 * situation, and the disguise; plus the defense's memory of the offense's run/pass habits.
 * @see docs/03_football_engine.md §11.3, §11.4
 */
import type { BalanceConfig, ContentPack, DefCall, Personnel } from '@etoile/content';
import { clamp } from '../rng/dmath.ts';
import type { Rng } from '../rng/index.ts';
import { classifySituation } from '../situation/classify.ts';
import type { DownDistance } from '../situation/down-distance.ts';
import { TENTHS, type GameState } from '../state/game-state.ts';
import { DEFAULT_COACH, DEFAULT_DEFENSE_PLAN, type TeamSnapshot } from '../team/types.ts';
import { inPlaybook, playbookFilter, playbookWeight } from '../team/playbook.ts';

/** The defense's memory of the offense (§11.4): runs and passes by situation and personnel. */
export interface DefenseMemory {
  readonly runPass: Record<string, { run: number; pass: number }>;
}

export function emptyDefenseMemory(): DefenseMemory {
  return { runPass: {} };
}

/** 4th down counts as the 3rd-down bucket of the same distance. */
function bucketOf(gs: GameState): Exclude<DownDistance, '4_X'> {
  const dd = classifySituation(gs).downDist;
  if (dd !== '4_X') return dd;
  const d = Math.ceil(gs.distance10 / TENTHS);
  return d <= 2 ? '3_SHORT' : d <= 6 ? '3_MED' : d <= 12 ? '3_LONG' : '3_XLONG';
}

const key = (gs: GameState, personnel: string) => `${bucketOf(gs)}|${personnel}`;

/** Remembers what the offense ran from this situation and personnel. */
export function rememberOffense(
  m: DefenseMemory,
  gs: GameState,
  personnel: string,
  kind: 'RUN' | 'PASS',
): void {
  const c = (m.runPass[key(gs, personnel)] ??= { run: 0, pass: 0 });
  if (kind === 'RUN') c.run++;
  else c.pass++;
}

/**
 * The expected pass rate (§11.4): this match's passes and runs for the situation and personnel,
 * with `passPriorN × (1.5 − adaptability/100)` pseudo-plays at the league rate `passPrior`, plus
 * noise N(0, pPassNoise × (1 − defPlaycalling/100)). One draw when the noise is not zero.
 */
export function estimatePassProb(
  m: DefenseMemory,
  gs: GameState,
  personnel: string,
  team: TeamSnapshot,
  balance: BalanceConfig,
  rng: Rng,
): number {
  const A = balance.ai;
  const coach = team.coach ?? DEFAULT_COACH;
  const prior = A.passPrior[bucketOf(gs)];
  const n = A.passPriorN * (1.5 - coach.adaptability / 100);
  const c = m.runPass[key(gs, personnel)] ?? { run: 0, pass: 0 };
  const p = (c.pass + n * prior) / (c.run + c.pass + n);
  const sd = A.pPassNoise * (1 - coach.defPlaycalling / 100);
  return clamp(p + (sd > 0 ? rng.normal(0, sd) : 0), 0, 1);
}

/**
 * The front by personnel (§11.3): 11 → Nickel, 10 / 00 → Dime, two or more tight ends or backs
 * (21, 12, 22, 13) → the plan's base front, or Goal Line inside the 5 or with a yard to go when
 * two tight ends and a back or more (22, 13).
 */
export function chooseFront(
  personnel: Personnel | string,
  gs: GameState,
  team: TeamSnapshot,
): string {
  const plan = team.defensePlan ?? DEFAULT_DEFENSE_PLAN;
  if (personnel === '11') return 'NICKEL';
  if (personnel === '10' || personnel === '00') return 'DIME';
  const heavy = personnel === '22' || personnel === '13';
  const short = gs.ballOn10 >= 950 || gs.distance10 <= TENTHS;
  if (heavy && short) return 'GOAL_LINE_D';
  return plan.baseFront;
}

/**
 * An alternate front now and then (T7-06): a front whose `alternateOf` lists the front the
 * personnel called for replaces it with chance `balance.ai.altFrontShare[id]` (one draw per
 * alternate with a share above 0, in id order), if the team's playbook keeps one of its calls.
 * @see docs/03_football_engine.md §11.3
 */
export function pickAlternateFront(
  front: string,
  team: TeamSnapshot,
  content: ContentPack,
  balance: BalanceConfig,
  rng: Rng,
): string {
  const alts = content.fronts
    .filter((f) => f.alternateOf?.includes(front))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const alt of alts) {
    const share = balance.ai.altFrontShare[alt.id] ?? 0;
    if (share <= 0) continue;
    const callable = content.defCalls.some(
      (c) => c.front === alt.id && inPlaybook(team, 'defense', c.id),
    );
    if (!callable) continue;
    if (rng.next() < share) return alt.id;
  }
  return front;
}

export interface CallDefenseInput {
  readonly state: GameState;
  /** The defending team. */
  readonly team: TeamSnapshot;
  /** What the defense sees before the snap. */
  readonly visible: { readonly personnel: string; readonly formation: string };
  readonly content: ContentPack;
  readonly balance: BalanceConfig;
  readonly rng: Rng;
  readonly memory: DefenseMemory;
}

export interface DefenseCall {
  readonly call: DefCall;
  readonly disguised: boolean;
  /** The expected pass rate used. */
  readonly pPass: number;
}

/**
 * The defensive call (§11.3). Random draws: the alternate front (`pickAlternateFront`), the pass
 * estimate's noise, the blitz decision
 * (plan.blitzRate × BLITZ_SIT), the call among the front's calls with that blitz-ness weighted by
 * baseWeight × COVERAGE_FIT × plan leans × (singleHighBoost when pPass < singleHighBelow), then
 * the disguise (disguiseBase + disguiseK × defPlaycalling).
 */
export function callDefense(input: CallDefenseInput): DefenseCall {
  const { state, team, content, balance, rng } = input;
  const A = balance.ai;
  const plan = team.defensePlan ?? DEFAULT_DEFENSE_PLAN;
  const coach = team.coach ?? DEFAULT_COACH;
  const front = pickAlternateFront(
    chooseFront(input.visible.personnel, state, team),
    team,
    content,
    balance,
    rng,
  );
  const bucket = bucketOf(state);
  const pPass = estimatePassProb(input.memory, state, input.visible.personnel, team, balance, rng);
  const blitz = rng.next() < clamp(plan.blitzRate * A.blitzSit[bucket], 0, 1);
  // The GM's playbook (T3-07): calls turned off are left out, unless that leaves none.
  const ofFront = playbookFilter(
    team,
    'defense',
    content.defCalls.filter((c) => c.front === front).sort((a, b) => (a.id < b.id ? -1 : 1)),
  );
  const pool0 = ofFront.filter((c) => (c.blitz !== undefined) === blitz);
  const pool = pool0.length > 0 ? pool0 : ofFront;
  if (pool.length === 0) throw new Error(`no defensive call for front ${front}`);
  const weights = pool.map((c) => {
    const cov = content.coverages.find((x) => x.id === c.coverage)!;
    let w = playbookWeight(team, 'defense', c) * (A.coverageFit[c.coverage]?.[bucket] ?? 1);
    const single = cov.shell === 'SINGLE_HIGH' || cov.shell === 'ZERO';
    if (pPass < A.singleHighBelow && single) w *= A.singleHighBoost;
    if (plan.coverageLean === 'MAN' && cov.under === 'MAN') w *= A.leanBoost;
    if (plan.coverageLean === 'ZONE' && cov.under === 'ZONE') w *= A.leanBoost;
    if (plan.shellLean === 'SINGLE_HIGH' && single) w *= A.leanBoost;
    if (plan.shellLean === 'TWO_HIGH' && cov.shell === 'TWO_HIGH') w *= A.leanBoost;
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng.next() * total;
  let call = pool[pool.length - 1]!;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i]!;
    if (r < 0) {
      call = pool[i]!;
      break;
    }
  }
  const disguised = rng.next() < clamp(A.disguiseBase + A.disguiseK * coach.defPlaycalling, 0, 1);
  return { call, disguised, pPass };
}
