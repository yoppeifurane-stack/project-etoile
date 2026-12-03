/**
 * Every route runner's separation on one snap, man and zone together.
 * Zone coverages: zone separation for all. Man coverages: man separation with deep help (deep
 * zone defenders) or robber help (underneath zone defenders); a receiver nobody covers in man
 * meets the nearby zone defenders, or is wide open.
 * @see docs/03_football_engine.md §6.4, §6.5
 */
import type {
  Alignment,
  BalanceConfig,
  DefCall,
  DefSlot,
  OffPlay,
  OffSlot,
  RoleTemplate,
  Route,
} from '@etoile/content';
import type { FactorLog } from '../../prob/prob.ts';
import type { Lineup } from '../../team/lineup.ts';
import {
  hasRub,
  manSeparation,
  matchMan,
  routeRunners,
  uncoveredRun,
  type Help,
  type ResolveContext,
  type RouteRun,
} from './man.ts';
import {
  catchCell,
  zoneDefenders,
  zoneLoad,
  zoneQuality,
  zoneSeparation,
  type Cell,
  type ZoneDefender,
  type ZoneTarget,
} from './zone.ts';

export interface CoverageInput extends ResolveContext {
  readonly offense: Lineup;
  readonly defense: Lineup;
  readonly alignment: Readonly<Partial<Record<OffSlot, Alignment>>>;
  readonly play: OffPlay;
  readonly call: DefCall;
  readonly roles: readonly RoleTemplate[];
  readonly routes: readonly Route[];
  /** Defenders who bit on a play-action fake (docs/03 §6.10.1, T1-11). */
  readonly bitten?: readonly DefSlot[];
  /** Yards to the marker on a stick down (docs/03 §6.5.6, T1-24b). */
  readonly toGo?: number;
  readonly flog?: FactorLog;
}

export interface CoveredRun extends RouteRun {
  readonly slot: OffSlot;
  readonly cell: Cell;
  readonly coverage: 'MAN' | 'ZONE' | 'OPEN';
  /** Zone load (zone only, before the cap). */
  readonly load: number | null;
  /** Yards taken off by deep or robber help (man only). */
  readonly help: number;
}

export interface CoverageResult {
  /** Route runners in slot order (screens excluded). */
  readonly runs: readonly CoveredRun[];
  /** Screen routes: resolved by blockers vs nearby defenders (docs/03 §6.10.2, T1-11). */
  readonly screens: readonly OffSlot[];
}

/**
 * Play-action (§6.10.1): a bitten zone defender steps up, so his responsibility for the cells
 * behind him (I and D) drops by `pa.zoneRespLoss`; the short cells stay his.
 */
export function afterBites(
  zones: readonly ZoneDefender[],
  bitten: readonly DefSlot[],
  balance: BalanceConfig,
): ZoneDefender[] {
  const keep = 1 - balance.pa.zoneRespLoss;
  return zones.map((z) => {
    if (!bitten.includes(z.slot)) return z;
    const resp = new Map<Cell, number>();
    for (const [cell, r] of z.resp)
      resp.set(cell, cell.endsWith('-I') || cell.endsWith('-D') ? r * keep : r);
    return { ...z, resp };
  });
}

/** The helper with the biggest resp × quality on the cell, among `kind` defenders. */
function bestHelp(
  defenders: readonly ZoneDefender[],
  kind: ZoneDefender['kind'],
  cell: Cell,
  ctx: ResolveContext,
) {
  let best: Help | null = null;
  for (const d of defenders) {
    if (d.kind !== kind) continue;
    const resp = d.resp.get(cell) ?? 0;
    if (resp <= 0) continue;
    const zq = zoneQuality(d.player, d.slot, ctx);
    if (!best || resp * zq > best.resp * best.zoneQuality) {
      best = { kind: kind === 'DEEP_ZONE' ? 'DEEP' : 'ROBBER', resp, zoneQuality: zq };
    }
  }
  return best;
}

/**
 * Separation of every route runner. Random draws in slot order (per runner: release if pressed,
 * then noise). @see docs/03 §6.4, §6.5
 */
export function resolveCoverage(input: CoverageInput): CoverageResult {
  const { offense, defense, alignment, play, call, balance } = input;
  const routeById = new Map(input.routes.map((r) => [r.id, r]));
  const runners = routeRunners(play, call);
  const routeOf = (slot: OffSlot): Route => {
    const id = play.routes?.[slot]?.route;
    const r = id && routeById.get(id);
    if (!r) throw new Error(`${play.id}: unknown route for ${slot}`);
    return r;
  };
  const screens = runners.filter((s) => routeOf(s).class === 'SCREEN');
  const runnersWithSep = runners.filter((s) => !screens.includes(s));
  const targets: ZoneTarget[] = runnersWithSep.map((slot) => ({
    slot,
    cell: catchCell(alignment[slot] ?? 'MD', routeOf(slot)),
    readyTime: routeOf(slot).readyTime,
    routeClass: routeOf(slot).class,
    ...(offense[slot] ? { playerId: offense[slot]!.id } : {}),
  }));
  const bitten = input.bitten ?? [];
  const zones = afterBites(zoneDefenders(call, input.roles, defense), bitten, balance);
  const man = matchMan({ alignment, play, call });
  const rub = hasRub(play, input.routes);

  const runs: CoveredRun[] = targets.map((t) => {
    const slot = t.slot as OffSlot;
    const receiver = offense[slot];
    if (!receiver) throw new Error(`no player in ${slot}`);
    const route = routeOf(slot);
    const pair = man.pairs.find((p) => p.receiver === slot);

    if (pair) {
      const help =
        route.class === 'DEEP'
          ? bestHelp(zones, 'DEEP_ZONE', t.cell, input)
          : route.class === 'INTER'
            ? bestHelp(zones, 'UNDER_ZONE', t.cell, input)
            : null;
      const helpYards = help
        ? (help.kind === 'DEEP' ? balance.man.deepHelp : balance.man.robberHelp) *
          help.resp *
          help.zoneQuality
        : 0;
      const run = manSeparation({
        ...input,
        receiver,
        receiverSlot: slot,
        defender: defense[pair.defender]!,
        defenderSlot: pair.defender,
        route,
        press: pair.press,
        rub,
        ...(help ? { help } : {}),
      });
      // Play-action (§6.10.1): a bitten man defender is a step behind for the whole route.
      const sepReady = run.sepReady + (bitten.includes(pair.defender) ? balance.pa.manSepBonus : 0);
      return {
        ...run,
        sepReady,
        slot,
        cell: t.cell,
        coverage: 'MAN' as const,
        load: null,
        help: helpYards,
      };
    }

    const zl = zoneLoad(t, targets, zones, input);
    if (zl.near.length === 0 && man.pairs.length > 0) {
      return {
        ...uncoveredRun(receiver, route, balance),
        slot,
        cell: t.cell,
        coverage: 'OPEN' as const,
        load: null,
        help: 0,
      };
    }
    const run = zoneSeparation({
      ...input,
      receiver,
      receiverSlot: slot,
      route,
      load: zl.load,
      near: zl.near,
    });
    return {
      ...run,
      defenderId: zl.primary?.player.id ?? null,
      slot,
      cell: t.cell,
      coverage: 'ZONE' as const,
      load: zl.load,
      help: 0,
    };
  });
  return { runs, screens };
}
