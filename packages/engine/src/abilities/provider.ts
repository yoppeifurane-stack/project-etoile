/**
 * The ability provider (T2-04): runs content/abilities for the players of one match. At each hook
 * it returns the modifiers of the abilities that fire: the holder takes part (involved, else on
 * the field), every condition holds, a physical ability needs energy 50 or more, the uses left
 * (per game / half / drive) allow it, and the proc chance draws a yes. Make one per match (it
 * counts uses). Conditions are checked before any draw, and a chance of 1 draws nothing, so a
 * match whose players hold no ability that can fire is unchanged.
 * @see docs/04_players_abilities.md §7.3, docs/03_football_engine.md §5.4
 */
import type { AbilityCondition, AbilityDef, BalanceConfig } from '@etoile/content';
import { isClutch } from '../effective/eff.ts';
import type { Rng } from '../rng/index.ts';
import { timeSituation } from '../situation/classify.ts';
import { TENTHS, type TeamSide } from '../state/game-state.ts';
import { PHYSICAL_ATTRS, type AttrCode } from '../team/attrs.ts';
import { chemistryOf } from '../team/chemistry.ts';
import type { PlayerId, TeamSnapshot } from '../team/types.ts';
import type {
  ActiveModifier,
  HookContext,
  Modifier,
  ModifierProvider,
  ObservedPlay,
} from './hooks.ts';

/** Energy under which physical abilities do not fire (docs/04 §7.3). */
const PHYSICAL_ENERGY = 50;

export interface AbilityProviderInput {
  readonly abilities: readonly AbilityDef[];
  readonly home: TeamSnapshot;
  readonly away: TeamSnapshot;
  readonly balance: BalanceConfig;
  readonly playoff?: boolean;
  /** A neutral site: nobody plays at home (T7-25, HOME_GAME). */
  readonly neutral?: boolean;
}

/** Neighbours on the offensive line (combo adjacency, T2-08). */
const LINE: readonly string[] = ['LT', 'LG', 'C', 'RG', 'RT'];
const adjacent = (a: string, b: string) => {
  const i = LINE.indexOf(a);
  const j = LINE.indexOf(b);
  return i >= 0 && j >= 0 && Math.abs(i - j) === 1;
};

/** A physical ability: one of its related attributes is physical (docs/04 §2.0). */
export function isPhysicalAbility(a: AbilityDef): boolean {
  return a.relatedAttrs.some((x) => PHYSICAL_ATTRS.has(x as AttrCode));
}

interface Holder {
  readonly playerId: PlayerId;
  readonly side: TeamSide;
  readonly ability: AbilityDef;
  /** 1, or `abilities.inheritedScale` for an inherited ability (`ID~`, T5-09). */
  readonly scale: number;
}

/** An inherited ability (taught by a coach) is held as `ID~` (docs/04 §12 ⑦, T5-09). */
export const INHERITED = '~';
/** The ability id without the inherited mark. */
export const baseAbilityId = (id: string) =>
  id.endsWith(INHERITED) ? id.slice(0, -INHERITED.length) : id;

/** The provider for one match. @see docs/04 §7.3 */
export function createAbilityProvider(input: AbilityProviderInput): ModifierProvider {
  const byId = new Map(input.abilities.map((a) => [a.id, a]));
  /** Combos fire from their parts; nobody holds them (T2-08). */
  const combos = input.abilities
    .filter((a) => a.combo !== undefined)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const holders: Holder[] = [];
  const has = new Map<PlayerId, Set<string>>();
  for (const [side, team] of [
    ['HOME', input.home],
    ['AWAY', input.away],
  ] as const)
    for (const p of team.players) {
      has.set(p.id, new Set(p.abilities.map(baseAbilityId)));
      for (const id of [...p.abilities].sort()) {
        const ability = byId.get(baseAbilityId(id));
        const scale = id.endsWith(INHERITED) ? input.balance.abilities.inheritedScale : 1;
        if (ability && !ability.combo) holders.push({ playerId: p.id, side, ability, scale });
      }
    }
  holders.sort((a, b) =>
    a.playerId < b.playerId
      ? -1
      : a.playerId > b.playerId
        ? 1
        : a.ability.id < b.ability.id
          ? -1
          : 1,
  );
  /** Holders by hook, in the same id order (T2-17: a hook looks only at its own holders). */
  const byHook = new Map<string, Holder[]>();
  for (const h of holders)
    for (const hook of h.ability.hooks) {
      let list = byHook.get(hook);
      if (!list) byHook.set(hook, (list = []));
      if (list.at(-1) !== h) list.push(h);
    }
  /** Abilities with a team-wide effect. */
  const teamWide = new Set(
    holders.filter((h) => h.ability.effects.some((e) => e.to === 'TEAM')).map((h) => h.ability.id),
  );
  const sideOf = new Map(holders.map((h) => [h.playerId, h.side]));
  for (const [side, team] of [
    ['HOME', input.home],
    ['AWAY', input.away],
  ] as const)
    for (const p of team.players) sideOf.set(p.id, side);
  /** Uses by holder and ability: game total, and the half / drive they were last counted in. */
  const uses = new Map<
    string,
    { game: number; half: number; halfKey: number; drive: number; driveKey: number }
  >();
  /** The plays an ability already counted a use on (one use per play). */
  const counted = new Set<string>();

  /** An effect's modifier without its routing fields, built once (T7-02). */
  const bare = new WeakMap<object, Modifier>();
  const modifierOf = (e: AbilityDef['effects'][number]): Modifier => {
    let m = bare.get(e);
    if (!m) {
      const { hook: _h, to: _t, when: _w, limits: _l, grow: _g, ...rest } = e;
      void _h;
      void _t;
      void _w;
      void _l;
      void _g;
      bare.set(e, (m = rest as Modifier));
    }
    return m;
  };
  /** The players who hold one of a combo part's abilities (by the part's list). */
  const groupHolders = new WeakMap<readonly string[], Set<PlayerId>>();
  /** The players of each side on the field, in id order, by lineup (a lineup is not changed). */
  const fieldOf = new WeakMap<object, Map<TeamSide, PlayerId[]>>();
  /** The other member while a combo's conditions are checked. */
  let comboPartner: PlayerId | undefined;
  const condition = (c: AbilityCondition, h: Holder, ctx: HookContext): boolean => {
    if (c.type === 'NOT') return !condition(c.condition, h, ctx);
    if (c.type === 'ANY') return c.conditions.some((x) => condition(x, h, ctx));
    const gs = ctx.state;
    const margin = gs.score[h.side] - gs.score[h.side === 'HOME' ? 'AWAY' : 'HOME'];
    const ballOn = gs.ballOn10 / TENTHS;
    switch (c.type) {
      case 'ON_FIELD':
        return ctx.lineup !== undefined && h.playerId in ctx.lineup;
      case 'DOWN_IN':
        return c.downs.includes(gs.down);
      case 'DISTANCE_GTE':
        return gs.distance10 >= c.yards * TENTHS;
      case 'FIELD_ZONE':
        return c.zone === 'OWN_DEEP'
          ? ballOn <= 20
          : c.zone === 'MIDFIELD'
            ? ballOn > 20 && ballOn < 80
            : c.zone === 'RED_ZONE'
              ? ballOn >= 80
              : ballOn >= 95;
      case 'CLUTCH':
        return isClutch(gs, input.balance);
      case 'PLAYOFF':
        return input.playoff === true;
      case 'HOME_GAME':
        return h.side === 'HOME' && input.neutral !== true;
      case 'SACKED_THIS_DRIVE':
        return sackDrive.get(h.playerId) === gs.driveNo;
      case 'PERIOD':
        return c.periods.includes(gs.period);
      case 'TRAILING':
        return margin < 0;
      case 'LEADING':
        return margin > 0;
      case 'TWO_MIN':
        return timeSituation(gs) === 'TWO_MIN';
      case 'ROUTE_CLASS': {
        // The play's route (THROW, CATCH), else the holder's own route (ROUTE_SEP, T2-10c).
        const cls = ctx.facts?.routeClass ?? ctx.facts?.routeClassOf?.[h.playerId];
        return cls !== undefined && c.classes.includes(cls);
      }
      case 'COVERAGE_TYPE':
        return ctx.facts?.coverage === c.coverage;
      case 'ALIGNED': {
        const slot = ctx.lineup?.[h.playerId];
        return slot !== undefined && c.slots.includes(slot);
      }
      case 'ENERGY_GTE':
        return (ctx.energy?.get(h.playerId) ?? 100) >= c.value;
      case 'HURRIED':
        return ctx.facts?.hurried === true;
      case 'ON_RUN':
        return ctx.facts?.onRun === true;
      case 'TARGETED':
        return ctx.facts?.target === h.playerId;
      case 'LAST_TACKLER':
        return ctx.facts?.lastTackler === h.playerId;
      case 'CHEM_GTE': {
        // With the combo partner, else the receiver thrown to, else another teammate in the check (T2-09).
        const partner =
          comboPartner ??
          (ctx.facts?.target && ctx.facts.target !== h.playerId
            ? ctx.facts.target
            : ctx.involved?.find((id) => id !== h.playerId && sideOf.get(id) === h.side));
        const team = h.side === 'HOME' ? input.home : input.away;
        return partner !== undefined && chemistryOf(team, h.playerId, partner) >= c.value;
      }
      case 'OPPONENT_HAS_ABILITY':
        return Object.keys(ctx.lineup ?? {}).some(
          (id) =>
            sideOf.get(id) !== undefined &&
            sideOf.get(id) !== h.side &&
            (has.get(id)?.has(c.ability) ?? false),
        );
      case 'TEAMMATE_HAS_ABILITY':
        return Object.keys(ctx.lineup ?? {}).some(
          (id) =>
            id !== h.playerId &&
            sideOf.get(id) === h.side &&
            (has.get(id)?.has(c.ability) ?? false),
        );
    }
  };

  const half = (period: number) => (period <= 2 ? 1 : period <= 4 ? 2 : period);
  const playKey = (ctx: HookContext) => {
    const g = ctx.state;
    return `${g.period}|${g.clock}|${g.driveNo}|${g.ballOn10}|${g.down}|${g.distance10}|${g.score.HOME}|${g.score.AWAY}|${g.phase}`;
  };

  type Limits = NonNullable<AbilityDef['limits']>;
  /** Whether `limits` still allow a use under `key` on this play. */
  const allowed = (key: string, limits: Limits | null | undefined, ctx: HookContext): boolean => {
    if (!limits || counted.has(`${key}\u0000${playKey(ctx)}`)) return true;
    const u = uses.get(key) ?? { game: 0, half: 0, halfKey: -1, drive: 0, driveKey: -1 };
    const halfUsed = u.halfKey === half(ctx.state.period) ? u.half : 0;
    const driveUsed = u.driveKey === ctx.state.driveNo ? u.drive : 0;
    if (limits.perGame !== undefined && u.game >= limits.perGame) return false;
    if (limits.perHalf !== undefined && halfUsed >= limits.perHalf) return false;
    if (limits.perDrive !== undefined && driveUsed >= limits.perDrive) return false;
    return true;
  };
  /** Counts one use under `key` (once per play). */
  const use = (key: string, limits: Limits | null | undefined, ctx: HookContext): void => {
    const play = `${key}\u0000${playKey(ctx)}`;
    if (!limits || counted.has(play)) return;
    counted.add(play);
    const u = uses.get(key) ?? { game: 0, half: 0, halfKey: -1, drive: 0, driveKey: -1 };
    const hk = half(ctx.state.period);
    uses.set(key, {
      game: u.game + 1,
      half: (u.halfKey === hk ? u.half : 0) + 1,
      halfKey: hk,
      drive: (u.driveKey === ctx.state.driveNo ? u.drive : 0) + 1,
      driveKey: ctx.state.driveNo,
    });
  };
  /** Holders whose growing effects have fired, and the catches they made since (T2-07). */
  const growing = new Set<PlayerId>();
  const catches = new Map<PlayerId, number>();
  /** The drive of each player's latest sack (T7-25). */
  const sackDrive = new Map<PlayerId, number>();

  return {
    collect(ctx: HookContext, rng: Rng): readonly ActiveModifier[] {
      const out: ActiveModifier[] = [];
      /** The players of one side on the field, in id order (built once a call, T7-02). */
      const lineupNow = ctx.lineup;
      let sideIds = lineupNow ? fieldOf.get(lineupNow) : undefined;
      if (!sideIds) {
        sideIds = new Map<TeamSide, PlayerId[]>();
        if (lineupNow) fieldOf.set(lineupNow, sideIds);
      }
      const onField = (side: TeamSide): PlayerId[] => {
        let l = sideIds.get(side);
        if (!l)
          sideIds.set(
            side,
            (l = Object.keys(ctx.lineup ?? {})
              .filter((id) => sideOf.get(id) === side)
              .sort()),
          );
        return l;
      };
      const matesOf = (h: Holder): readonly PlayerId[] =>
        ctx.lineup ? onField(h.side) : [h.playerId];
      /** Team-wide abilities already counted at this hook, by side (one holder per team). */
      const teamDone = new Set<string>();
      for (const h of byHook.get(ctx.hook) ?? []) {
        const a = h.ability;
        // A team-wide ability needs its holder on the field, whoever the check is about.
        const team = teamWide.has(a.id);
        const present = ctx.lineup ? h.playerId in ctx.lineup : true;
        if (team ? !present : ctx.involved ? !ctx.involved.includes(h.playerId) : !present)
          continue;
        if (team && teamDone.has(`${h.side}\u0000${a.id}`)) continue;
        if (isPhysicalAbility(a) && (ctx.energy?.get(h.playerId) ?? 100) < PHYSICAL_ENERGY)
          continue;
        if (!a.conditions.every((c) => condition(c, h, ctx))) continue;
        const key = `${h.playerId}\u0000${a.id}`;
        if (!allowed(key, a.limits, ctx)) continue;
        // The effects that can apply now (their own hook, conditions and uses, T2-07).
        // (The use key of an effect is only built when the effect has limits, T7-02.)
        const effects: { e: (typeof a.effects)[number]; i: number; key: string }[] = [];
        for (let i = 0; i < a.effects.length; i++) {
          const e = a.effects[i]!;
          if (e.hook !== undefined && e.hook !== ctx.hook) continue;
          if (e.when && !e.when.every((c) => condition(c, h, ctx))) continue;
          const ek = e.limits ? `${key}\u0000${i}` : '';
          if (e.limits && !allowed(ek, e.limits, ctx)) continue;
          effects.push({ e, i, key: ek });
        }
        if (effects.length === 0) continue;
        if (a.procChance < 1 && !(rng.next() < a.procChance)) continue;
        use(key, a.limits, ctx);
        if (team) teamDone.add(`${h.side}\u0000${a.id}`);
        for (const { e, i, key: ek } of effects) {
          use(ek, e.limits, ctx);
          const { to, grow } = e;
          let m = modifierOf(e);
          if (grow) {
            growing.add(h.playerId);
            const extra = Math.min(grow.max, grow.onCatch * (catches.get(h.playerId) ?? 0));
            if ('value' in m) m = { ...m, value: m.value + extra } as Modifier;
          }
          if (h.scale !== 1 && 'value' in m) m = { ...m, value: m.value * h.scale } as Modifier;
          for (const playerId of to === 'TEAM' ? matesOf(h) : [h.playerId])
            out.push(
              playerId !== h.playerId
                ? {
                    playerId,
                    abilityId: a.id,
                    hook: ctx.hook,
                    modifier: m,
                    effect: i,
                    holder: h.playerId,
                  }
                : { playerId, abilityId: a.id, hook: ctx.hook, modifier: m, effect: i },
            );
        }
      }
      // Combos (T2-08): two different players of one team on the field, one ability of each part.
      for (const combo of combos) {
        if (!combo.hooks.includes(ctx.hook) || !ctx.lineup) continue;
        const lineup = ctx.lineup;
        const parts = combo.combo!.parts;
        for (const side of ['AWAY', 'HOME'] as const) {
          const holding = (group: readonly string[]) => {
            let who = groupHolders.get(group);
            if (!who)
              groupHolders.set(
                group,
                (who = new Set(
                  [...has].filter(([, a]) => group.some((g) => a.has(g))).map(([id]) => id),
                )),
              );
            return onField(side).filter((id) => who.has(id));
          };
          // The first pair (in id order) that stands right and meets the conditions.
          const meets = (a: PlayerId, b: PlayerId) => {
            comboPartner = b;
            const ok = combo.conditions.every((c) =>
              condition(c, { playerId: a, side, ability: combo, scale: 1 }, ctx),
            );
            comboPartner = undefined;
            return ok;
          };
          let pair: [PlayerId, PlayerId] | null = null;
          const second = holding(parts[1]!);
          for (const a of holding(parts[0]!))
            for (const b of second)
              if (
                !pair &&
                a !== b &&
                (!combo.combo!.adjacent || adjacent(lineup[a]!, lineup[b]!)) &&
                meets(a, b)
              )
                pair = [a, b];
          if (!pair) continue;
          const h: Holder = { playerId: pair[0], side, ability: combo, scale: 1 };
          const key = `${side}\u0000${combo.id}`;
          if (!allowed(key, combo.limits, ctx)) continue;
          const effects = combo.effects
            .map((e, i) => ({ e, i }))
            .filter(
              ({ e }) =>
                (e.hook === undefined || e.hook === ctx.hook) &&
                (e.when ?? []).every((c) => condition(c, h, ctx)),
            );
          if (effects.length === 0) continue;
          if (combo.procChance < 1 && !(rng.next() < combo.procChance)) continue;
          use(key, combo.limits, ctx);
          for (const { e, i } of effects) {
            const modifier = modifierOf(e);
            for (const playerId of pair)
              out.push({ playerId, abilityId: combo.id, hook: ctx.hook, modifier, effect: i });
          }
        }
      }
      return out;
    },
    observe(play: ObservedPlay): void {
      const t = play.players.target;
      if (t && play.result.type === 'COMPLETE' && growing.has(t))
        catches.set(t, (catches.get(t) ?? 0) + 1);
      const sacker = play.players.tacklers?.[0];
      if (play.result.type === 'SACK' && sacker !== undefined && play.drive !== undefined) sackDrive.set(sacker, play.drive);
    },
  };
}
