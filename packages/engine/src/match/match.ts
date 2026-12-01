/**
 * The match entry points: createMatch (step by step) and simulateMatch (all at once).
 * One step = one snap or kick: tempo and call → time before the snap → resolution → afterPlay
 * → record and text. Calls come from the coach AI (coach/), plays from the resolvers (resolve/).
 * @see docs/03_football_engine.md §1.1–1.3, §5.1
 */
import {
  NO_ABILITIES,
  collectModifiers,
  triggersOf,
  type AbilityTrigger,
  type ActiveModifier,
  type HookId,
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
import { checkCommentary, playText } from './commentary.ts';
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
import { DEFAULT_COACH, DEFAULT_OFFENSE_PLAN } from '../team/types.ts';
import type { DefCall, OffPlay, OffSlot } from '@etoile/content';
import { resolvePlay, type Resolved } from './resolved.ts';
import {
  callKind,
  chooseTempo,
  kickoffStrategy,
  timeoutCall,
  type CallKind,
} from '../coach/management.ts';
import type {
  MatchResult,
  MatchSetup,
  MatchSim,
  PlayKind,
  PenaltyRecord,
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
  return {
    no: before.playNo + 1,
    period: before.period,
    clock: before.clock,
    offense: before.possession,
    down: before.down,
    distance: Math.ceil(before.distance10 / TENTHS),
    ballOn: Math.round(before.ballOn10 / TENTHS),
    kind,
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

function checksum(plays: readonly PlayRecord[], gs: GameState): string {
  const facts = plays.map(({ text: _text, ...p }) => JSON.stringify(p));
  return formatSeed(hash64('match', gs.result ?? '-', JSON.stringify(gs.score), ...facts));
}

/**
 * Prepares a match; `step()` plays one snap or kick.
 * @see docs/03 §1.1, §5.1
 */
export function createMatch(setup: MatchSetup): MatchSim {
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
  const team = (side: TeamSide) => (side === 'HOME' ? setup.home : setup.away);
  /** Each offense's memory of this match (coach AI, §11.4). */
  const memories = { HOME: emptyOffenseMemory(), AWAY: emptyOffenseMemory() };
  /** Each defense's memory of the other offense (§11.4). */
  const defenseMemories = { HOME: emptyDefenseMemory(), AWAY: emptyDefenseMemory() };
  const provider = setup.abilities ?? NO_ABILITIES;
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
      offenseTeam: state.possession === 'HOME' ? setup.home : setup.away,
      defenseTeam: state.possession === 'HOME' ? setup.away : setup.home,
      content: setup.content,
      state,
      balance: setup.balance,
      rng: sim,
      situation: {
        offenseHome: state.possession === 'HOME',
        clutch: isClutch(state, setup.balance),
        ...(setup.options.neutralSite ? { neutral: true } : {}),
      },
      abilities: provider,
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
    const e = enforce(state, played.outcome, fouls, setup.rules, setup.balance);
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
    const offense = state.possession === 'HOME' ? setup.home : setup.away;
    const memory = memories[state.possession];
    const play = callOffense({
      state,
      team: offense,
      content: setup.content,
      balance: setup.balance,
      rng: sim,
      memory,
      ...(hailMary ? { onlyFamily: 'DEEP_SHOT' as const } : {}),
    });
    const defending = state.possession === 'HOME' ? 'AWAY' : 'HOME';
    const d = callDefense({
      state,
      team: defending === 'HOME' ? setup.home : setup.away,
      visible: { personnel: play.personnel, formation: play.formation },
      content: setup.content,
      balance: setup.balance,
      rng: sim,
      memory: defenseMemories[defending],
    });
    const called = { play, call: d.call };
    rememberDefense(memory, called.call);
    const kind = play.kind as 'RUN' | 'PASS';
    const foul = preSnap(state, called.play, called.call);
    if (foul) return { ...foul, kind };
    const read = readDefense({
      ...snap(state),
      play: called.play,
      call: called.call,
      disguised: d.disguised,
      defPlaycalling: ((defending === 'HOME' ? setup.home : setup.away).coach ?? DEFAULT_COACH)
        .defPlaycalling,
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
        ? passPlay(state, read.play, called.call, read.hotRoute)
        : runPlay(state, read.play, called.call);
    return {
      ...res,
      presnap,
      kind: read.play.kind,
      family: read.play.family,
      personnel: read.play.personnel,
    };
  }

  function passPlay(
    state: GameState,
    play: OffPlay,
    call: DefCall,
    hotRoute: OffSlot | null,
  ): Resolved {
    const r = resolvePass({
      ...snap(state),
      play,
      call,
      runSetup: runSetupRate(runsOf(plays, state.possession), setup.balance),
      aggression: AGGRESSION[(snap(state).offenseTeam.plan ?? DEFAULT_OFFENSE_PLAN).aggression],
      penalties: { rules: setup.rules, rate: penaltyRate() },
      ...(hotRoute ? { hotRoute } : {}),
    });
    const type: ResultType =
      r.type === 'SCRAMBLE' ? (r.yards < 0 ? 'RUN_LOSS' : 'RUN') : PASS_RESULT[r.type];
    return settle(
      state,
      {
        outcome: r.outcome,
        type,
        yards: r.yards,
        ...(r.qbHit ? { qbHit: true } : {}),
        pass: passAnalysis(r, setup.balance),
      },
      r.fouls,
    );
  }

  /** A run play (§7, T1-13). */
  function runPlay(state: GameState, play: OffPlay, call: DefCall): Resolved {
    const r = resolveRun({
      ...snap(state),
      play,
      call,
      penalties: { rules: setup.rules, rate: penaltyRate() },
    });
    return settle(
      state,
      { outcome: r.outcome, type: r.type, yards: r.yards, run: runAnalysis(r) },
      r.fouls,
    );
  }

  /** Kicks (§8, T1-14); the kicking team has the ball. */
  function kickPlay(kind: PlayKind, state: GameState): Resolved {
    const input: KickInput = {
      kicking: state.possession === 'HOME' ? setup.home : setup.away,
      receiving: state.possession === 'HOME' ? setup.away : setup.home,
      state,
      balance: setup.balance,
      rules: setup.rules,
      rng: sim,
      situation: {
        offenseHome: state.possession === 'HOME',
        clutch: isClutch(state, setup.balance),
        ...(setup.options.neutralSite ? { neutral: true } : {}),
      },
      abilities: provider,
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
    return { outcome: r.outcome, type: r.type, yards: r.yards, kick: r.kick };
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
      team: state.possession === 'HOME' ? setup.home : setup.away,
      content: setup.content,
      balance: setup.balance,
      rng: sim,
      memory: memories[state.possession],
    });
    const defending = state.possession === 'HOME' ? 'AWAY' : 'HOME';
    const { call } = callDefense({
      state: scrimmage,
      team: defending === 'HOME' ? setup.home : setup.away,
      visible: { personnel: play.personnel, formation: play.formation },
      content: setup.content,
      balance: setup.balance,
      rng: sim,
      memory: defenseMemories[defending],
    });
    const common = {
      offenseTeam: state.possession === 'HOME' ? setup.home : setup.away,
      defenseTeam: state.possession === 'HOME' ? setup.away : setup.home,
      play,
      call,
      content: setup.content,
      state: scrimmage,
      balance: setup.balance,
      rng: sim,
      situation: {
        offenseHome: state.possession === 'HOME',
        clutch: isClutch(state, setup.balance),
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
    const fire = (hook: HookId) => fired.push(...collectModifiers(provider, { hook, state }, sim));
    if (!started) {
      started = true;
      fire('GAME_START');
    }
    if ((state.period === 3 || state.period === 5) && lastHalf !== state.period) {
      lastHalf = state.period;
      fire('HALF_START');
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
        // A timeout before the next snap stops the clock (§11.5).
        const timeout = timeoutCall(gs, setup.balance);
        if (timeout) gs = callTimeout(gs, timeout);
        const tempo = chooseTempo(gs, team(gs.possession));
        const atSnap = beforeSnap(gs, tempo, m, sim);
        if (atSnap.phase === 'END' || atSnap.period !== gs.period) {
          gs = atSnap; // the period ran out before the snap
          continue;
        }
        const fired = startHooks(atSnap);
        const call: CallKind = callKind({
          state: atSnap,
          offense: team(atSnap.possession),
          defense: team(atSnap.possession === 'HOME' ? 'AWAY' : 'HOME'),
          rules: setup.rules,
          balance: setup.balance,
          rng: sim,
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
            stateValue(next, side, setup.balance) - stateValue(atSnap, side, setup.balance),
          );
        }
        const facts = record(atSnap, next, kind, res, m, triggersOf(fired));
        const play: PlayRecord = { ...facts, text: playText(facts, setup.commentary, talk) };
        plays.push(play);
        gs = next;
        return play;
      }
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
