/**
 * A whole run play: blocking (§7.2–7.3) → three lanes and their quality (§7.4) → the runner's
 * choice and yards to first contact, penetration (§7.5) → the contact chain by levels with
 * rallies (§7.6) and fumbles (§7.7). The QB sneak is a push (§7.8).
 * @see docs/03_football_engine.md §7
 */
import type { ContentPack, DefCall, DefSlot, OffPlay, OffSlot, RunConcept } from '@etoile/content';
import {
  addAbilityLogits,
  collectHooks,
  collectModifiers,
  hasEvent,
  rerollMode,
  rollCheck,
  yardsBonus,
} from '../../abilities/apply.ts';
import {
  NO_ABILITIES,
  type HookContext,
  type HookId,
  type ModifierProvider,
} from '../../abilities/hooks.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import { clamp } from '../../rng/dmath.ts';
import type { Rng } from '../../rng/index.ts';
import { GOAL10, TENTHS, type GameState } from '../../state/game-state.ts';
import { fieldCompression } from '../../situation/field.ts';
import { chemistryBoosts } from '../../team/chemistry.ts';
import type { PlayOutcome } from '../../state/outcome.ts';
import { defenseSlots, lineup, offenseSlots, type Lineup } from '../../team/lineup.ts';
import type { PlayerId, PlayerSnapshot, Slot, TeamSnapshot } from '../../team/types.ts';
import type { ResolveContext } from '../pass/man.ts';
import { effOf, type RushSituation } from '../pass/rush.ts';
import { zoneDefenders } from '../pass/zone.ts';
import { runBlocking, type BoxDefender, type RunBlocking } from './blocking.ts';
import { fumbleCheck, type FumbleResult } from './fumble.ts';
import { disciplineOf, runFouls, type Foul } from '../penalty/penalty.ts';
import type { RuleSet } from '@etoile/content';

export type LaneId = 'MAIN' | 'BOUNCE' | 'CUTBACK';

export interface LaneScore {
  readonly lane: LaneId;
  /** Gap position (−4 … +4 scale). */
  readonly pos: number;
  readonly quality: number;
}

export interface RunInput {
  readonly offenseTeam: TeamSnapshot;
  readonly defenseTeam: TeamSnapshot;
  readonly play: OffPlay;
  readonly call: DefCall;
  readonly content: ContentPack;
  readonly state: GameState;
  readonly balance: ResolveContext['balance'];
  readonly rng: Rng;
  readonly situation: RushSituation;
  readonly abilities?: ModifierProvider;
  /** How much the defense expects a pass, 0–1 (draws; T1-18). */
  readonly passExpectation?: number;
  /** Live-ball fouls (§9, T1-15): checked only when given (matches; not matchups). */
  readonly penalties?: { readonly rules: RuleSet; readonly rate: number };
  readonly flog?: FactorLog;
}

export type RunResultType = 'RUN' | 'RUN_LOSS' | 'FUMBLE';

export interface RunResult {
  readonly outcome: PlayOutcome;
  /** FUMBLE only when the defense recovers. */
  readonly type: RunResultType;
  /** Net gain for the record, whole yards. */
  readonly yards: number;
  /** Live-ball fouls on the play (only with `RunInput.penalties`; §9). */
  readonly fouls?: readonly Foul[];
  readonly detail: {
    readonly blocking?: RunBlocking;
    readonly lanes?: readonly LaneScore[];
    readonly chosen?: LaneId;
    readonly ybc?: number;
    readonly penetration?: boolean;
    /** Every tackle attempt, in order. */
    readonly contacts?: readonly PlayerId[];
    readonly missed?: number;
    readonly breakaway?: boolean;
    readonly fumble?: FumbleResult;
    readonly sneak?: { readonly success: boolean };
    /** Every block battle by player: the rated blocker, the defender, won (T2-14, ability A/B). */
    readonly blockBattles?: readonly RunBlockBattle[];
  };
}

/** One run block battle by player (the first blocker of a double team is the rated one). */
export interface RunBlockBattle {
  readonly blocker: PlayerId;
  readonly defender: PlayerId;
  readonly won: boolean;
}

const LANE_BASE = { MAIN: 'main', BOUNCE: 'bounce', CUTBACK: 'cutback' } as const;

/**
 * The three lanes (§7.4): main at the point of attack, bounce one gap outside, cutback two gaps
 * back. Quality = laneBase + Σ nearby blocks (won +blockWin, lost −blockLoss, × (1 − d /
 * laneRadius)) − unblockedPen × fitQuality for each unblocked defender within fitRadius
 * + cutbackBonus on the cutback when a backside second-level defender over-pursues.
 */
export function laneScores(
  blocking: RunBlocking,
  concept: RunConcept,
  defense: Lineup,
  ctx: ResolveContext,
): LaneScore[] {
  const R = ctx.balance.run;
  const dir = Math.sign(blocking.poa) || 1;
  const lanes: [LaneId, number][] = [
    ['MAIN', blocking.poa],
    ['BOUNCE', blocking.poa + dir],
    ['CUTBACK', blocking.poa - 2 * dir],
  ];
  const eff = (d: BoxDefender) => effOf(ctx, defense[d.slot]!, d.slot, false);
  const fit = (d: BoxDefender) => {
    const e = eff(d);
    const q = clamp(((e('PRC') + e('PUR')) / 2 - R.fitCenter) / R.fitScale, 0, 1);
    // LB–LB chemistry (T2-09).
    return clamp(q + (ctx.situation.chem?.fit.get(defense[d.slot]!.id) ?? 0), 0, 1);
  };
  const overflow = blocking.box.some((d) => {
    if (d.level !== 2 || Math.sign(d.pos) === dir) return false;
    const e = eff(d);
    return e('PUR') - e('PRC') >= R.overflowGap;
  });
  return lanes.map(([lane, pos]) => {
    let q = concept.laneBase[LANE_BASE[lane]];
    for (const b of blocking.blocks) {
      const w = Math.max(0, 1 - Math.abs(b.pos - pos) / R.laneRadius);
      q += (b.won ? R.blockWin : -R.blockLoss) * w;
    }
    for (const u of blocking.unblocked)
      if (Math.abs(u.pos - pos) <= R.fitRadius) q -= R.unblockedPen * fit(u);
    if (lane === 'CUTBACK' && overflow) q += R.cutbackBonus;
    return { lane, pos, quality: q };
  });
}

interface Level {
  readonly primary: DefSlot;
  readonly rally: DefSlot | null;
}

/** The run play, then the live-ball fouls when asked for (§9). @see docs/03 §7 */
export function resolveRun(input: RunInput): RunResult {
  const scene: { offense?: Lineup; lineup?: Record<PlayerId, Slot> } = {};
  const r = resolveRunPlay(input, scene);
  const pen = input.penalties;
  const b = r.detail.blocking;
  if (!pen || !b || r.detail.sneak) return r;
  const fouls = runFouls(
    {
      balance: input.balance,
      rng: input.rng,
      situation: input.situation,
      mods: collectModifiers(
        input.abilities ?? NO_ABILITIES,
        { hook: 'PENALTY', state: input.state, ...(scene.lineup ? { lineup: scene.lineup } : {}) },
        input.rng,
      ),
      penaltyRate: pen.rate,
      ...(input.flog ? { flog: input.flog } : {}),
      coachDiscipline: disciplineOf(input.offenseTeam, input.defenseTeam),
    },
    { offense: scene.offense!, poa: b.poa, blocks: b.blocks },
    pen.rules,
  );
  return fouls.length ? { ...r, fouls } : r;
}

/** Random draws in the order of §7.2–7.7. */
function resolveRunPlay(
  input: RunInput,
  scene: { offense?: Lineup; lineup?: Record<PlayerId, Slot> },
): RunResult {
  const { play, call, content, state, balance, rng } = input;
  const R = balance.run;
  const T = balance.tackle;
  const formation = content.formations.find((f) => f.id === play.formation);
  const front = content.fronts.find((f) => f.id === call.front);
  const coverage = content.coverages.find((c) => c.id === call.coverage);
  const concept = content.runConcepts.find((c) => c.id === play.run?.concept);
  if (!formation || !front || !coverage || !concept || !play.run)
    throw new Error(`${play.id} / ${call.id}: not a run play against a known call`);
  const offense = lineup(input.offenseTeam, offenseSlots(formation, play.personnel));
  scene.offense = offense;
  const defense = lineup(input.defenseTeam, defenseSlots(front));
  const alignment = formation.variants[play.personnel]!;
  const provider = input.abilities ?? NO_ABILITIES;
  // What the abilities see at every hook of the play (T2-04): the lineup and energy.
  const lineupIds: Record<PlayerId, Slot> = Object.fromEntries(
    [...Object.entries(offense), ...Object.entries(defense)].map(([slot, p]) => [
      p!.id,
      slot as Slot,
    ]),
  );
  scene.lineup = lineupIds;
  const scene0: Omit<HookContext, 'hook'> = {
    state,
    lineup: lineupIds,
    ...(input.situation.energy ? { energy: input.situation.energy } : {}),
  };
  const collectFor = (extra: Partial<HookContext>, ...hooks: HookId[]) =>
    collectHooks(provider, (hook) => ({ hook, ...scene0, ...extra }), hooks, rng);
  const collect = (...hooks: HookId[]) => collectFor({}, ...hooks);
  // Chemistry of this snap (T2-09): linemen and linebackers.
  const chem = chemistryBoosts(
    { team: input.offenseTeam, lineup: offense },
    { team: input.defenseTeam, lineup: defense },
    balance,
  );
  const base = {
    balance,
    rng,
    situation:
      chem.block.size || chem.fit.size || chem.pattern.size
        ? { ...input.situation, chem }
        : input.situation,
    ...(input.flog ? { flog: input.flog } : {}),
  };
  const carrierSlot: OffSlot = play.run.carrier;
  const carrier = offense[carrierSlot]!;
  const c = effOf({ ...base, mods: [] }, carrier, carrierSlot, true);
  const toGoal = GOAL10 - state.ballOn10;
  const seconds = (yards: number) =>
    rng.int(balance.playTime.run.min, balance.playTime.run.max) +
    Math.round(balance.playTime.runK * Math.max(0, yards));

  const blocking = runBlocking({
    ...base,
    mods: collect('RUN_BLOCK'),
    offense,
    defense,
    alignment,
    play,
    call,
    front,
    coverage,
    concept,
    ...(input.passExpectation !== undefined ? { passExpectation: input.passExpectation } : {}),
  });

  if (concept.scheme === 'PUSH') return sneak();

  // Lanes and the runner's choice (§7.4–7.5).
  const laneCtx = { ...base, mods: collectFor({ involved: [carrier.id] }, 'RUN_LANE') };
  // The carrier as the abilities of each step see him (T2-05): RUN_LANE, then CONTACT.
  const lc = effOf(laneCtx, carrier, carrierSlot, true);
  // A compressed field near the goal line crowds every lane (§6.12).
  const crowd = balance.goalLine.lanePen * fieldCompression(state.ballOn10, balance);
  const lanes = laneScores(blocking, concept, defense, laneCtx).map((l) => ({
    ...l,
    quality: l.quality - crowd,
  }));
  const sigmaV = (100 - lc('BCV')) / R.visionDiv;
  let chosen = lanes[0]!;
  let best = -Infinity;
  for (const l of lanes) {
    const seen = l.quality + rng.normal(0, sigmaV);
    if (seen > best) [best, chosen] = [seen, l];
  }
  let ybc =
    R.ybcBase + R.ybcK * chosen.quality + R.accK * (lc('ACC') - 70) + rng.normal(0, R.ybcSd);

  // Penetration: a lost block on a lineman near the lane, by the defender's ACC.
  const lost = new Set(blocking.blocks.filter((b) => !b.won).map((b) => b.defender));
  const near = (d: BoxDefender, r: number) => Math.abs(d.pos - chosen.pos) <= r;
  const byLane = (a: BoxDefender, b: BoxDefender) =>
    Math.abs(a.pos - chosen.pos) - Math.abs(b.pos - chosen.pos);
  const contactMods = collect('CONTACT', 'FUMBLE');
  const ctx = { ...base, mods: contactMods };
  const cc = effOf(ctx, carrier, carrierSlot, true);
  const penCandidate = blocking.box
    .filter((d) => d.level === 1 && lost.has(d.slot) && near(d, R.fitRadius))
    .sort(byLane)[0];
  let penetration = false;
  if (penCandidate) {
    const d = effOf(ctx, defense[penCandidate.slot]!, penCandidate.slot, false);
    let p = Prob.logit('penetration', R.penBase).add(
      'penetration.quickness',
      R.penK * (d('ACC') - 70),
    );
    p = addAbilityLogits(p, contactMods, 'penetration', balance, [defense[penCandidate.slot]!.id]);
    if (input.flog) p.record(input.flog);
    penetration = rng.next() < p.value;
  }
  ybc = penetration ? clamp(ybc, R.penMinYbc, 0) : Math.max(ybc, R.minYbc);

  // Levels (§7.6): 1) the penetrator or free defenders at the lane; 2) free second-level
  // defenders (and Cover 4 safeties); 3) a deep safety, else a cornerback.
  const free = blocking.box.filter((d) => lost.has(d.slot) || blocking.unblocked.includes(d));
  const used = new Set<DefSlot>();
  const pick = (cands: BoxDefender[]): Level | null => {
    const list = cands.filter((d) => !used.has(d.slot)).sort(byLane);
    const first = list[0];
    if (!first) return null;
    used.add(first.slot);
    const second = list.slice(1).find((d) => near(d, R.rallyRadius));
    return { primary: first.slot, rally: second ? second.slot : null };
  };
  const levels: Level[] = [];
  const l1 = penetration
    ? pick([penCandidate!, ...free.filter((d) => near(d, R.fitRadius))])
    : pick(free.filter((d) => near(d, R.fitRadius)));
  if (l1) levels.push(l1);
  const inBox = new Set(blocking.box.map((d) => d.slot));
  const rushing = (s: DefSlot) => call.assignments[s]?.role === 'RUSH';
  const outside = (Object.keys(defense) as DefSlot[]).filter((s) => !inBox.has(s) && !rushing(s));
  const lateFitters: BoxDefender[] =
    coverage.id === 'C4'
      ? outside
          .filter((s) => defense[s]!.position === 'S')
          .map((s) => ({ slot: s, pos: chosen.pos, level: 2 as const }))
      : [];
  const l2 = pick([...free.filter((d) => d.level === 2), ...lateFitters]);
  if (l2) levels.push(l2);
  const deep = zoneDefenders(call, content.roles, defense)
    .filter((z) => z.kind === 'DEEP_ZONE' && !used.has(z.slot))
    .map((z) => z.slot);
  const third =
    deep.find((s) => defense[s]!.position === 'S') ??
    outside.find((s) => !used.has(s) && defense[s]!.position === 'S') ??
    outside.find((s) => !used.has(s) && defense[s]!.position === 'CB');
  if (third) levels.push({ primary: third, rally: null });

  // The contact chain with rallies and fumbles. Open levels before the first contact add yards.
  let yards = ybc;
  if (!l1) yards += R.level2Gain;
  if (!l1 && !l2) yards += R.level3Gain;
  const contacts: PlayerId[] = [];
  let missed = 0;
  let breakaway = true;
  let fumble: FumbleResult | null = null;
  // The last level's tackler: her LAST_TACKLER effects (T2-22) join the tackle there.
  const last = levels.at(-1);
  const lastId = last ? defense[last.primary]!.id : undefined;
  const lastMods = lastId
    ? [
        ...contactMods.filter((m) => m.playerId !== lastId),
        ...collectFor({ involved: [lastId], facts: { lastTackler: lastId } }, 'CONTACT'),
      ]
    : contactMods;
  for (const lv of levels) {
    const tk = defense[lv.primary]!;
    const d = effOf(ctx, tk, lv.primary, false);
    let gang = false;
    if (lv.rally) {
      const r = effOf(ctx, defense[lv.rally]!, lv.rally, false);
      let p = Prob.logit('rally', R.rallyBase).add('rally.pursuit', R.rallyK * (r('PUR') - 70));
      p = addAbilityLogits(p, contactMods, 'rally', balance);
      if (input.flog) p.record(input.flog);
      gang = rng.next() < p.value;
    }
    const truck = cc('BTK') >= cc('ELU');
    const offR = truck ? 0.6 * cc('BTK') + 0.4 * cc('STR') : 0.6 * cc('ELU') + 0.4 * cc('AGI');
    const defR = 0.7 * d('TAK') + 0.3 * (truck ? d('STR') : d('AGI'));
    let p = Prob.logit('tackle', T.base).add('tackle.matchup', T.k * (defR - offR));
    if (gang) p = p.add('tackle.rally', T.rally);
    const pair = [carrier.id, tk.id];
    const tkMods = lv === last ? lastMods : contactMods;
    p = addAbilityLogits(p, tkMods, 'tackle', balance, pair);
    if (input.flog) p.record(input.flog);
    contacts.push(tk.id);
    const tackled = rollCheck(rng, p.value, rerollMode(tkMods, 'tackle', pair));
    fumble = fumbleCheck({
      ...ctx,
      carrier,
      carrierSlot,
      tackler: tk,
      tacklerSlot: lv.primary,
      gang,
    });
    if (fumble) {
      breakaway = false;
      break;
    }
    if (tackled) {
      yards += Math.max(0, rng.normal(T.fallBase + T.fallK * (cc('STR') - d('STR')), T.fallSd));
      breakaway = false;
      break;
    }
    yards += rng.normal(T.missGain, T.missSd);
    missed++;
    // TRIGGER_EVENT BREAKAWAY (T2-04): beating a tackle, the carrier is gone.
    if (hasEvent(contactMods, carrier.id, 'BREAKAWAY')) break;
  }
  // ADD_YARDS BREAKAWAY (RB_HOME_RUN, T2-22): the carrier's own breakaway mean.
  if (breakaway)
    yards += rng.exponential(
      T.breakawayMean +
        T.breakawaySpdK * (cc('SPD') - 70) +
        yardsBonus(contactMods, 'BREAKAWAY', carrier.id),
    );

  const yards10 = Math.min(Math.round(yards * TENTHS), toGoal);
  const whole = Math.round(yards10 / TENTHS);
  const blockBattles: RunBlockBattle[] = blocking.blocks.map((b) => ({
    blocker: offense[b.blockers[0]!]!.id,
    defender: defense[b.defender]!.id,
    won: b.won,
  }));
  const detail = {
    blocking,
    blockBattles,
    lanes,
    chosen: chosen.lane,
    ybc,
    penetration,
    contacts,
    missed,
    breakaway,
    ...(fumble ? { fumble } : {}),
  };
  const secs = seconds(whole);
  if (fumble?.defenseRecovers) {
    const at10 = state.ballOn10 + yards10;
    const outcome: PlayOutcome = {
      type: 'TURNOVER',
      kind: 'FUMBLE',
      at10,
      return10: fumble.touchdown ? at10 : Math.round(fumble.returnYards * TENTHS),
      seconds: secs,
    };
    return { outcome, type: 'FUMBLE', yards: whole, detail };
  }
  const touchdown = yards10 >= toGoal;
  const oobChance = Math.abs(chosen.pos) >= R.outsideLane ? R.oobOutside : R.oobInside;
  const outOfBounds = !touchdown && !fumble && rng.chance(oobChance);
  return {
    outcome: { type: 'SCRIMMAGE', yards10, seconds: secs, outOfBounds },
    type: whole < 0 ? 'RUN_LOSS' : 'RUN',
    yards: whole,
    detail,
  };

  /** QB sneak (§7.8): OL RBP + QB STR against DL STR + BSH. */
  function sneak(): RunResult {
    const S = balance.sneak;
    const sctx = { ...base, mods: collect('RUN_BLOCK') };
    const avg = (xs: number[]) => xs.reduce((t, x) => t + x, 0) / xs.length;
    const ol = (['LT', 'LG', 'C', 'RG', 'RT'] as const).filter((s) => offense[s]);
    const push = avg(ol.map((s) => effOf(sctx, offense[s]!, s, true)('RBP'))) + c('STR');
    const dl = blocking.box.filter((d) => d.level === 1);
    const e = (d: BoxDefender) => effOf(sctx, defense[d.slot]!, d.slot as Slot, false);
    const hold = avg(dl.map((d) => e(d)('STR'))) + avg(dl.map((d) => e(d)('BSH')));
    let p = Prob.logit('sneak', S.base).add('sneak.push', S.k * (push - hold));
    p = addAbilityLogits(p, sctx.mods, 'sneak', balance);
    if (input.flog) p.record(input.flog);
    const success = rng.next() < p.value;
    const gain = success ? 1 + rng.exponential(S.extraMean) : 0;
    const y10 = Math.min(Math.round(gain * TENTHS), toGoal);
    const w = Math.round(y10 / TENTHS);
    return {
      outcome: { type: 'SCRIMMAGE', yards10: y10, seconds: seconds(w) },
      type: 'RUN',
      yards: w,
      detail: { blocking, sneak: { success } },
    };
  }
}

/** Run analysis for statistics and calibration (docs/03 §13.1, T1-13). */
export interface RunAnalysis {
  /** Blockers − box. */
  readonly numbers: number;
  readonly unblocked: number;
  readonly lane?: LaneId;
  /** Yards to first contact. */
  readonly ybc?: number;
  readonly penetration?: boolean;
  readonly brokenTackles?: number;
  readonly breakaway?: boolean;
  /** A fumble, and who recovered it. */
  readonly fumble?: 'LOST' | 'KEPT';
  /** QB sneak: made the push. */
  readonly sneak?: boolean;
}

/** The analysis of one run play. */
export function runAnalysis(r: RunResult): RunAnalysis {
  const d = r.detail;
  const b = d.blocking;
  return {
    numbers: b?.numbers ?? 0,
    unblocked: b?.unblocked.length ?? 0,
    ...(d.chosen ? { lane: d.chosen } : {}),
    ...(d.ybc !== undefined ? { ybc: d.ybc } : {}),
    ...(d.penetration !== undefined ? { penetration: d.penetration } : {}),
    ...(d.missed !== undefined ? { brokenTackles: d.missed } : {}),
    ...(d.breakaway !== undefined ? { breakaway: d.breakaway } : {}),
    ...(d.fumble
      ? { fumble: d.fumble.defenseRecovers ? ('LOST' as const) : ('KEPT' as const) }
      : {}),
    ...(d.sneak ? { sneak: d.sneak.success } : {}),
  };
}
