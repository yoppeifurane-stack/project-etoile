/**
 * The eight MVP penalties: pre-snap fouls (false start, offside, delay of game) before a run or
 * pass, live-ball fouls found in what happened on the play (holding, pass interference,
 * roughing the passer), and the choice to accept or decline (§9.3).
 * @see docs/03_football_engine.md §9
 */
import type {
  BalanceConfig,
  ContentPack,
  DefCall,
  DefSlot,
  EpTable,
  OffPlay,
  OffSlot,
  RuleSet,
} from '@etoile/content';
import { addAbilityLogits, collectModifiers } from '../../abilities/apply.ts';
import { NO_ABILITIES, type ModifierProvider } from '../../abilities/hooks.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import { log, logit } from '../../rng/dmath.ts';
import type { Rng } from '../../rng/index.ts';
import { advanceState } from '../../state/advance.ts';
import { TENTHS, opp, type GameState, type TeamSide } from '../../state/game-state.ts';
import type { PenaltyOutcome, PlayOutcome } from '../../state/outcome.ts';
import { stateValue } from '../../situation/ep.ts';
import { defenseSlots, lineup, offenseSlots, type Lineup } from '../../team/lineup.ts';
import {
  SLOT_POSITION,
  type PlayerId,
  type PlayerSnapshot,
  type Slot,
  type TeamSnapshot,
} from '../../team/types.ts';
import type { ResolveContext } from '../pass/man.ts';
import { effOf, type RushSituation } from '../pass/rush.ts';

export type FoulKind =
  | 'FALSE_START'
  | 'OFFSIDE'
  | 'DELAY_OF_GAME'
  | 'OFFENSIVE_HOLDING'
  | 'DEFENSIVE_HOLDING'
  | 'DEFENSIVE_PASS_INTERFERENCE'
  | 'OFFENSIVE_PASS_INTERFERENCE'
  | 'ROUGHING_THE_PASSER';

/** The probability check of each foul (FactorLog check names). */
export const FOUL_CHECK: Readonly<Record<FoulKind, string>> = {
  FALSE_START: 'falseStart',
  OFFSIDE: 'offside',
  DELAY_OF_GAME: 'delayOfGame',
  OFFENSIVE_HOLDING: 'offensiveHolding',
  DEFENSIVE_HOLDING: 'defensiveHolding',
  DEFENSIVE_PASS_INTERFERENCE: 'passInterference',
  OFFENSIVE_PASS_INTERFERENCE: 'offensivePassInterference',
  ROUGHING_THE_PASSER: 'roughingThePasser',
};

export interface Foul {
  readonly kind: FoulKind;
  readonly by: 'OFFENSE' | 'DEFENSE';
  /** Who committed it (null: the team, e.g. delay of game). */
  readonly playerId: PlayerId | null;
  /** The enforcement (without the play's seconds). */
  readonly outcome: PenaltyOutcome;
}

/** Context of the foul checks: who is at home, the settings multiplier and the PENALTY hook. */
export interface FoulContext extends ResolveContext {
  /** Settings: penalty frequency multiplier (1 = standard). */
  readonly penaltyRate: number;
  readonly flog?: FactorLog;
  /** The coaches' discipline (docs/03 §11.7, T4-11); missing = 50 (no effect). */
  readonly coachDiscipline?: { readonly offense: number; readonly defense: number };
}

/** The coach's discipline above 50 cuts the team's fouls: × (1 − max × (d − 50) / 50). */
function coachLogit(ctx: FoulContext, offense: boolean): number {
  const d = ctx.coachDiscipline ? (offense ? ctx.coachDiscipline.offense : ctx.coachDiscipline.defense) : 50;
  if (d <= 50) return 0;
  return log(1 - ctx.balance.penalty.coachDisciplineMax * Math.min(1, (d - 50) / 50));
}

/** Both coaches' discipline for the foul checks (T4-11). */
export const disciplineOf = (offense: TeamSnapshot, defense: TeamSnapshot) => ({
  offense: offense.coach?.discipline ?? 50,
  defense: defense.coach?.discipline ?? 50,
});

const slotOf = (l: Lineup, id: PlayerId): Slot | undefined =>
  (Object.entries(l).find(([, p]) => p?.id === id)?.[0] as Slot | undefined) ?? undefined;

/**
 * One foul check: logit(base) − disciplineK × (DSC − 70) (the player's) + extra factors +
 * ln(penaltyRate) + PENALTY abilities. One draw. @see docs/03 §9.2
 */
function check(
  ctx: FoulContext,
  kind: FoulKind,
  base: number,
  who: { readonly player: PlayerSnapshot; readonly slot: Slot; readonly offense: boolean } | null,
  extra: readonly [string, number][] = [],
): boolean {
  if (ctx.penaltyRate <= 0) return false; // penalties switched off in the settings
  const name = FOUL_CHECK[kind];
  const P = ctx.balance.penalty;
  let p = Prob.logit(name, logit(base));
  if (who) {
    const dsc = effOf(ctx, who.player, who.slot, who.offense)('DSC');
    p = p.add(`${name}.discipline`, -P.disciplineK * (dsc - 70));
  }
  for (const [k, v] of extra) p = p.add(`${name}.${k}`, v);
  // A team foul (delay of game) is the offense's.
  const coach = coachLogit(ctx, who ? who.offense : true);
  if (coach !== 0) p = p.add(`${name}.coach`, coach);
  if (ctx.penaltyRate !== 1) p = p.add(`${name}.rate`, log(ctx.penaltyRate));
  // Only the fouling player's own PENALTY abilities count (T7-06: RED_PENALTY); a team foul has none.
  p = addAbilityLogits(p, ctx.mods, name, ctx.balance, who ? [who.player.id] : []);
  if (ctx.flog) p.record(ctx.flog);
  return ctx.rng.next() < p.value;
}

const penaltyOf = (
  by: 'OFFENSE' | 'DEFENSE',
  yards: number,
  more: Partial<PenaltyOutcome> = {},
): PenaltyOutcome => ({ type: 'PENALTY', by, yards10: yards * TENTHS, ...more });

export interface PreSnapInput {
  readonly offenseTeam: TeamSnapshot;
  readonly defenseTeam: TeamSnapshot;
  readonly play: OffPlay;
  readonly call: DefCall;
  readonly content: ContentPack;
  readonly state: GameState;
  readonly balance: BalanceConfig;
  readonly rules: RuleSet;
  readonly rng: Rng;
  readonly situation: RushSituation;
  readonly abilities?: ModifierProvider;
  readonly penaltyRate?: number;
  readonly flog?: FactorLog;
}

/**
 * Pre-snap fouls before a run or pass (§9.1): false start (linemen and inline tight ends, slot
 * order; + `penalty.crowd` for the away offense), offside (defensive linemen; + hard count:
 * hardCountK × (QB AWR − 70)), delay of game (the team). The first one ends the play (dead ball).
 */
export function preSnapFoul(input: PreSnapInput): Foul | null {
  const { play, call, content, balance, rules } = input;
  const formation = content.formations.find((f) => f.id === play.formation)!;
  const front = content.fronts.find((f) => f.id === call.front)!;
  const offense = lineup(input.offenseTeam, offenseSlots(formation, play.personnel));
  const defense = lineup(input.defenseTeam, defenseSlots(front));
  const alignment = formation.variants[play.personnel]!;
  const provider = input.abilities ?? NO_ABILITIES;
  const ctx: FoulContext = {
    balance,
    rng: input.rng,
    situation: input.situation,
    mods: collectModifiers(provider, { hook: 'PENALTY', state: input.state }, input.rng),
    penaltyRate: input.penaltyRate ?? 1,
    ...(input.flog ? { flog: input.flog } : {}),
    coachDiscipline: disciplineOf(input.offenseTeam, input.defenseTeam),
  };
  const P = balance.penalty;
  const Y = rules.penalties;
  const away = !input.situation.neutral && !input.situation.offenseHome;
  const order = Object.keys(SLOT_POSITION) as Slot[];
  for (const slot of order) {
    const p = offense[slot];
    const a = alignment[slot as OffSlot];
    if (!p || (a !== 'OL' && a !== 'INLINE_L' && a !== 'INLINE_R')) continue;
    const extra: [string, number][] = away ? [['crowd', P.crowd]] : [];
    if (check(ctx, 'FALSE_START', P.falseStart, { player: p, slot, offense: true }, extra))
      return {
        kind: 'FALSE_START',
        by: 'OFFENSE',
        playerId: p.id,
        outcome: penaltyOf('OFFENSE', Y.falseStart),
      };
  }
  const awr = effOf(ctx, offense.QB!, 'QB', true)('AWR');
  for (const s of front.slots) {
    if (s.position !== 'DE' && s.position !== 'DT') continue;
    const p = defense[s.slot as DefSlot];
    if (!p) continue;
    if (
      check(ctx, 'OFFSIDE', P.offside, { player: p, slot: s.slot, offense: false }, [
        ['hardCount', P.hardCountK * (awr - 70)],
      ])
    )
      return {
        kind: 'OFFSIDE',
        by: 'DEFENSE',
        playerId: p.id,
        outcome: penaltyOf('DEFENSE', Y.offside),
      };
  }
  if (check(ctx, 'DELAY_OF_GAME', P.delayOfGame, null))
    return {
      kind: 'DELAY_OF_GAME',
      by: 'OFFENSE',
      playerId: null,
      outcome: penaltyOf('OFFENSE', Y.delayOfGame),
    };
  return null;
}

/** What happened on a pass play that live-ball fouls look at. */
export interface PassFoulScene {
  readonly offense: Lineup;
  readonly defense: Lineup;
  /** Rushers with their blockers and win times (T1-06). */
  readonly rushers: readonly {
    readonly playerId: PlayerId;
    readonly blockers: readonly PlayerId[];
    readonly winTime: number | null;
  }[];
  /** Route runners in man coverage: who covers, release, separation at the ready time. */
  readonly runs: readonly {
    readonly receiverId: PlayerId;
    readonly defenderId: PlayerId | null;
    readonly coverage: 'MAN' | 'ZONE' | 'OPEN';
    readonly release: 'WIN' | 'LOSS' | null;
    readonly sepReady: number;
  }[];
  /** The first rusher to reach the quarterback. */
  readonly pressurer: PlayerId;
  /** The quarterback was hit as he threw, or threw hurried. */
  readonly hitOrHurried: boolean;
  /** A thrown ball (not screens or throw-aways). */
  readonly thrown?: {
    readonly receiverId: PlayerId;
    readonly defenderId: PlayerId | null;
    readonly deep: boolean;
    readonly sepCatch: number;
    /** Air yards (the DPI spot). */
    readonly air: number;
  };
  readonly ballOn10: number;
}

const who = (l: Lineup, id: PlayerId | null, offense: boolean) => {
  if (!id) return null;
  const slot = slotOf(l, id);
  return slot ? { player: l[slot]!, slot, offense } : null;
};

/**
 * Live-ball fouls on a pass play (§9.1–9.2), drawn in this order: offensive holding per blocked
 * rusher (holdingLostBadly when the rusher won in under lostBadlyTime s), defensive holding per
 * man defender who lost the release or gave up holdSep, DPI on a deep throw with separation
 * 0 … dpiSepMax, OPI on a contested catch, roughing the passer when hit or hurried.
 */
export function passFouls(ctx: FoulContext, scene: PassFoulScene, rules: RuleSet): Foul[] {
  const P = ctx.balance.penalty;
  const Y = rules.penalties;
  const out: Foul[] = [];
  for (const r of scene.rushers) {
    const blocker = who(scene.offense, r.blockers[0] ?? null, true);
    if (!blocker) continue;
    const bad = r.winTime !== null && r.winTime < P.lostBadlyTime;
    if (check(ctx, 'OFFENSIVE_HOLDING', bad ? P.holdingLostBadly : P.holdingBase, blocker))
      out.push({
        kind: 'OFFENSIVE_HOLDING',
        by: 'OFFENSE',
        playerId: blocker.player.id,
        outcome: penaltyOf('OFFENSE', Y.offensiveHolding),
      });
  }
  for (const run of scene.runs) {
    if (run.coverage !== 'MAN') continue;
    if (run.release !== 'WIN' && run.sepReady < P.holdSep) continue;
    const d = who(scene.defense, run.defenderId, false);
    if (d && check(ctx, 'DEFENSIVE_HOLDING', P.defensiveHolding, d))
      out.push({
        kind: 'DEFENSIVE_HOLDING',
        by: 'DEFENSE',
        playerId: d.player.id,
        outcome: penaltyOf('DEFENSE', Y.defensiveHolding, { autoFirstDown: true }),
      });
  }
  const t = scene.thrown;
  if (t) {
    const d = who(scene.defense, t.defenderId, false);
    if (
      d &&
      t.deep &&
      t.sepCatch >= 0 &&
      t.sepCatch <= P.dpiSepMax &&
      check(ctx, 'DEFENSIVE_PASS_INTERFERENCE', P.dpi, d)
    ) {
      const spot10 = scene.ballOn10 + Math.round(t.air * TENTHS);
      out.push({
        kind: 'DEFENSIVE_PASS_INTERFERENCE',
        by: 'DEFENSE',
        playerId: d.player.id,
        outcome: penaltyOf('DEFENSE', 0, {
          yards10: spot10 - scene.ballOn10,
          spot10,
          autoFirstDown: true,
        }),
      });
    }
    const w = who(scene.offense, t.receiverId, true);
    if (
      w &&
      d &&
      t.sepCatch < ctx.balance.catch.contestSep &&
      check(ctx, 'OFFENSIVE_PASS_INTERFERENCE', P.opi, w)
    )
      out.push({
        kind: 'OFFENSIVE_PASS_INTERFERENCE',
        by: 'OFFENSE',
        playerId: w.player.id,
        outcome: penaltyOf('OFFENSE', Y.offensivePassInterference),
      });
  }
  if (scene.hitOrHurried) {
    const d = who(scene.defense, scene.pressurer, false);
    if (d && check(ctx, 'ROUGHING_THE_PASSER', P.roughing, d))
      out.push({
        kind: 'ROUGHING_THE_PASSER',
        by: 'DEFENSE',
        playerId: d.player.id,
        outcome: penaltyOf('DEFENSE', Y.roughingThePasser, { autoFirstDown: true }),
      });
  }
  return out;
}

/**
 * Live-ball fouls on a run (§9.2): offensive holding per block, holdingLostBadly when the block
 * was lost within one gap of the point of attack, else holdingBase.
 */
export function runFouls(
  ctx: FoulContext,
  scene: {
    readonly offense: Lineup;
    readonly poa: number;
    readonly blocks: readonly {
      readonly blockers: readonly OffSlot[];
      readonly pos: number;
      readonly won: boolean;
    }[];
  },
  rules: RuleSet,
): Foul[] {
  const P = ctx.balance.penalty;
  const out: Foul[] = [];
  for (const b of scene.blocks) {
    const slot = b.blockers[0]!;
    const player = scene.offense[slot];
    if (!player) continue;
    const bad = !b.won && Math.abs(b.pos - scene.poa) <= 1;
    if (
      check(ctx, 'OFFENSIVE_HOLDING', bad ? P.holdingLostBadly : P.holdingBase, {
        player,
        slot,
        offense: true,
      })
    )
      out.push({
        kind: 'OFFENSIVE_HOLDING',
        by: 'OFFENSE',
        playerId: player.id,
        outcome: penaltyOf('OFFENSE', rules.penalties.offensiveHolding),
      });
  }
  return out;
}

export type Enforcement =
  | { readonly kind: 'PLAY' }
  | { readonly kind: 'ACCEPTED'; readonly foul: Foul }
  | { readonly kind: 'OFFSETTING' };

/**
 * What stands (§9.3): fouls by both teams offset (the down is replayed); otherwise the team
 * fouled against takes its best foul if the state after it is worth more to it than the state
 * after the play (score margin + simplified expected points, §11.6).
 */
export function enforce(
  gs: GameState,
  play: PlayOutcome,
  fouls: readonly Foul[],
  rules: RuleSet,
  balance: BalanceConfig,
  table?: EpTable,
): Enforcement {
  if (fouls.length === 0) return { kind: 'PLAY' };
  const byOffense = fouls.some((f) => f.by === 'OFFENSE');
  const byDefense = fouls.some((f) => f.by === 'DEFENSE');
  if (byOffense && byDefense) return { kind: 'OFFSETTING' };
  const victim: TeamSide = byOffense ? opp(gs.possession) : gs.possession;
  const worth = (o: PlayOutcome) => stateValue(advanceState(gs, o, rules), victim, balance, table);
  let best: Foul | null = null;
  let bestValue = -Infinity;
  for (const f of fouls) {
    const v = worth(f.outcome);
    if (v > bestValue) [best, bestValue] = [f, v];
  }
  return best && bestValue > worth(play) ? { kind: 'ACCEPTED', foul: best } : { kind: 'PLAY' };
}
