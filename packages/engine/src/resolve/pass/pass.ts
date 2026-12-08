/**
 * A whole pass play: rush (§6.2) → coverage (§6.4–6.5) → the quarterback's read and pressure
 * (§6.6–6.7) → throw (§6.8.1–6.8.3) → catch (§6.8.4) → yards after the catch (§6.9), turned into
 * a PlayOutcome. Ability hooks are collected at each stage. Play-action bites come before the
 * coverage (§6.10.1); a screen is thrown when ready and resolved by blockers vs nearby defenders
 * (§6.10.2).
 * @see docs/03_football_engine.md §6
 */
import type { ContentPack, DefCall, DefSlot, OffPlay, OffSlot, Route } from '@etoile/content';
import { collectHooks, collectModifiers, yardsBonus } from '../../abilities/apply.ts';
import {
  NO_ABILITIES,
  type HookContext,
  type HookFacts,
  type HookId,
  type ModifierProvider,
} from '../../abilities/hooks.ts';
import { FactorLog } from '../../prob/prob.ts';
import type { Rng } from '../../rng/index.ts';
import { GOAL10, TENTHS, type GameState } from '../../state/game-state.ts';
import { endLineAir, fieldCompression } from '../../situation/field.ts';
import type { PlayOutcome } from '../../state/outcome.ts';
import { defenseSlots, lineup, offenseSlots, type Lineup } from '../../team/lineup.ts';
import { chemistryBoosts, chemistryOf } from '../../team/chemistry.ts';
import type { PlayerId, Slot, TeamSnapshot } from '../../team/types.ts';
import { resolveCatch, type CatchResult } from './catch.ts';
import { resolveCoverage, type CoveredRun, type CoverageResult } from './coverage.ts';
import { separationAt } from './man.ts';
import { resolveDropback, type DropbackResult } from './qb.ts';
import { effOf, resolveRush, type RushResult, type RushSituation } from './rush.ts';
import { airTime, airYards, ballQuality, ballSpeed, maxAir, sepAtCatch } from './throw.ts';
import { yacChain, type Tackler, type YacResult } from './yac.ts';
import { downDistance } from '../../situation/down-distance.ts';
import { playActionBites } from './play-action.ts';
import { screenBlocks, type ScreenSetup } from './screen.ts';
import { disciplineOf, passFouls, type Foul } from '../penalty/penalty.ts';
import type { RuleSet } from '@etoile/content';
import { stickToGo, zoneDefenders } from './zone.ts';
import { sightAdjusted } from '../presnap/presnap.ts';

/** Edge rushers come from outside the tackles (as in the pocket move, §6.7). */
const isEdgeRusher = (slot: string) => /^(DE_|OLB_|CB)/.test(slot);

export interface PassInput {
  readonly offenseTeam: TeamSnapshot;
  readonly defenseTeam: TeamSnapshot;
  readonly play: OffPlay;
  readonly call: DefCall;
  readonly content: ContentPack;
  readonly state: GameState;
  readonly balance: Parameters<typeof resolveRush>[0]['balance'];
  readonly rng: Rng;
  readonly situation: RushSituation;
  readonly abilities?: ModifierProvider;
  readonly aggression?: number;
  readonly gunslinger?: boolean;
  /**
   * The offense's run success rate this match for play-action (runSetupRate, §6.10.1);
   * default `pa.runSetupCenter`.
   */
  readonly runSetup?: number;
  /** Live-ball fouls (§9, T1-15): checked only when given (matches; not matchups). */
  readonly penalties?: { readonly rules: RuleSet; readonly rate: number };
  /** Hot route from a read blitz (§5.5, T1-16): read first; the protection slides. */
  readonly hotRoute?: OffSlot;
  /** The pre-snap coverage read (§5.5, T2-16): right or not; none = no effect (analysis). */
  readonly coverageRead?: boolean;
  readonly flog?: FactorLog;
}

export type PassResultType =
  'COMPLETE' | 'INCOMPLETE' | 'INTERCEPTION' | 'SACK' | 'FUMBLE' | 'SCRAMBLE';

export interface PassResult {
  readonly outcome: PlayOutcome;
  readonly type: PassResultType;
  /** Net gain for the record, whole yards. */
  readonly yards: number;
  /** The quarterback was hit while throwing (not brought down). */
  readonly qbHit: boolean;
  /** Live-ball fouls on the play (only with `PassInput.penalties`; §9). */
  readonly fouls?: readonly Foul[];
  readonly detail: {
    readonly rush: RushResult;
    readonly coverage: CoverageResult;
    readonly dropback: DropbackResult;
    readonly air?: number;
    readonly q?: number;
    readonly sepCatch?: number;
    readonly catchResult?: CatchResult;
    readonly yac?: YacResult;
    /** Defenders who bit on the play-action fake (play-action only). */
    readonly paBites?: readonly DefSlot[];
    /** Blockers and nearby defenders (screens thrown). */
    readonly screen?: ScreenSetup;
  };
}

function slotOf(l: Lineup, id: PlayerId): Slot {
  const e = Object.entries(l).find(([, p]) => p?.id === id);
  if (!e) throw new Error(`${id} is not on the field`);
  return e[0] as Slot;
}

/**
 * Tacklers after the catch (§6.9): 1) the covering / primary defender; 2) the linebacker or
 * safety (not rushing) with the most responsibility for the catch cell; 3) the deepest zone
 * defender, else another defensive back. Each player at most once.
 */
/** The last tackler of a YAC chain, for LAST_TACKLER conditions (T2-22). */
function lastTackler(ts: readonly Tackler[]): { lastTackler?: PlayerId } {
  const t = ts.at(-1);
  return t ? { lastTackler: t.player.id } : {};
}

function tacklers(run: CoveredRun, input: PassInput, defense: Lineup): Tackler[] {
  const rushing = new Set(
    Object.entries(input.call.assignments)
      .filter(([, a]) => a?.role === 'RUSH')
      .map(([s]) => s),
  );
  const zones = zoneDefenders(input.call, input.content.roles, defense);
  const used = new Set<string>();
  const out: Tackler[] = [];
  const add = (slot: Slot) => {
    const p = defense[slot];
    if (!p || used.has(p.id)) return;
    used.add(p.id);
    out.push({ player: p, slot });
  };
  if (run.defenderId) add(slotOf(defense, run.defenderId));
  const free = (Object.keys(defense) as Slot[]).filter(
    (s) => !rushing.has(s) && !used.has(defense[s]!.id),
  );

  const second = free
    .filter((s) => ['OLB', 'ILB', 'S'].includes(defense[s]!.position))
    .map((s) => ({ s, resp: zones.find((z) => z.slot === s)?.resp.get(run.cell) ?? 0 }))
    .sort((a, b) => b.resp - a.resp)[0];
  if (second) add(second.s);

  const deep = zones.find((z) => z.kind === 'DEEP_ZONE' && !used.has(z.player.id));
  if (deep) add(deep.slot);
  else {
    const db = free.find(
      (s) => !used.has(defense[s]!.id) && ['CB', 'S'].includes(defense[s]!.position),
    );
    if (db) add(db);
  }
  return out;
}

/** The pass play, then the live-ball fouls when asked for (§9). @see docs/03 §6 */
export function resolvePass(input: PassInput): PassResult {
  const scene: { offense?: Lineup; defense?: Lineup } = {};
  const r = resolvePassPlay(input, scene);
  const pen = input.penalties;
  if (!pen) return r;
  const d = r.detail;
  const db = d.dropback;
  const run = db.kind === 'THROW' ? d.coverage.runs.find((x) => x.slot === db.target) : undefined;
  const route = run ? input.content.routes.find((x) => x.id === run.routeId) : undefined;
  const fouls = passFouls(
    {
      balance: input.balance,
      rng: input.rng,
      situation: input.situation,
      mods: collectModifiers(
        input.abilities ?? NO_ABILITIES,
        {
          hook: 'PENALTY',
          state: input.state,
          lineup: Object.fromEntries(
            [...Object.entries(scene.offense ?? {}), ...Object.entries(scene.defense ?? {})].map(
              ([slot, p]) => [p!.id, slot as Slot],
            ),
          ),
        },
        input.rng,
      ),
      penaltyRate: pen.rate,
      ...(input.flog ? { flog: input.flog } : {}),
      coachDiscipline: disciplineOf(input.offenseTeam, input.defenseTeam),
    },
    {
      offense: scene.offense!,
      defense: scene.defense!,
      rushers: d.rush.rushers,
      runs: d.coverage.runs,
      pressurer: d.rush.pressurer,
      hitOrHurried:
        d.dropback.kind === 'HIT_THROW' || (d.dropback.kind === 'THROW' && d.dropback.hurried),
      ...(run && route && d.sepCatch !== undefined && d.air !== undefined
        ? {
            thrown: {
              receiverId: run.receiverId,
              defenderId: run.defenderId,
              deep: route.class === 'DEEP',
              sepCatch: d.sepCatch,
              air: d.air,
            },
          }
        : {}),
      ballOn10: input.state.ballOn10,
    },
    pen.rules,
  );
  return fouls.length ? { ...r, fouls } : r;
}

function resolvePassPlay(
  input: PassInput,
  scene: { offense?: Lineup; defense?: Lineup },
): PassResult {
  const { call, content, state, balance, rng, situation } = input;
  // Against a read blitz the hot receiver sight-adjusts to a quick route (T20-05).
  const play = input.hotRoute
    ? sightAdjusted(input.play, input.hotRoute, content.routes)
    : input.play;
  const formation = content.formations.find((f) => f.id === play.formation);
  const front = content.fronts.find((f) => f.id === call.front);
  if (!formation || !front) throw new Error(`${play.id} / ${call.id}: unknown formation or front`);
  const offense = lineup(input.offenseTeam, offenseSlots(formation, play.personnel));
  const defense = lineup(input.defenseTeam, defenseSlots(front));
  scene.offense = offense;
  scene.defense = defense;
  const alignment = formation.variants[play.personnel]!;
  const provider = input.abilities ?? NO_ABILITIES;
  // What the abilities see at every hook of the play (T2-04): the lineup and energy.
  const lineupIds: Record<PlayerId, Slot> = Object.fromEntries(
    [...Object.entries(offense), ...Object.entries(defense)].map(([slot, p]) => [
      p!.id,
      slot as Slot,
    ]),
  );
  const scene0: Omit<HookContext, 'hook'> = {
    state,
    lineup: lineupIds,
    ...(situation.energy ? { energy: situation.energy } : {}),
  };
  const collectFor = (extra: Partial<HookContext>, ...hooks: HookId[]) =>
    collectHooks(provider, (hook) => ({ hook, ...scene0, ...extra }), hooks, rng);
  const collect = (...hooks: HookId[]) => collectFor({}, ...hooks);
  // Chemistry of this snap (T2-09): linemen, linebackers, the secondary; QB–receiver below.
  const chem = chemistryBoosts(
    { team: input.offenseTeam, lineup: offense },
    { team: input.defenseTeam, lineup: defense },
    balance,
  );
  const sit =
    chem.block.size || chem.fit.size || chem.pattern.size ? { ...situation, chem } : situation;
  const withQb = (receiverId: PlayerId) =>
    chemistryOf(input.offenseTeam, offense.QB!.id, receiverId);
  const base = { balance, rng, situation: sit, ...(input.flog ? { flog: input.flog } : {}) };
  const qb = offense.QB!;

  const rush = resolveRush({
    ...base,
    mods: collect('PASS_RUSH'),
    ...(input.hotRoute ? { hotRead: true } : {}),
    offense,
    defense,
    play,
    call,
    front,
  });
  // Each route runner's route class, for ROUTE_CLASS conditions at ROUTE_SEP (T2-10c).
  const routeClassOf: Record<PlayerId, Route['class']> = {};
  for (const [slot, r] of Object.entries(play.routes ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const runner = offense[slot as keyof typeof offense];
    const route = content.routes.find((x) => x.id === r.route);
    if (runner && route) routeClassOf[runner.id] = route.class;
  }
  const sepMods = collectFor({ facts: { routeClassOf } }, 'ROUTE_SEP');
  const down = state.down;
  const distance = Math.ceil(state.distance10 / TENTHS);
  // 3rd/4th down: the defense plays the sticks (docs/03 §6.5.6, T1-24b).
  const toGo = stickToGo(balance, down, distance);
  const paBites =
    play.family === 'PLAY_ACTION'
      ? playActionBites({
          ...base,
          mods: sepMods,
          qb,
          defense,
          call,
          downDistance: downDistance(down, distance),
          runSetup: input.runSetup ?? balance.pa.runSetupCenter,
        })
      : undefined;
  const coverage = resolveCoverage({
    ...base,
    mods: sepMods,
    offense,
    defense,
    alignment,
    play,
    call,
    roles: content.roles,
    routes: content.routes,
    ...(paBites ? { bitten: paBites } : {}),
    ...(toGo !== undefined ? { toGo } : {}),
  });
  const first = play.progression?.[0];
  const screenSlot = first && coverage.screens.includes(first) ? first : undefined;
  const screenRoute = screenSlot
    ? content.routes.find((r) => r.id === play.routes?.[screenSlot]?.route)
    : undefined;
  const dropback = resolveDropback({
    ...(input.offenseTeam.chemistry ? { chemistry: withQb } : {}),
    ...base,
    mods: collect('QB_READ', 'PRESSURE'),
    qb,
    offense,
    defense,
    play,
    runs: coverage.runs,
    routes: content.routes,
    rush: {
      ...rush,
      rushers: rush.rushers.map((r) => ({
        slot: r.slot,
        playerId: r.playerId,
        arrival: r.arrival,
      })),
    },
    down,
    distance,
    ...(screenSlot && screenRoute
      ? { screen: { slot: screenSlot, readyTime: screenRoute.readyTime } }
      : {}),
    ...(input.hotRoute ? { hotRoute: input.hotRoute } : {}),
    ...(input.coverageRead !== undefined ? { coverageRead: input.coverageRead } : {}),
    ...(input.aggression !== undefined ? { aggression: input.aggression } : {}),
    ...(input.gunslinger !== undefined ? { gunslinger: input.gunslinger } : {}),
  });
  const pa = paBites ? { paBites } : {};
  const T = balance.playTime;
  const secs = (r: { min: number; max: number }, extra = 0) =>
    Math.max(1, rng.int(r.min, r.max) + Math.round(extra));
  const incomplete = (
    type: PassResultType,
    extra: Partial<PassResult['detail']> = {},
  ): PassResult => ({
    outcome: { type: 'SCRIMMAGE', yards10: 0, incomplete: true, seconds: secs(T.incomplete) },
    type,
    yards: 0,
    qbHit: false,
    detail: { rush, coverage, dropback, ...pa, ...extra },
  });

  /** A screen thrown (§6.10.2): blocks, then the usual catch and tackle chain. */
  function screenPass(target: OffSlot, hurried: boolean): PassResult {
    const S = balance.screen;
    const route = screenRoute!;
    const receiver = offense[target]!;
    const screen = screenBlocks({
      ...base,
      mods: collect('RUN_BLOCK'),
      offense,
      defense,
      alignment,
      play,
      call,
      roles: content.roles,
      routes: content.routes,
      target,
    });
    const facts = { routeClass: route.class, target: receiver.id, hurried, onRun: false };
    const throwCtx = {
      ...base,
      mods: collectFor({ involved: [qb.id, receiver.id], facts }, 'THROW'),
    };
    const air = route.depth;
    const at = airTime(air, ballSpeed(qb, throwCtx), balance);
    const q = ballQuality({
      ...throwCtx,
      qb,
      receiver,
      air,
      hurried,
      onRun: false,
      ...(input.offenseTeam.chemistry ? { chemistry: withQb(receiver.id) } : {}),
    });
    // Nobody can play the ball on a screen: no pass defense, no interception.
    const catchResult = resolveCatch({
      ...base,
      mods: collectFor({ involved: [receiver.id], facts }, 'CATCH'),
      q,
      sepCatch: S.catchSep,
      receiver,
      receiverSlot: target,
      defender: null,
      defenderSlot: null,
    });
    const detail = { rush, coverage, dropback, ...pa, air, q, catchResult, screen };
    if (catchResult !== 'COMPLETE') return incomplete('INCOMPLETE', detail);
    const free = screen.unblocked.length > 0;
    const screenTacklers = [...screen.unblocked, ...screen.pursuit]
      .slice(0, S.maxTacklers)
      .map((slot) => ({ player: defense[slot]!, slot }));
    const yac = yacChain({
      ...base,
      mods: collectFor(
        {
          involved: [receiver.id, ...screenTacklers.map((t) => t.player.id)],
          facts: { ...facts, ...lastTackler(screenTacklers) },
        },
        'YAC',
        'CONTACT',
      ),
      carrier: receiver,
      carrierSlot: target,
      sepCatch: S.catchSep,
      q,
      route,
      tacklers: screenTacklers,
      ...(toGo !== undefined ? { stickShort: true } : {}),
      initialMean: free ? S.contactYards : balance.yac.baseScale * route.yacBase + S.openGain,
    });
    return completed(route, air, at, yac, { ...detail, yac });
  }

  switch (dropback.kind) {
    case 'SACK': {
      const yards10 = dropback.yards * TENTHS;
      const seconds = secs(T.sack);
      if (dropback.strip && dropback.defenseRecovers) {
        const outcome: PlayOutcome = {
          type: 'TURNOVER',
          kind: 'FUMBLE',
          at10: state.ballOn10 + yards10,
          return10: 0,
          seconds,
        };
        return {
          outcome,
          type: 'FUMBLE',
          yards: dropback.yards,
          qbHit: false,
          detail: { rush, coverage, dropback, ...pa },
        };
      }
      return {
        outcome: { type: 'SCRIMMAGE', yards10, seconds },
        type: 'SACK',
        yards: dropback.yards,
        qbHit: false,
        detail: { rush, coverage, dropback, ...pa },
      };
    }
    case 'THROW_AWAY':
      return incomplete('INCOMPLETE');
    case 'HIT_THROW':
      return { ...incomplete('INCOMPLETE'), qbHit: true };
    case 'SCRAMBLE': {
      // Scramble run (§6.7, T1-13): the lane ahead is narrowed by a spy and by edge rushers
      // beyond the usual two; the quarterback slides at the first contact (no fumble).
      const SC = balance.scramble;
      const spy = Object.values(call.assignments).some((a) => a?.role === 'SPY');
      const edges = rush.rushers.filter((r) => isEdgeRusher(r.slot)).length;
      const mean =
        SC.base -
        (spy ? SC.spyPen : 0) -
        SC.containK * Math.max(0, edges - SC.edgeCount) +
        SC.spdK *
          (effOf(
            { ...base, mods: collectFor({ involved: [qb.id], facts: { onRun: true } }, 'CONTACT') },
            qb,
            'QB',
            true,
          )('SPD') -
            70);
      const gain = Math.max(0, rng.normal(mean, SC.sd));
      const yards10 = Math.min(Math.round(gain * TENTHS), GOAL10 - state.ballOn10);
      const touchdown = yards10 >= GOAL10 - state.ballOn10;
      const outcome: PlayOutcome = {
        type: 'SCRIMMAGE',
        yards10,
        seconds: secs(T.run, T.runK * gain),
        outOfBounds: !touchdown && rng.chance(SC.oob),
      };
      return {
        outcome,
        type: 'SCRAMBLE',
        yards: Math.round(yards10 / TENTHS),
        qbHit: false,
        detail: { rush, coverage, dropback, ...pa },
      };
    }
    case 'SCREEN':
      return screenPass(dropback.target, dropback.hurried);
    case 'THROW':
      break;
  }

  const run = coverage.runs.find((r) => r.slot === dropback.target)!;
  const route = content.routes.find((r) => r.id === run.routeId)!;
  const receiver = offense[run.slot]!;
  const facts: HookFacts = {
    routeClass: route.class,
    ...(run.coverage === 'OPEN' ? {} : { coverage: run.coverage }),
    target: receiver.id,
    hurried: dropback.hurried,
    onRun: dropback.onRun,
  };
  const throwCtx = {
    ...base,
    mods: collectFor({ involved: [qb.id, receiver.id], facts }, 'THROW'),
  };
  const q0 = effOf(throwCtx, qb, 'QB', true);
  // The end line caps the throw; a compressed field leaves less room to get open (§6.12).
  const air = Math.min(
    airYards(route, dropback.trueSep, rng, balance),
    maxAir(qb, throwCtx),
    endLineAir(state.ballOn10, balance),
  );
  const squeeze = balance.goalLine.sepPen * fieldCompression(state.ballOn10, balance);
  const at = airTime(air, ballSpeed(qb, throwCtx), balance);
  const defenderSlot = run.defenderId ? (slotOf(defense, run.defenderId) as DefSlot) : null;
  const defender = defenderSlot ? defense[defenderSlot]! : null;
  const closer =
    run.coverage === 'ZONE' && defender && defenderSlot
      ? effOf(throwCtx, defender, defenderSlot, false)('PRC')
      : null;
  const spread = balance.sep.catchSpread;
  const sepCatch =
    sepAtCatch({
      sepThrow: dropback.trueSep,
      airTime: at,
      routeClass: route.class,
      coverage: run.coverage,
      manChange: separationAt(run, dropback.t + at) - separationAt(run, dropback.t),
      closer,
      thp: q0('THP'),
      onRun: dropback.onRun,
      balance,
    }) +
    // How the coverage and the ball meet at the catch point varies more than the route alone shows
    // (T1-10c); no draw when the spread is 0.
    (spread > 0 ? rng.normal(0, spread) : 0) -
    squeeze;
  const q = ballQuality({
    ...throwCtx,
    qb,
    receiver,
    air,
    hurried: dropback.hurried,
    onRun: dropback.onRun,
    ...(input.offenseTeam.chemistry ? { chemistry: withQb(receiver.id) } : {}),
  });
  const catchResult = resolveCatch({
    ...base,
    mods: collectFor(
      { involved: [receiver.id, ...(defender ? [defender.id] : [])], facts },
      'CATCH',
    ),
    q,
    sepCatch,
    receiver,
    receiverSlot: run.slot,
    defender,
    defenderSlot,
  });
  const detail = { rush, coverage, dropback, ...pa, air, q, sepCatch, catchResult };

  if (catchResult === 'INT') {
    const outcome: PlayOutcome = {
      type: 'TURNOVER',
      kind: 'INTERCEPTION',
      at10: state.ballOn10 + Math.round(air * TENTHS),
      // RETURN abilities of the interceptor (T7-06: Pick-Six) add yards to the return.
      return10: Math.round(
        Math.max(
          0,
          rng.exponential(balance.pass.intReturnMean) +
            (defender
              ? yardsBonus(collectFor({ involved: [defender.id], facts }, 'RETURN'), 'INT_RETURN', defender.id)
              : 0),
        ) * TENTHS,
      ),
      seconds: secs(T.incomplete),
    };
    return { outcome, type: 'INTERCEPTION', yards: 0, qbHit: false, detail };
  }
  if (catchResult !== 'COMPLETE') return incomplete('INCOMPLETE', detail);

  const passTacklers = tacklers(run, input, defense);
  const yac = yacChain({
    ...base,
    mods: collectFor(
      {
        involved: [receiver.id, ...passTacklers.map((t) => t.player.id)],
        facts: { ...facts, ...lastTackler(passTacklers) },
      },
      'YAC',
      'CONTACT',
    ),
    carrier: receiver,
    carrierSlot: run.slot,
    sepCatch,
    q,
    route,
    tacklers: passTacklers,
    ...(toGo !== undefined && air < toGo ? { stickShort: true } : {}),
  });
  return completed(route, air, at, yac, { ...detail, yac });

  /** A completed pass: the gain, out of bounds near the sideline, the clock. */
  function completed(
    route: Route,
    air: number,
    at: number,
    yac: YacResult,
    detail: PassResult['detail'],
  ): PassResult {
    const gain = air + yac.yards;
    const yards10 = Math.min(Math.round(gain * TENTHS), GOAL10 - state.ballOn10);
    if (yac.fumble?.defenseRecovers) {
      // Fumble after the catch, recovered by the defense (§7.7).
      const at10 = state.ballOn10 + yards10;
      const outcome: PlayOutcome = {
        type: 'TURNOVER',
        kind: 'FUMBLE',
        at10,
        return10: yac.fumble.touchdown ? at10 : Math.round(yac.fumble.returnYards * TENTHS),
        seconds: Math.max(1, Math.round(T.complete + at + T.yacK * Math.max(0, yac.yards))),
      };
      return { outcome, type: 'FUMBLE', yards: Math.round(yards10 / TENTHS), qbHit: false, detail };
    }
    const twoMinute = (state.period === 2 || state.period >= 4) && state.clock <= 120;
    const touchdown = yards10 >= GOAL10 - state.ballOn10;
    const outOfBounds =
      route.sideline &&
      !touchdown &&
      !yac.fumble &&
      rng.chance(twoMinute ? balance.yac.sidelineOobTwoMin : balance.yac.sidelineOob);
    const seconds = Math.max(1, Math.round(T.complete + at + T.yacK * yac.yards));
    return {
      outcome: { type: 'SCRIMMAGE', yards10, seconds, outOfBounds },
      type: 'COMPLETE',
      yards: Math.round(yards10 / TENTHS),
      qbHit: false,
      detail,
    };
  }
}

/** What a pressured dropback ended in (T1-10c analysis). */
export type PressureResult =
  'POCKET_THROW' | 'HURRIED_THROW' | 'ESCAPE' | 'THROW_AWAY' | 'SACK' | 'HIT_THROW';

/**
 * Pass analysis for statistics and calibration (docs/03 §13.4: average separation, pressure rate).
 * @see docs/calibration/T1-10c.md
 */
export interface PassAnalysis {
  /** Separation when the ball arrived (thrown balls only). */
  readonly sepCatch?: number;
  readonly pressured: boolean;
  readonly pressureResult?: PressureResult;
  /** Where an interception came from: a wild throw or a contested ball. */
  readonly intSource?:
    'WILD' | 'CONTESTED'; /** How many defenders bit on the fake (play-action only, T1-11). */
  readonly paBites?: number;
  /** The catch decision (thrown balls), air yards and yards after the catch (T1-21 statistics). */
  readonly catchResult?: CatchResult;
  readonly air?: number;
  readonly yac?: number;
  /** The route of the target (thrown balls, not screens; T2-14, ability A/B). */
  readonly targetRoute?: string;
  /** Blockers, nearby defenders and the free ones (screens thrown, T1-11). */
  readonly screen?: {
    readonly blockers: number;
    readonly near: number;
    readonly unblocked: number;
  };
}

/** The target's route, from its covered run (screens have none). */
function targetRouteOf(r: PassResult): { targetRoute?: string } {
  const d = r.detail.dropback;
  if (d.kind !== 'THROW' && d.kind !== 'SCREEN') return {};
  const run = r.detail.coverage.runs.find((x) => x.slot === d.target);
  return run ? { targetRoute: run.routeId } : {};
}

/** The analysis of one pass play. */
export function passAnalysis(r: PassResult, balance: PassInput['balance']): PassAnalysis {
  const d = r.detail.dropback;
  let pressureResult: PressureResult | undefined;
  if (d.pressured) {
    if (d.kind === 'THROW' || d.kind === 'SCREEN')
      pressureResult =
        d.kind === 'THROW' && d.onRun ? 'ESCAPE' : d.hurried ? 'HURRIED_THROW' : 'POCKET_THROW';
    else if (d.kind === 'SCRAMBLE') pressureResult = 'ESCAPE';
    else pressureResult = d.kind;
  }
  return {
    ...(r.detail.sepCatch !== undefined ? { sepCatch: r.detail.sepCatch } : {}),
    pressured: d.pressured,
    ...(pressureResult ? { pressureResult } : {}),
    ...(r.detail.catchResult ? { catchResult: r.detail.catchResult } : {}),
    ...(r.detail.air !== undefined ? { air: r.detail.air } : {}),
    ...(r.detail.yac ? { yac: r.detail.yac.yards } : {}),
    ...targetRouteOf(r),
    ...(r.detail.paBites ? { paBites: r.detail.paBites.length } : {}),
    ...(r.detail.screen
      ? {
          screen: {
            blockers: r.detail.screen.blockers.length,
            near: r.detail.screen.near.length,
            unblocked: r.detail.screen.unblocked.length,
          },
        }
      : {}),
    ...(r.type === 'INTERCEPTION'
      ? {
          intSource: r.detail.q! < balance.catch.wildQ ? ('WILD' as const) : ('CONTESTED' as const),
        }
      : {}),
  };
}
