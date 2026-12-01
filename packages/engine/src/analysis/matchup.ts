/**
 * Matchup measurement (T1-10): one pass concept against one defensive call, many snaps from a
 * fixed situation, summarised by EPA per play (T1-25, with `rules`: the worth of the state after
 * the play minus before, by stateValue and the EP table), yards per play and success rate.
 * @see docs/05_balance.md §5, docs/03_football_engine.md §6.11
 */
import type { BalanceConfig, ContentPack, EpTable, RuleSet } from '@etoile/content';
import type { ModifierProvider } from '../abilities/hooks.ts';
import { stateValue } from '../situation/ep.ts';
import { advanceState } from '../state/advance.ts';
import type { PlayOutcome } from '../state/outcome.ts';
import { createRng } from '../rng/index.ts';
import { passAnalysis, resolvePass } from '../resolve/pass/pass.ts';
import { hotRouteFor, readDefense } from '../resolve/presnap/presnap.ts';
import { resolveRun, runAnalysis } from '../resolve/run/run.ts';
import { addRunAnalysis, emptyRunDiagnostics, type RunDiagnostics } from './run-diagnostics.ts';
import { addPassAnalysis, emptyPassDiagnostics, type PassDiagnostics } from './pass-diagnostics.ts';
import type { GameState } from '../state/game-state.ts';
import type { TeamSnapshot } from '../team/types.ts';

export interface MatchupInput {
  readonly content: ContentPack;
  readonly balance: BalanceConfig;
  readonly offense: TeamSnapshot;
  readonly defense: TeamSnapshot;
  readonly playId: string;
  readonly callId: string;
  /** Snaps to simulate. */
  readonly n: number;
  readonly seed: bigint;
  /** The situation (default: 1st & 10 on the own 25, 1st quarter). */
  readonly state: GameState;
  /** With the rules, EPA per play is measured (T1-25); with the table, by the measured EP. */
  readonly rules?: RuleSet;
  readonly epTable?: EpTable;
  /** Abilities of the players (T2-06; for the A/B tests of T2-10). Default: none. */
  readonly abilities?: ModifierProvider;
}

/** EPA of one play to the offense: the worth after minus before (§11.6). */
function epa(input: MatchupInput, outcome: PlayOutcome): number {
  const { state, rules, balance, epTable } = input;
  if (!rules) return 0;
  const side = state.possession;
  return (
    stateValue(advanceState(state, outcome, rules), side, balance, epTable) -
    stateValue(state, side, balance, epTable)
  );
}

export interface MatchupStats {
  readonly playId: string;
  readonly callId: string;
  readonly n: number;
  readonly yardsPerPlay: number;
  /** Expected points added per play (only with `rules`). */
  readonly epaPerPlay?: number;
  /** Success: 40% of the distance on 1st down, 60% on 2nd, all of it on 3rd and 4th. */
  readonly successRate: number;
  readonly completionRate: number;
  readonly sackRate: number;
  readonly interceptionRate: number;
  /** Separation, pressure and interception analysis (T1-10c). */
  readonly diagnostics: PassDiagnostics;
}

/**
 * Simulates `n` snaps of one pass play against one call (each snap its own rng stream from the
 * seed, so pairs are comparable). @see docs/05 §5
 */
export function passMatchup(input: MatchupInput): MatchupStats {
  const play = input.content.offPlays.find((p) => p.id === input.playId);
  const call = input.content.defCalls.find((c) => c.id === input.callId);
  if (!play || play.kind !== 'PASS') throw new Error(`${input.playId} is not a pass play`);
  if (!call) throw new Error(`unknown defensive call ${input.callId}`);
  const need = { 1: 0.4, 2: 0.6, 3: 1, 4: 1 }[input.state.down];
  let yards = 0;
  let points = 0;
  let success = 0;
  let attempts = 0;
  let completions = 0;
  let sacks = 0;
  let ints = 0;
  const diagnostics = emptyPassDiagnostics();
  const situation = { offenseHome: false, clutch: false, neutral: true };
  for (let i = 0; i < input.n; i++) {
    const rng = createRng(input.seed, `matchup-${i}`);
    // Blitz read and hot route (§5.5, T1-16); no disguise and no audible (the cell keeps its play).
    const read =
      call.blitz !== undefined
        ? readDefense({
            offenseTeam: input.offense,
            play,
            call,
            content: input.content,
            state: input.state,
            balance: input.balance,
            rng,
            situation,
            disguised: false,
          })
        : null;
    const hot = read?.blitzRead ? hotRouteFor(play, call, input.content.routes) : null;
    const r = resolvePass({
      offenseTeam: input.offense,
      defenseTeam: input.defense,
      play,
      call,
      content: input.content,
      state: input.state,
      balance: input.balance,
      rng,
      situation,
      ...(hot ? { hotRoute: hot } : {}),
      ...(input.abilities ? { abilities: input.abilities } : {}),
    });
    yards += r.yards;
    points += epa(input, r.outcome);
    addPassAnalysis(diagnostics, passAnalysis(r, input.balance));
    if (
      r.type !== 'INTERCEPTION' &&
      r.type !== 'FUMBLE' &&
      r.yards * 10 >= need * input.state.distance10
    )
      success++;
    if (r.type === 'COMPLETE' || r.type === 'INCOMPLETE' || r.type === 'INTERCEPTION') attempts++;
    if (r.type === 'COMPLETE') completions++;
    if (r.type === 'SACK' || (r.type === 'FUMBLE' && r.detail.dropback.kind === 'SACK')) sacks++;
    if (r.type === 'INTERCEPTION') ints++;
  }
  return {
    playId: input.playId,
    callId: input.callId,
    n: input.n,
    yardsPerPlay: yards / input.n,
    ...(input.rules ? { epaPerPlay: points / input.n } : {}),
    successRate: success / input.n,
    completionRate: attempts ? completions / attempts : 0,
    sackRate: sacks / input.n,
    interceptionRate: attempts ? ints / attempts : 0,
    diagnostics,
  };
}

export interface RunMatchupStats {
  readonly playId: string;
  readonly callId: string;
  readonly n: number;
  readonly yardsPerPlay: number;
  /** Expected points added per play (only with `rules`). */
  readonly epaPerPlay?: number;
  readonly successRate: number;
  /** Share of runs of 10+ yards. */
  readonly tenPlusRate: number;
  readonly diagnostics: RunDiagnostics;
}

/** Like passMatchup, for one run play against one call (T1-13). @see docs/05 §5, docs/03 §6.11 */
export function runMatchup(input: MatchupInput): RunMatchupStats {
  const play = input.content.offPlays.find((p) => p.id === input.playId);
  const call = input.content.defCalls.find((c) => c.id === input.callId);
  if (!play || play.kind !== 'RUN') throw new Error(`${input.playId} is not a run play`);
  if (!call) throw new Error(`unknown defensive call ${input.callId}`);
  const need = { 1: 0.4, 2: 0.6, 3: 1, 4: 1 }[input.state.down];
  let yards = 0;
  let points = 0;
  let success = 0;
  let ten = 0;
  const diagnostics = emptyRunDiagnostics();
  for (let i = 0; i < input.n; i++) {
    const r = resolveRun({
      offenseTeam: input.offense,
      defenseTeam: input.defense,
      play,
      call,
      content: input.content,
      state: input.state,
      balance: input.balance,
      rng: createRng(input.seed, `run-matchup-${i}`),
      situation: { offenseHome: false, clutch: false, neutral: true },
      ...(input.abilities ? { abilities: input.abilities } : {}),
    });
    yards += r.yards;
    points += epa(input, r.outcome);
    if (r.yards >= 10) ten++;
    addRunAnalysis(diagnostics, runAnalysis(r));
    if (r.type !== 'FUMBLE' && r.yards * 10 >= need * input.state.distance10) success++;
  }
  return {
    playId: input.playId,
    callId: input.callId,
    n: input.n,
    yardsPerPlay: yards / input.n,
    ...(input.rules ? { epaPerPlay: points / input.n } : {}),
    successRate: success / input.n,
    tenPlusRate: ten / input.n,
    diagnostics,
  };
}
