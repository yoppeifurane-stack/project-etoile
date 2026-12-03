/**
 * Offensive play calling by the coach: candidates from the playbook, weights from the situation
 * (down and distance, field, time), the game plan, an estimated matchup against the opponent's
 * tendencies, what has worked this match (EPA by family), and a repeat penalty; then a weighted
 * draw sharpened by the coordinator's play-calling (temperature).
 * @see docs/03_football_engine.md §11.2, §11.4
 */
import type { BalanceConfig, ContentPack, DefCall, OffPlay, PlayFamily } from '@etoile/content';
import { exp, log } from '../rng/dmath.ts';
import type { Rng } from '../rng/index.ts';
import { classifySituation, type Situation } from '../situation/classify.ts';
import type { DownDistance } from '../situation/down-distance.ts';
import { playbookFilter, playbookWeight } from '../team/playbook.ts';
import { TENTHS, type GameState } from '../state/game-state.ts';
import {
  DEFAULT_COACH,
  DEFAULT_OFFENSE_PLAN,
  type PlayerSnapshot,
  type TeamSnapshot,
} from '../team/types.ts';
import { maxAir } from '../resolve/pass/throw.ts';

/** What an offense remembers during a match (§11.4). Mutated by the match as plays happen. */
export interface OffenseMemory {
  /** EPA per family of the plays this offense ran. */
  readonly families: Partial<Record<PlayFamily, { n: number; sum: number }>>;
  /** Families of the last calls, newest last (up to 3). */
  readonly recent: PlayFamily[];
  /** The opponent's defensive calls seen: coverage id → count, blitzes, all calls. */
  readonly oppCoverage: Record<string, number>;
  oppBlitz: number;
  oppCalls: number;
}

export function emptyOffenseMemory(): OffenseMemory {
  return { families: {}, recent: [], oppCoverage: {}, oppBlitz: 0, oppCalls: 0 };
}

/** Remembers a call (for the repeat penalty). */
export function rememberCall(m: OffenseMemory, family: PlayFamily): void {
  m.recent.push(family);
  if (m.recent.length > 3) m.recent.shift();
}

/** Remembers how a family did (EPA of one play). */
export function rememberResult(m: OffenseMemory, family: PlayFamily, epa: number): void {
  const f = (m.families[family] ??= { n: 0, sum: 0 });
  f.n++;
  f.sum += epa;
}

/** Remembers the opponent's defensive call. */
export function rememberDefense(m: OffenseMemory, call: DefCall): void {
  m.oppCoverage[call.coverage] = (m.oppCoverage[call.coverage] ?? 0) + 1;
  if (call.blitz !== undefined) m.oppBlitz++;
  m.oppCalls++;
}

/** The `vs…` / `badVs…` tag name of a coverage id (C3 → Cover3). */
export const coverageTag = (id: string) => (id.startsWith('C') ? `Cover${id.slice(1)}` : id);

/** What the coach looks up about a play, from content only (T2-17: computed once per pack). */
interface PlayFacts {
  /** Depth of the deepest route (catch depth where given). */
  readonly deepest: number;
  /** The slots of its formation and personnel (null: unknown formation). */
  readonly slots: readonly string[] | null;
  /** A run with the PUSH scheme (QB sneak). */
  readonly push: boolean;
  /** Some route runs to the sideline. */
  readonly sideline: boolean;
  /** By coverage (content order): tagged `vs<Coverage>`, tagged `badVs<Coverage>`. */
  readonly vs: readonly boolean[];
  readonly badVs: readonly boolean[];
  readonly vsBlitz: boolean;
}
const FACTS = new WeakMap<ContentPack, Map<string, PlayFacts>>();
function playFacts(content: ContentPack, p: OffPlay): PlayFacts {
  let byPlay = FACTS.get(content);
  if (!byPlay) FACTS.set(content, (byPlay = new Map()));
  let f = byPlay.get(p.id);
  if (!f) {
    const routes = Object.values(p.routes ?? {}).map((a) =>
      content.routes.find((x) => x.id === a.route),
    );
    const formation = content.formations.find((x) => x.id === p.formation);
    const concept = p.run && content.runConcepts.find((c) => c.id === p.run!.concept);
    f = {
      deepest: Math.max(0, ...routes.map((r) => (r ? (r.catchDepth?.min ?? r.depth) : 0))),
      slots: formation ? Object.keys(formation.variants[p.personnel] ?? {}) : null,
      push: concept?.scheme === 'PUSH',
      sideline: routes.some((r) => r?.sideline),
      vs: content.coverages.map((c) => p.aiTags.includes(`vs${coverageTag(c.id)}`)),
      badVs: content.coverages.map((c) => p.aiTags.includes(`badVs${coverageTag(c.id)}`)),
      vsBlitz: p.aiTags.includes('vsBlitz'),
    };
    byPlay.set(p.id, f);
  }
  return f;
}

/** exp(fitPower × log x), cached by fitPower and x (dmath is deterministic; T2-17). */
const SHARPEN = new Map<number, Map<number, number>>();
function sharpenFit(power: number, x: number): number {
  if (x <= 0) return 0;
  let m = SHARPEN.get(power);
  if (!m) SHARPEN.set(power, (m = new Map()));
  let v = m.get(x);
  if (v === undefined) m.set(x, (v = exp(power * log(x))));
  return v;
}

/** 4th down uses the 3rd-down column of the same distance (§11.2, T1-17). */
function fitBucket(dd: DownDistance, distance: number): Exclude<DownDistance, '4_X'> {
  if (dd !== '4_X') return dd;
  return distance <= 2
    ? '3_SHORT'
    : distance <= 6
      ? '3_MED'
      : distance <= 12
        ? '3_LONG'
        : '3_XLONG';
}

export interface CallOffenseInput {
  readonly state: GameState;
  readonly team: TeamSnapshot;
  readonly content: ContentPack;
  readonly balance: BalanceConfig;
  readonly rng: Rng;
  readonly memory: OffenseMemory;
  /** Only this family (a Hail Mary is a DEEP_SHOT, T1-19). */
  readonly onlyFamily?: PlayFamily;
}

/**
 * Plays the offense may call now (§11.2 `legal`, `personnelAvailable`, `withinRange`): runs and
 * passes of the playbook (all content plays until the GM's playbook, T2), Goal Line only inside
 * the 5 or with a yard to go, the QB sneak only with a yard to go, every slot staffed, and no
 * route deeper than the quarterback's range.
 */
export function offenseCandidates(input: CallOffenseInput, qb: PlayerSnapshot): OffPlay[] {
  const { state, team, content, balance } = input;
  const toGo = Math.ceil(state.distance10 / TENTHS);
  const ballOn = Math.round(state.ballOn10 / TENTHS);
  const range = maxAir(qb, {
    balance,
    rng: input.rng,
    situation: { offenseHome: false, clutch: false, neutral: true },
    mods: [],
  });
  const legal = content.offPlays
    .filter((p) => {
      if (p.kind !== 'RUN' && p.kind !== 'PASS') return false;
      if (input.onlyFamily && p.family !== input.onlyFamily) return false;
      if (p.formation === 'GOAL_LINE' && ballOn < 95 && toGo > 1) return false;
      const facts = playFacts(content, p);
      if (facts.push && toGo > 1) return false;
      if (
        !facts.slots ||
        facts.slots.some((s) => !team.depth[s as keyof typeof team.depth]?.length)
      )
        return false;
      return p.kind === 'RUN' || facts.deepest <= range;
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // The GM's playbook (T3-07): plays turned off are left out, unless that leaves none.
  return playbookFilter(team, 'offense', legal);
}

/** One candidate's weight before the temperature, with its parts (for tests and "why"). */
export interface PlayWeight {
  readonly play: OffPlay;
  readonly weight: number;
  readonly parts: Readonly<Record<string, number>>;
}

/**
 * The weight of each candidate (§11.2): baseWeight × SITUATION_FIT × FIELD_FIT × TIME_FIT ×
 * plan bias (run/pass slider normalised by the candidates' base weights, deep shots, featured
 * players) × exp(k_match × estMatchup) × exp(adaptK × adaptability/100 × shrunkEPA) ×
 * repeatPenalty^(same family in the last 3 calls). One noise draw per candidate (matchup).
 */
export function playWeights(
  input: CallOffenseInput,
  candidates: readonly OffPlay[],
  sit: Situation = classifySituation(input.state),
): PlayWeight[] {
  const { balance, memory, team, rng } = input;
  const A = balance.ai;
  const coach = team.coach ?? DEFAULT_COACH;
  const plan = team.plan ?? DEFAULT_OFFENSE_PLAN;
  const bucket = fitBucket(sit.downDist, Math.ceil(input.state.distance10 / TENTHS));
  // Opponent tendency, shrunk towards even with tendencyPrior pseudo-calls per coverage.
  const covIds = input.content.coverages.map((c) => c.id);
  const covTotal = memory.oppCalls + A.tendencyPrior * covIds.length;
  const covShare = (id: string) => ((memory.oppCoverage[id] ?? 0) + A.tendencyPrior) / covTotal;
  const blitzShare = (memory.oppBlitz + A.tendencyPrior) / (memory.oppCalls + 2 * A.tendencyPrior);
  const noiseSd = A.matchNoise * (1 - coach.offPlaycalling / 100);
  // The run/pass slider sets the base split whatever the playbook's size (T1-17): each side's
  // base weights are scaled so runs : passes = (100 − passRatio) : passRatio before the fits.
  const side = (kind: string) =>
    candidates
      .filter((p) => p.kind === kind)
      .reduce((t, p) => t + playbookWeight(team, 'offense', p), 0);
  const runBase = side('RUN');
  const passBase = side('PASS');
  const total = runBase + passBase;
  return candidates.map((p) => {
    const fam = p.family;
    // Fits are sharpened by fitPower (T1-17 calibration: the §11.2 tables alone are too flat).
    const sharpen = (x: number) => sharpenFit(A.fitPower, x);
    const situation = sharpen(A.situationFit[fam][bucket]);
    const field = sharpen(A.fieldFit[fam][sit.field]);
    const time = sharpen(A.timeFit[fam][sit.time]);
    let plan_ =
      p.kind === 'RUN'
        ? runBase > 0
          ? ((100 - plan.passRatio) / 100) * (total / runBase)
          : 1
        : (passBase > 0 ? (plan.passRatio / 100) * (total / passBase) : 1) * A.passBias;
    if (fam === 'DEEP_SHOT') plan_ *= A.deepBias[plan.deepShots];
    const first = p.progression?.[0];
    const firstId = first ? team.depth[first]?.[0] : undefined;
    if (firstId && plan.featured.includes(firstId)) plan_ *= A.featuredBonus;
    let tags = 0;
    const facts = playFacts(input.content, p);
    for (let k = 0; k < covIds.length; k++) {
      if (facts.vs[k]) tags += covShare(covIds[k]!);
      if (facts.badVs[k]) tags -= covShare(covIds[k]!);
    }
    if (facts.vsBlitz) tags += blitzShare;
    const est = A.matchScale * tags + (noiseSd > 0 ? rng.normal(0, noiseSd) : 0);
    const f = memory.families[fam];
    const shrunk = f ? f.sum / (f.n + A.epaPrior) : 0;
    const adapt = exp(A.adaptK * (coach.adaptability / 100) * shrunk);
    let repeat = 1;
    for (const x of memory.recent) if (x === fam) repeat *= A.repeatPenalty;
    const matchup = exp(A.k_match * est);
    // Clock offense (§11.5, T1-19): sideline routes ×sidelineTwoMin in the two-minute offense,
    // ×sidelineFourMin in the four-minute offense.
    const sideline = playFacts(input.content, p).sideline;
    const clock =
      sideline && sit.time === 'TWO_MIN'
        ? A.sidelineTwoMin
        : sideline && sit.time === 'FOUR_MIN'
          ? A.sidelineFourMin
          : 1;
    const weight =
      playbookWeight(team, 'offense', p) *
      situation *
      field *
      time *
      plan_ *
      matchup *
      adapt *
      repeat *
      clock;
    return {
      play: p,
      weight,
      parts: {
        base: playbookWeight(team, 'offense', p),
        situation,
        field,
        time,
        plan: plan_,
        matchup,
        adapt,
        repeat,
        clock,
      },
    };
  });
}

/**
 * The offensive call (§11.2): weights^(1 / temperature), temperature = tempBase − tempK ×
 * offPlaycalling, then one weighted draw. Remembers the call for the repeat penalty.
 */
export function callOffense(input: CallOffenseInput): OffPlay {
  const { team, balance, rng } = input;
  const qbId = team.depth.QB?.[0];
  const qb = team.players.find((p) => p.id === qbId);
  if (!qb) throw new Error(`${team.id}: no quarterback`);
  const candidates = offenseCandidates(input, qb);
  if (candidates.length === 0) throw new Error(`${team.id}: no legal play`);
  const weights = playWeights(input, candidates);
  const coach = team.coach ?? DEFAULT_COACH;
  const t = Math.max(0.1, balance.ai.tempBase - balance.ai.tempK * coach.offPlaycalling);
  const sharp = weights.map((w) => (w.weight > 0 ? exp(log(w.weight) / t) : 0));
  const total = sharp.reduce((a, b) => a + b, 0);
  let r = rng.next() * total;
  let chosen = candidates[candidates.length - 1]!;
  for (let i = 0; i < candidates.length; i++) {
    r -= sharp[i]!;
    if (r < 0) {
      chosen = candidates[i]!;
      break;
    }
  }
  rememberCall(input.memory, chosen.family);
  return chosen;
}
