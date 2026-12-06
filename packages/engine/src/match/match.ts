/**
 * The match entry points: createMatch (step by step) and simulateMatch (all at once).
 * One step = one snap or kick: tempo and call → time before the snap → resolution → afterPlay
 * → record and text. Calls come from the coach AI (coach/), plays from the resolvers (resolve/).
 * @see docs/03_football_engine.md §1.1–1.3, §5.1
 */
import {
  NO_ABILITIES,
  addAbilityLogits,
  createAbilityProvider,
  collectModifiers,
  triggersOf,
  type AbilityTrigger,
  type ActiveModifier,
  type HookId,
  type ModifierProvider,
} from '../abilities/index.ts';
import { createRng, formatSeed, hash64 } from '../rng/index.ts';
import {
  TENTHS,
  advanceState,
  afterPlay,
  beforeSnap,
  callTimeout,
  coinToss,
  initialState,
  type GameState,
  type MatchRules,
  type TeamSide,
} from '../state/index.ts';
import { checkCommentary, fallbackName, playText, type CommentaryNames } from './commentary.ts';
import { isClutch } from '../effective/eff.ts';
import { passAnalysis, resolvePass, type PassResultType } from '../resolve/pass/pass.ts';
import { runSetupRate, type RunForSetup } from '../resolve/pass/play-action.ts';
import { resolveRun, runAnalysis } from '../resolve/run/run.ts';
import {
  resolveFieldGoal,
  resolveFreeKick,
  resolveKickoff,
  resolveOnside,
  resolvePatKick,
  resolvePunt,
  type KickInput,
} from '../resolve/kick/kick.ts';
import { GOAL10 } from '../state/index.ts';
import { enforce, preSnapFoul, type Foul } from '../resolve/penalty/penalty.ts';
import { readDefense } from '../resolve/presnap/presnap.ts';
import {
  callOffense,
  emptyOffenseMemory,
  rememberDefense,
  rememberResult,
} from '../coach/offense.ts';
import { callDefense, emptyDefenseMemory, rememberOffense } from '../coach/defense.ts';
import { stateValue } from '../situation/ep.ts';
import {
  DEFAULT_COACH,
  DEFAULT_OFFENSE_PLAN,
  type PlayerId,
  type TeamSnapshot,
} from '../team/types.ts';
import {
  availableTeam,
  injuryChance,
  injuryWeeks,
  playCost,
  recoveryPerPlay,
  type HeavyCost,
} from '../team/fatigue.ts';
import { defenseSlots, lineup, offenseSlots } from '../team/lineup.ts';
import { applyDefensePlan } from '../coach/plan-adjust.ts';
import { keyAbility } from './notable.ts';
import type { DefCall, OffPlay, OffSlot } from '@etoile/content';
import { resolvePlay, type Resolved } from './resolved.ts';
import { ENGINE_VERSION } from '../version.ts';
import { FactorLog, Prob } from '../prob/prob.ts';
import { logit } from '../rng/dmath.ts';
import { boxScore } from '../analysis/box-score.ts';
import {
  callKind,
  chooseTempo,
  kickoffStrategy,
  timeoutCall,
  type CallKind,
} from '../coach/management.ts';
import type {
  InjuryRecord,
  MatchResult,
  MatchSetup,
  MatchSim,
  PlanAdjustment,
  PlayKind,
  PenaltyRecord,
  PickupRecord,
  PlayRecord,
  ResultType,
  ScoreType,
  TeamBox,
} from './types.ts';

const SIDES: readonly TeamSide[] = ['HOME', 'AWAY'];
/** The plan's aggression as the quarterback's −1 … +1 (docs/03 §6.6). */
const AGGRESSION = { CAUTIOUS: -1, STANDARD: 0, AGGRESSIVE: 1 } as const;

const PASS_RESULT: Readonly<Record<Exclude<PassResultType, 'SCRAMBLE'>, ResultType>> = {
  COMPLETE: 'COMPLETE',
  INCOMPLETE: 'INCOMPLETE',
  INTERCEPTION: 'INTERCEPTION',
  SACK: 'SACK',
  FUMBLE: 'FUMBLE',
};
const SNAP_KINDS: readonly PlayKind[] = ['RUN', 'PASS', 'KNEEL', 'SPIKE'];

function scoreType(before: GameState, side: TeamSide, points: number, kind: PlayKind): ScoreType {
  if (before.phase === 'PAT') {
    if (side !== before.possession) return 'DEFENSIVE_TWO_POINT';
    return kind === 'TWO_POINT' ? 'TWO_POINT' : 'PAT';
  }
  return points === 3 ? 'FIELD_GOAL' : points === 2 ? 'SAFETY' : 'TOUCHDOWN';
}

/** The facts of a play, from the state at the snap and the outcome. */
function record(
  before: GameState,
  after: GameState,
  kind: PlayKind,
  res: Resolved,
  m: MatchRules,
  abilities: readonly AbilityTrigger[],
  flog: FactorLog,
  rarityOf: (abilityId: string) => string | undefined,
): Omit<PlayRecord, 'text'> {
  const moved = advanceState(before, res.outcome, m.rules); // position/possession without the clock
  const scorer = SIDES.find((s) => after.score[s] > before.score[s]);
  const points = scorer ? after.score[scorer] - before.score[scorer] : 0;
  const snap = before.phase === 'SCRIMMAGE';
  const firstDown =
    snap &&
    kind !== 'PUNT' &&
    moved.phase === 'SCRIMMAGE' &&
    moved.possession === before.possession &&
    moved.down === 1;
  const turnover =
    res.outcome.type === 'TURNOVER'
      ? res.outcome.kind
      : snap &&
          before.down === 4 &&
          SNAP_KINDS.includes(kind) &&
          moved.possession !== before.possession &&
          !scorer
        ? ('DOWNS' as const)
        : undefined;
  const big = (kind === 'RUN' || kind === 'PASS') && Math.abs(res.yards) >= 20;
  const players = { ...res.players, tacklers: res.players?.tacklers ?? [] };
  return {
    no: before.playNo + 1,
    period: before.period,
    clock: before.clock,
    offense: before.possession,
    down: before.down,
    distance: Math.ceil(before.distance10 / TENTHS),
    ballOn: Math.round(before.ballOn10 / TENTHS),
    drive: before.driveNo,
    kind,
    ...(res.calls ? { offCall: res.calls.offCall, defCall: res.calls.defCall } : {}),
    players,
    keyFactors: flog.top(5).map((f) => ({ key: f.key, logit: f.logit })),
    probabilities: Object.fromEntries(flog.entries.map((e) => [e.check, e.value])),
    result: {
      type: res.type,
      yards: res.yards,
      firstDown,
      ...(scorer
        ? { score: scoreType(before, scorer, points, kind), scoringTeam: scorer, points }
        : {}),
      ...(turnover ? { turnover } : {}),
      ...(res.qbHit ? { qbHit: true } : {}),
      ...(res.pass ? { pass: res.pass } : {}),
      ...(res.run ? { run: res.run } : {}),
      ...(res.kick ? { kick: res.kick } : {}),
      ...(res.penalties ? { penalties: res.penalties } : {}),
      ...(res.presnap ? { presnap: res.presnap } : {}),
    },
    score: after.score,
    abilities,
    isKeyPlay:
      points > 0 ||
      turnover !== undefined ||
      big ||
      keyAbility(abilities, players, rarityOf) ||
      (snap && before.down === 4 && SNAP_KINDS.includes(kind)),
  };
}

const emptyBox = (): TeamBox => ({
  plays: 0,
  firstDowns: 0,
  passAttempts: 0,
  completions: 0,
  passYards: 0,
  sacked: 0,
  interceptionsThrown: 0,
  rushes: 0,
  rushYards: 0,
  fumblesLost: 0,
  punts: 0,
  fieldGoalAttempts: 0,
  fieldGoalsMade: 0,
  penalties: 0,
  qbHitsTaken: 0,
});

/**
 * The offense's runs so far this match (penalties excluded), for the play-action run setup.
 * @see docs/03 §6.10.1
 */
export function runsOf(plays: readonly PlayRecord[], offense: TeamSide): RunForSetup[] {
  return plays
    .filter(
      (p) => p.offense === offense && p.kind === 'RUN' && !p.result.type.startsWith('PENALTY'),
    )
    .map((p) => ({
      down: p.down,
      distance: p.distance,
      yards: p.result.yards,
      firstDown: p.result.firstDown,
    }));
}

/** A foul as the play record keeps it. */
function penaltyRecord(f: Foul, accepted: boolean): PenaltyRecord {
  return { kind: f.kind, by: f.by, playerId: f.playerId, accepted };
}

function teamBox(plays: readonly PlayRecord[]): Record<TeamSide, TeamBox> {
  const box = { HOME: emptyBox(), AWAY: emptyBox() };
  for (const p of plays) {
    const b = box[p.offense];
    const t = p.result.type;
    if (SNAP_KINDS.includes(p.kind) && !t.startsWith('PENALTY')) b.plays++;
    if (p.result.firstDown) b.firstDowns++;
    if (t === 'COMPLETE' || t === 'INCOMPLETE' || t === 'INTERCEPTION') b.passAttempts++;
    if (t === 'COMPLETE') {
      b.completions++;
      b.passYards += p.result.yards;
    }
    if (t === 'SACK') b.sacked++;
    if (t === 'INTERCEPTION') b.interceptionsThrown++;
    if (t === 'RUN' || t === 'RUN_LOSS' || t === 'FUMBLE' || t === 'KNEEL') {
      b.rushes++;
      b.rushYards += p.result.yards;
    }
    if (t === 'FUMBLE') b.fumblesLost++;
    if (p.kind === 'PUNT') b.punts++;
    if (p.kind === 'FIELD_GOAL') b.fieldGoalAttempts++;
    if (t === 'FG_GOOD') b.fieldGoalsMade++;
    if (p.result.qbHit) b.qbHitsTaken++;
    if (t === 'PENALTY_OFFENSE') b.penalties++;
    if (t === 'PENALTY_DEFENSE') box[p.offense === 'HOME' ? 'AWAY' : 'HOME'].penalties++;
  }
  return box;
}

/** The blockers the first rusher beat (none for a free rusher). */
function beatenBlockers(rush: {
  readonly pressurer: PlayerId;
  readonly rushers: readonly {
    readonly playerId: PlayerId;
    readonly blockers: readonly PlayerId[];
  }[];
}): { beaten?: readonly PlayerId[] } {
  const b = rush.rushers.find((x) => x.playerId === rush.pressurer)?.blockers ?? [];
  return b.length > 0 ? { beaten: [...b].sort() } : {};
}

/** Blitz pickups of a dropback, by rusher id (T2-10d, ability A/B). */
function pickupsOf(rush: {
  readonly rushers: readonly {
    readonly playerId: PlayerId;
    readonly pickup?: { readonly back: PlayerId; readonly held: boolean };
  }[];
}): { pickups?: readonly PickupRecord[] } {
  const out: PickupRecord[] = [];
  for (const x of rush.rushers)
    if (x.pickup) out.push({ back: x.pickup.back, rusher: x.playerId, held: x.pickup.held });
  out.sort((a, b) => (a.rusher < b.rusher ? -1 : a.rusher > b.rusher ? 1 : 0));
  return out.length > 0 ? { pickups: out } : {};
}

function checksum(plays: readonly PlayRecord[], gs: GameState): string {
  const facts = plays.map(({ text: _text, ...p }) => JSON.stringify(p));
  return formatSeed(hash64('match', gs.result ?? '-', JSON.stringify(gs.score), ...facts));
}

/**
 * Prepares a match; `step()` plays one snap or kick.
 * @see docs/03 §1.1, §5.1
 */
export function createMatch(setup: MatchSetup): MatchSim {
  if (setup.engineVersion !== undefined && setup.engineVersion !== ENGINE_VERSION)
    throw new Error(
      `engine version mismatch: the setup expects ${setup.engineVersion}, this engine is ${ENGINE_VERSION}`,
    );
  checkCommentary(setup.commentary);
  const sim = createRng(setup.seed, 'sim');
  const talk = createRng(setup.seed, 'commentary');
  const m: MatchRules = {
    rules: setup.rules,
    balance: setup.balance,
    playoff: setup.options.playoff,
  };
  // The toss winner defers (docs/03 §2.3), so the winner kicks off first.
  let gs = initialState(setup.rules, coinToss(sim));
  const plays: PlayRecord[] = [];
  /** In-game energy, injuries and rest (docs/03 §11.8, §12; T1-20). */
  const energy = new Map<PlayerId, number>();
  const injured = new Set<PlayerId>();
  const resting = { HOME: new Set<PlayerId>(), AWAY: new Set<PlayerId>() };
  const injuries: InjuryRecord[] = [];
  const everyone = new Map(
    [...setup.home.players, ...setup.away.players].map((p) => [p.id, p] as const),
  );
  /** Each player's club injury rate (its medical centre, T4-10). */
  const teamInjuryRate = new Map<PlayerId, number>(
    [setup.home, setup.away].flatMap((t) => t.players.map((p) => [p.id, t.injuryRate ?? 1] as const)),
  );
  /** The teams as the lineups see them now (tired players rest, injured ones are out). */
  let current: Record<TeamSide, TeamSnapshot> = { HOME: setup.home, AWAY: setup.away };
  /** The teams as set up, with any halftime plan change (T3-09a). */
  const base: Record<TeamSide, TeamSnapshot> = { HOME: setup.home, AWAY: setup.away };
  const adjustments: (PlanAdjustment & { side: TeamSide })[] = [];
  /** `playFirstHalf` asks to stop at the halftime transition; `halted` = stopped there. */
  let stopAtHalf = false;
  let halted = false;
  const refreshTeams = () => {
    const now = (side: TeamSide) =>
      availableTeam(base[side], {
        energy,
        injured,
        resting: resting[side],
        balance: setup.balance,
      });
    current = { HOME: now('HOME'), AWAY: now('AWAY') };
  };
  const team = (side: TeamSide) => current[side];
  /** Display names for commentary (docs/03 §13.3). */
  const names: CommentaryNames = {
    player: (id) => everyone.get(id)?.name ?? fallbackName(id),
    formation: (id) => setup.content.formations.find((f) => f.id === id)?.nameJa ?? id,
    ability: (id) => {
      const a = setup.abilityDefs?.find((x) => x.id === id);
      return a
        ? { name: a.nameJa, legendary: a.rarity === 'LEGENDARY', rarity: a.rarity }
        : undefined;
    },
  };
  const rarityById = new Map((setup.abilityDefs ?? []).map((a) => [a.id, a.rarity] as const));
  const rarityOf = (id: string) => rarityById.get(id);
  /** Contributions of this play's checks (records only, no draws: docs/03 §13.2). */
  let flog = new FactorLog();
  /** Each offense's memory of this match (coach AI, §11.4). */
  const memories = { HOME: emptyOffenseMemory(), AWAY: emptyOffenseMemory() };
  /** Each defense's memory of the other offense (§11.4). */
  const defenseMemories = { HOME: emptyDefenseMemory(), AWAY: emptyDefenseMemory() };
  // Abilities (T2-04): the given provider, else one made from the ability definitions (fresh for
  // this match, it counts uses), else none.
  const given =
    setup.abilities ??
    (setup.abilityDefs
      ? createAbilityProvider({
          abilities: setup.abilityDefs,
          home: setup.home,
          away: setup.away,
          balance: setup.balance,
          playoff: setup.options.playoff,
          ...(setup.options.neutralSite ? { neutral: true } : {}),
        })
      : NO_ABILITIES);
  /** Every modifier the resolvers collected during the current play (recorded as triggers). */
  let inPlay: ActiveModifier[] = [];
  const provider: ModifierProvider = {
    collect(ctx, rng) {
      const mods = given.collect(ctx, rng);
      if (mods.length) inPlay.push(...mods);
      return mods;
    },
  };
  const observe = (play: PlayRecord) => given.observe?.(play);
  /**
   * STA for the energy cost from the player's FATIGUE abilities (T7-06: Endless Stamina,
   * Relentless), collected once per player at its first play (conditions read then).
   */
  const stamina = new Map<PlayerId, number>();
  const staminaOf = (id: PlayerId, state: GameState): number => {
    let v = stamina.get(id);
    if (v === undefined) {
      v = 0;
      // Not capped by maxAttrBonus: this STA only scales the cost (docs/04 §8: ×0.8 ≈ +40).
      for (const m of given.collect({ hook: 'FATIGUE', state, involved: [id] }, sim))
        if (m.playerId === id && m.modifier.op === 'ADD_ATTR' && m.modifier.attr === 'STA')
          v += m.modifier.value;
      stamina.set(id, v);
    }
    return v;
  };
  let started = false;
  let lastHalf = 0;
  let lastDrive = -1;

  /**
   * A pass: the placeholder penalty check and play choice (T1-15, T1-17/18), then the real
   * resolution (docs/03 §6). Scrambles are recorded as quarterback runs.
   */
  /** Teams and the situation for a snap (the offense has the ball). */
  function snap(state: GameState) {
    return {
      offenseTeam: current[state.possession],
      defenseTeam: current[state.possession === 'HOME' ? 'AWAY' : 'HOME'],
      content: setup.content,
      state,
      balance: setup.balance,
      rng: sim,
      situation: {
        offenseHome: state.possession === 'HOME',
        clutch: isClutch(state, setup.balance),
        energy,
        ...(setup.options.neutralSite ? { neutral: true } : {}),
      },
      abilities: provider,
      flog,
    };
  }

  const penaltyRate = () => setup.options.penaltyRate ?? 1;

  /** A pre-snap foul ends the play before it starts (§9, T1-15). */
  function preSnap(state: GameState, play: OffPlay, call: DefCall): Resolved | null {
    const foul = preSnapFoul({
      ...snap(state),
      play,
      call,
      rules: setup.rules,
      penaltyRate: penaltyRate(),
    });
    if (!foul) return null;
    return {
      outcome: { ...foul.outcome, seconds: 0 },
      type: foul.by === 'OFFENSE' ? 'PENALTY_OFFENSE' : 'PENALTY_DEFENSE',
      yards: Math.round(foul.outcome.yards10 / TENTHS),
      penalties: [penaltyRecord(foul, true)],
    };
  }

  /** The play, or the foul the other team takes instead (§9.3). */
  function settle(
    state: GameState,
    played: Resolved,
    fouls: readonly Foul[] | undefined,
  ): Resolved {
    if (!fouls?.length) return played;
    const e = enforce(state, played.outcome, fouls, setup.rules, setup.balance, setup.epTable);
    const seconds = 'seconds' in played.outcome ? (played.outcome.seconds ?? 0) : 0;
    const accepted = e.kind === 'ACCEPTED' ? e.foul : null;
    const penalties = fouls.map((f) => penaltyRecord(f, f === accepted));
    if (e.kind === 'PLAY') return { ...played, penalties };
    if (e.kind === 'OFFSETTING')
      return {
        ...played,
        outcome: { type: 'PENALTY', by: 'OFFENSE', yards10: 0, seconds },
        type: 'PENALTY_OFFSETTING',
        yards: 0,
        penalties,
      };
    return {
      ...played,
      outcome: { ...e.foul.outcome, seconds },
      type: e.foul.by === 'OFFENSE' ? 'PENALTY_OFFENSE' : 'PENALTY_DEFENSE',
      yards: Math.round(e.foul.outcome.yards10 / TENTHS),
      penalties,
    };
  }

  /**
   * A run or a pass (§5.5, §6, §7): the placeholder call, pre-snap fouls, the pre-snap reads
   * (disguise, coverage and blitz reads, hot route, audible), then the play that runs.
   */
  function scrimmagePlay(state: GameState, hailMary = false): Resolved {
    const offense = current[state.possession];
    const memory = memories[state.possession];
    // PLAY_CALL (T2-07): players granted FEATURED are featured in the plan for this call.
    const calling = collectModifiers(provider, { hook: 'PLAY_CALL', state, energy }, sim);
    const featured = calling
      .filter((m) => m.modifier.op === 'GRANT_OPTION' && m.modifier.option === 'FEATURED')
      .map((m) => m.playerId)
      .filter((id) => offense.players.some((p) => p.id === id));
    const plan = offense.plan ?? DEFAULT_OFFENSE_PLAN;
    const caller: TeamSnapshot = featured.length
      ? {
          ...offense,
          plan: { ...plan, featured: [...new Set([...featured, ...plan.featured])].slice(0, 2) },
        }
      : offense;
    const play = callOffense({
      state,
      team: caller,
      content: setup.content,
      balance: setup.balance,
      rng: sim,
      memory,
      ...(hailMary ? { onlyFamily: 'DEEP_SHOT' as const } : {}),
    });
    const defending = state.possession === 'HOME' ? 'AWAY' : 'HOME';
    const d = callDefense({
      state,
      team: current[defending],
      visible: { personnel: play.personnel, formation: play.formation },
      content: setup.content,
      balance: setup.balance,
      rng: sim,
      memory: defenseMemories[defending],
    });
    // The game plan's CB shadow and QB spy (T3-08a).
    const called = {
      play,
      call: applyDefensePlan({
        call: d.call,
        offense,
        defense: current[defending],
        play,
        content: setup.content,
      }),
    };
    rememberDefense(memory, called.call);
    const kind = play.kind as 'RUN' | 'PASS';
    const foul = preSnap(state, called.play, called.call);
    if (foul) return { ...foul, kind };
    const read = readDefense({
      ...snap(state),
      play: called.play,
      call: called.call,
      disguised: d.disguised,
      defPlaycalling: (current[defending].coach ?? DEFAULT_COACH).defPlaycalling,
      discretion: (offense.plan ?? DEFAULT_OFFENSE_PLAN).qbDiscretion,
    });
    const presnap = {
      disguised: read.disguised,
      readCorrect: read.readCorrect,
      ...(read.blitzRead !== null ? { blitzRead: read.blitzRead } : {}),
      ...(read.hotRoute ? { hotRoute: read.hotRoute } : {}),
      ...(read.audible ? { audible: { from: called.play.id, to: read.audible } } : {}),
    };
    const res =
      read.play.kind === 'PASS'
        ? passPlay(state, read.play, called.call, read.hotRoute, read.readCorrect)
        : runPlay(state, read.play, called.call, d.pPass);
    const formation = setup.content.formations.find((f) => f.id === read.play.formation)!;
    const front = setup.content.fronts.find((f) => f.id === called.call.front)!;
    const onField = [
      ...Object.values(lineup(offense, offenseSlots(formation, read.play.personnel))),
      ...Object.values(lineup(current[defending], defenseSlots(front))),
    ].map((p) => p!.id);
    const coverage = setup.content.coverages.find((c) => c.id === called.call.coverage);
    return {
      ...res,
      presnap,
      kind: read.play.kind,
      family: read.play.family,
      personnel: read.play.personnel,
      ...(res.wear ? { wear: { ...res.wear, onField } } : {}),
      calls: {
        offCall: {
          formation: called.play.formation,
          play: called.play.id,
          ...(read.audible ? { audibled: read.audible } : {}),
        },
        defCall: {
          front: called.call.front,
          coverage: called.call.coverage,
          ...(called.call.blitz ? { blitz: called.call.blitz } : {}),
          ...(read.disguised && coverage ? { disguisedAs: coverage.disguiseAs } : {}),
        },
      },
    };
  }

  function passPlay(
    state: GameState,
    play: OffPlay,
    call: DefCall,
    hotRoute: OffSlot | null,
    coverageRead?: boolean,
  ): Resolved {
    const r = resolvePass({
      ...snap(state),
      play,
      call,
      runSetup: runSetupRate(runsOf(plays, state.possession), setup.balance),
      aggression: AGGRESSION[(snap(state).offenseTeam.plan ?? DEFAULT_OFFENSE_PLAN).aggression],
      penalties: { rules: setup.rules, rate: penaltyRate() },
      ...(hotRoute ? { hotRoute } : {}),
      ...(coverageRead !== undefined ? { coverageRead } : {}),
    });
    const type: ResultType =
      r.type === 'SCRAMBLE' ? (r.yards < 0 ? 'RUN_LOSS' : 'RUN') : PASS_RESULT[r.type];
    // Who worked hard and who got hit (§12.1, §12.3).
    const heavy: Record<PlayerId, HeavyCost> = {};
    for (const x of r.detail.rush.rushers) heavy[x.playerId] = 'passRush';
    const off = current[state.possession];
    const qbId = off.depth.QB?.[0];
    if (play.family === 'DEEP_SHOT')
      for (const run of r.detail.coverage.runs) {
        heavy[run.receiverId] = 'deepRoute';
        if (run.defenderId) heavy[run.defenderId] = 'deepCoverage';
      }
    if (r.type === 'SCRAMBLE' && qbId) heavy[qbId] = 'scramble';
    const d = r.detail.dropback;
    const contacts: [PlayerId, PlayerId][] = [];
    if ((d.kind === 'SACK' || d.kind === 'HIT_THROW') && qbId)
      contacts.push([qbId, r.detail.rush.pressurer]);
    const target = d.kind === 'THROW' || d.kind === 'SCREEN' ? d.target : null;
    const carrierId = target
      ? r.detail.coverage.runs.find((x) => x.slot === target)?.receiverId
      : undefined;
    const screenTarget = target && !carrierId ? off.depth[target]?.[0] : undefined;
    for (const t of r.detail.yac?.contacts ?? [])
      if (carrierId ?? screenTarget) contacts.push([(carrierId ?? screenTarget)!, t]);
    const runOfTarget = target ? r.detail.coverage.runs.find((x) => x.slot === target) : undefined;
    const sacked = d.kind === 'SACK';
    const yacTackler = r.detail.yac?.tacklerId ?? undefined;
    const players = {
      ...(qbId ? { passer: qbId } : {}),
      ...((carrierId ?? screenTarget) ? { target: (carrierId ?? screenTarget)! } : {}),
      ...(r.type === 'SCRAMBLE' && qbId ? { carrier: qbId } : {}),
      ...(d.pressured || sacked || d.kind === 'HIT_THROW'
        ? { pressurer: r.detail.rush.pressurer, ...beatenBlockers(r.detail.rush) }
        : {}),
      ...(runOfTarget?.defenderId ? { defender: runOfTarget.defenderId } : {}),
      ...(r.type === 'INTERCEPTION' && runOfTarget?.defenderId
        ? { interceptor: runOfTarget.defenderId }
        : {}),
      tacklers: sacked
        ? [r.detail.rush.pressurer]
        : r.type === 'COMPLETE' && yacTackler && !r.detail.yac?.fumble
          ? [yacTackler]
          : [],
      ...(r.detail.yac?.fumble
        ? { forcedFumble: r.detail.yac.fumble.tackler }
        : d.kind === 'SACK' && d.strip
          ? { forcedFumble: r.detail.rush.pressurer }
          : {}),
      ...pickupsOf(r.detail.rush),
      ...(r.detail.yac?.contacts.length ? { contacts: r.detail.yac.contacts } : {}),
    };
    return settle(
      state,
      {
        outcome: r.outcome,
        type,
        yards: r.yards,
        ...(r.qbHit ? { qbHit: true } : {}),
        pass: passAnalysis(r, setup.balance),
        wear: { heavy },
        contacts,
        players,
      },
      r.fouls,
    );
  }

  /** A run play (§7, T1-13). */
  function runPlay(
    state: GameState,
    play: OffPlay,
    call: DefCall,
    passExpectation: number,
  ): Resolved {
    const r = resolveRun({
      ...snap(state),
      play,
      call,
      passExpectation,
      penalties: { rules: setup.rules, rate: penaltyRate() },
    });
    const carrier = current[state.possession].depth[play.run!.carrier]?.[0];
    const heavy: Record<PlayerId, HeavyCost> = carrier ? { [carrier]: 'carry' } : {};
    const contacts: [PlayerId, PlayerId][] = carrier
      ? (r.detail.contacts ?? []).map((t) => [carrier, t] as [PlayerId, PlayerId])
      : [];
    return settle(
      state,
      {
        outcome: r.outcome,
        type: r.type,
        yards: r.yards,
        run: runAnalysis(r),
        wear: { heavy },
        contacts,
        players: {
          ...(carrier ? { carrier } : {}),
          tacklers:
            r.detail.fumble || r.detail.breakaway || !r.detail.contacts?.length
              ? []
              : [r.detail.contacts.at(-1)!],
          ...(r.detail.fumble ? { forcedFumble: r.detail.fumble.tackler } : {}),
          ...(r.detail.blockBattles?.length ? { runBlocks: r.detail.blockBattles } : {}),
          ...(r.detail.contacts?.length ? { contacts: r.detail.contacts } : {}),
        },
      },
      r.fouls,
    );
  }

  /** Kicks (§8, T1-14); the kicking team has the ball. */
  function kickPlay(kind: PlayKind, state: GameState): Resolved {
    const input: KickInput = {
      kicking: current[state.possession],
      receiving: current[state.possession === 'HOME' ? 'AWAY' : 'HOME'],
      state,
      balance: setup.balance,
      rules: setup.rules,
      rng: sim,
      situation: {
        offenseHome: state.possession === 'HOME',
        clutch: isClutch(state, setup.balance),
        energy,
        ...(setup.options.neutralSite ? { neutral: true } : {}),
      },
      abilities: provider,
      flog,
    };
    const r =
      kind === 'KICKOFF'
        ? resolveKickoff({ ...input, strategy: kickoffStrategy(input.kicking, setup.balance, sim) })
        : kind === 'ONSIDE_KICK'
          ? resolveOnside(input)
          : kind === 'FREE_KICK'
            ? resolveFreeKick(input)
            : kind === 'PUNT'
              ? resolvePunt(input)
              : kind === 'FIELD_GOAL'
                ? resolveFieldGoal(input)
                : kind === 'PAT_KICK'
                  ? resolvePatKick(input)
                  : null;
    if (!r) throw new Error(`${kind} is not a kick`);
    const kickerSlot = kind === 'PUNT' || kind === 'FREE_KICK' ? 'P' : 'K';
    const kicker = input.kicking.depth[kickerSlot]?.[0];
    const returner =
      input.receiving.depth[kind === 'PUNT' || kind === 'FREE_KICK' ? 'PR' : 'KR']?.[0];
    return {
      outcome: r.outcome,
      type: r.type,
      yards: r.yards,
      kick: r.kick,
      players: {
        ...(kicker ? { kicker } : {}),
        ...(returner && r.kick.returnYards !== undefined ? { returner } : {}),
      },
    };
  }

  /**
   * Two-point try (§8.4, T1-14): a real play from the 2 (as 4th & goal); good on a touchdown.
   * A turnover is a failed try (no defensive return yet).
   */
  function twoPointPlay(state: GameState): Resolved {
    const spot10 = setup.rules.pat.twoPointSpot * TENTHS;
    const scrimmage: GameState = {
      ...state,
      phase: 'SCRIMMAGE',
      ballOn10: GOAL10 - spot10,
      down: 4,
      distance10: spot10,
    };
    // The coach calls it as 4th & goal from the 2 (§8.4, T1-19).
    const play = callOffense({
      state: scrimmage,
      team: current[state.possession],
      content: setup.content,
      balance: setup.balance,
      rng: sim,
      memory: memories[state.possession],
    });
    const defending = state.possession === 'HOME' ? 'AWAY' : 'HOME';
    const { call: called } = callDefense({
      state: scrimmage,
      team: current[defending],
      visible: { personnel: play.personnel, formation: play.formation },
      content: setup.content,
      balance: setup.balance,
      rng: sim,
      memory: defenseMemories[defending],
    });
    const call = applyDefensePlan({
      call: called,
      offense: current[state.possession],
      defense: current[defending],
      play,
      content: setup.content,
    });
    const common = {
      offenseTeam: current[state.possession],
      defenseTeam: current[state.possession === 'HOME' ? 'AWAY' : 'HOME'],
      play,
      call,
      content: setup.content,
      state: scrimmage,
      balance: setup.balance,
      rng: sim,
      situation: {
        offenseHome: state.possession === 'HOME',
        clutch: isClutch(state, setup.balance),
        energy,
        ...(setup.options.neutralSite ? { neutral: true } : {}),
      },
      abilities: provider,
    };
    const o = play.kind === 'RUN' ? resolveRun(common).outcome : resolvePass(common).outcome;
    const good = o.type === 'SCRIMMAGE' && !o.incomplete && o.yards10 >= spot10;
    return {
      outcome: { type: 'PAT', attempt: 'TWO_POINT', good },
      type: good ? 'TWO_POINT_GOOD' : 'TWO_POINT_MISS',
      yards: 0,
    };
  }

  /**
   * Break hooks (GAME_START, HALF_START for the 2nd half and overtime, DRIVE_START at a drive's
   * first snap) and PLAY_START, before the play is called. @see docs/03 §5.1, §5.4
   */
  function startHooks(state: GameState): ActiveModifier[] {
    const fired: ActiveModifier[] = [];
    const fire = (hook: HookId) =>
      fired.push(...collectModifiers(provider, { hook, state, energy }, sim));
    if (!started) {
      started = true;
      fire('GAME_START');
    }
    if ((state.period === 3 || state.period === 5) && lastHalf !== state.period) {
      lastHalf = state.period;
      fire('HALF_START');
      for (const id of everyone.keys())
        energy.set(id, Math.min(100, (energy.get(id) ?? 100) + setup.balance.fatigue.halftime));
    }
    if (state.phase === 'SCRIMMAGE' && state.driveNo !== lastDrive) {
      lastDrive = state.driveNo;
      fire('DRIVE_START');
    }
    fire('PLAY_START');
    return fired;
  }

  return {
    step(): PlayRecord | null {
      for (;;) {
        if (gs.phase === 'END') return null;
        // Halftime stop when the last play itself ended the 2nd quarter (T3-09c).
        if (stopAtHalf && gs.period >= 3 && !halted) {
          halted = true;
          return null;
        }
        refreshTeams();
        flog = new FactorLog();
        // A timeout before the next snap stops the clock (§11.5).
        const timeout = timeoutCall(gs, setup.balance);
        if (timeout) gs = callTimeout(gs, timeout);
        const tempo = chooseTempo(gs, team(gs.possession));
        const atSnap = beforeSnap(gs, tempo, m, sim);
        if (atSnap.phase === 'END' || atSnap.period !== gs.period) {
          const half = gs.period === 2 && atSnap.period === 3;
          gs = atSnap; // the period ran out before the snap
          // Halftime stop (T3-09a): the next step goes on from here exactly as this loop would.
          if (half && stopAtHalf) {
            halted = true;
            return null;
          }
          continue;
        }
        halted = false;
        inPlay = [];
        const fired = startHooks(atSnap);
        const call: CallKind = callKind({
          state: atSnap,
          offense: team(atSnap.possession),
          defense: team(atSnap.possession === 'HOME' ? 'AWAY' : 'HOME'),
          rules: setup.rules,
          balance: setup.balance,
          rng: sim,
          ...(setup.epTable ? { epTable: setup.epTable } : {}),
        });
        const res =
          call === 'SNAP' || call === 'HAIL_MARY'
            ? scrimmagePlay(atSnap, call === 'HAIL_MARY')
            : call === 'TWO_POINT'
              ? twoPointPlay(atSnap)
              : call === 'KNEEL' || call === 'SPIKE'
                ? resolvePlay(call)
                : kickPlay(call, atSnap);
        const kind: PlayKind =
          res.kind ?? (call === 'SNAP' ? 'RUN' : call === 'HAIL_MARY' ? 'PASS' : call);
        const next = afterPlay(atSnap, res.outcome, m, sim);
        if (res.personnel && (kind === 'RUN' || kind === 'PASS'))
          rememberOffense(
            defenseMemories[atSnap.possession === 'HOME' ? 'AWAY' : 'HOME'],
            atSnap,
            res.personnel,
            kind,
          );
        if (res.family) {
          // What the play was worth to the offense (§11.4): score margin + EP after − before.
          const side = atSnap.possession;
          rememberResult(
            memories[side],
            res.family,
            stateValue(next, side, setup.balance, setup.epTable) -
              stateValue(atSnap, side, setup.balance, setup.epTable),
          );
        }
        // Energy (§12.1): players on the field pay, everybody else recovers.
        const onField = new Set(res.wear?.onField ?? []);
        for (const [id, p] of everyone) {
          const e = energy.get(id) ?? 100;
          const next_ = onField.has(id)
            ? e - playCost(p, res.wear?.heavy[id] ?? null, setup.balance, staminaOf(id, atSnap))
            : e + recoveryPerPlay(p, setup.balance);
          energy.set(id, Math.min(100, Math.max(0, next_)));
        }
        // Injuries on contact (§12.3): each player in each contact, once per play.
        const hurt: { playerId: PlayerId; weeks: number }[] = [];
        const rate = setup.options.injuryRate ?? 1;
        const seen = new Set<PlayerId>();
        for (const id of (res.contacts ?? []).flat()) {
          const p = everyone.get(id);
          if (!p || seen.has(id) || injured.has(id) || rate <= 0) continue;
          seen.add(id);
          // INJURY abilities (T2-06/08): ADD_LOGIT on `injury` (for small chances +0.53 ≈ ×1.7).
          const injMods = collectModifiers(
            provider,
            { hook: 'INJURY', state: atSnap, involved: [id], energy },
            sim,
          );
          const p0 = injuryChance(p, energy.get(id) ?? 100, setup.balance, rate * (teamInjuryRate.get(id) ?? 1));
          const chance =
            injMods.length && p0 > 0 && p0 < 1
              ? addAbilityLogits(Prob.logit('injury', logit(p0)), injMods, 'injury', setup.balance)
                  .value
              : p0;
          if (sim.next() < chance) {
            const weeks = injuryWeeks(sim, setup.balance);
            injured.add(id);
            hurt.push({ playerId: id, weeks });
            injuries.push({ playNo: atSnap.playNo + 1, playerId: id, weeks });
          }
        }
        const kneeler = kind === 'KNEEL' ? current[atSnap.possession].depth.QB?.[0] : undefined;
        const facts0 = record(
          atSnap,
          next,
          kind,
          kneeler ? { ...res, players: { carrier: kneeler } } : res,
          m,
          triggersOf([...fired, ...inPlay]),
          flog,
          rarityOf,
        );
        const facts = {
          ...facts0,
          ...(onField.size ? { participants: [...onField] } : {}),
          result: { ...facts0.result, ...(hurt.length ? { injuries: hurt } : {}) },
        };
        const play: PlayRecord = { ...facts, text: playText(facts, setup.commentary, talk, names) };
        plays.push(play);
        observe(play);
        gs = next;
        return play;
      }
    },
    playFirstHalf(): PlayRecord[] {
      if (gs.period > 2 || halted) return [];
      const out: PlayRecord[] = [];
      stopAtHalf = true;
      try {
        for (let p = this.step(); p; p = this.step()) out.push(p);
      } finally {
        stopAtHalf = false;
      }
      return out;
    },
    atHalftime: () => halted,
    adjustPlan(side: TeamSide, change: PlanAdjustment): void {
      if (!halted) throw new Error('a plan can change only at halftime');
      base[side] = {
        ...base[side],
        ...(change.plan ? { plan: change.plan } : {}),
        ...(change.defensePlan ? { defensePlan: change.defensePlan } : {}),
      };
      adjustments.push({ side, ...change });
    },
    state: () => gs,
    result(): MatchResult {
      return {
        finalScore: { home: gs.score.HOME, away: gs.score.AWAY },
        winner:
          gs.result ??
          (gs.score.HOME === gs.score.AWAY
            ? 'TIE'
            : gs.score.HOME > gs.score.AWAY
              ? 'HOME'
              : 'AWAY'),
        overtime: gs.period > 4,
        plays: [...plays],
        box: teamBox(plays),
        abilityTriggers: plays.flatMap((p) => p.abilities.map((a) => ({ playNo: p.no, ...a }))),
        checksum: checksum(plays, gs),
        engineVersion: ENGINE_VERSION,
        stats: boxScore(plays),
        endEnergy: Object.fromEntries(
          [...everyone.keys()].map((id) => [id, energy.get(id) ?? 100]),
        ),
        injuries: [...injuries],
        ...(adjustments.length ? { halftimeAdjustments: [...adjustments] } : {}),
      };
    },
  };
}

/**
 * Plays a whole match.
 * @see docs/03 §1.1
 */
export function simulateMatch(setup: MatchSetup): MatchResult {
  const match = createMatch(setup);
  while (match.step()) {
    // keep stepping until the end of the game
  }
  return match.result();
}
