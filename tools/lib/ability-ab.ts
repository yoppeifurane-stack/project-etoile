/**
 * Ability A/B tests (docs/05 §4, docs/04 §7.2; T2-10): a standard roster with one ability against a
 * standard roster, at a neutral site, the ability side at home in every other match. The OFF run
 * gives the same player a shadow of the ability (same hooks, conditions and limits, no effect), so
 * both runs mark the same kind of plays: the target plays. Measures: the success rate of the
 * target plays for the ability side (docs/04 §7.2), the point margin and the win rate.
 * @see docs/05_balance.md §4, docs/04_players_abilities.md §7.2
 */
import type {
  AbilityDef,
  BalanceConfig,
  ContentPack,
  LoadedContent,
  Position,
} from '../../packages/content/src/index.ts';
import {
  ATTR_CODES,
  audibleFor,
  simulateMatch,
  type MatchResult,
  standardTeam,
  type PlayerId,
  type Slot,
  type TeamSnapshot,
} from '../../packages/engine/src/index.ts';

/** The starter's slot of each position: who gets the ability. */
const SLOT_OF: Readonly<Record<Position, Slot>> = {
  QB: 'QB', RB: 'RB', FB: 'FB', WR: 'X', TE: 'Y', OT: 'LT', OG: 'LG', C: 'C',
  DE: 'DE_L', DT: 'DT_L', OLB: 'OLB_L', ILB: 'MLB', CB: 'CB1', S: 'FS', K: 'K', P: 'P',
}; // prettier-ignore
/** A second starter of the same position, for combos whose parts share one. */
const SECOND_SLOT: Partial<Record<Position, Slot>> = {
  WR: 'Z',
  OT: 'RT',
  OG: 'RG',
  DE: 'DE_R',
  DT: 'DT_R',
  OLB: 'OLB_R',
  CB: 'CB2',
  S: 'SS',
};

const LINE: readonly Slot[] = ['LT', 'LG', 'C', 'RG', 'RT'];

/**
 * Targets by rarity (docs/04 §7.2): success rate of the target plays, points; a Legendary is judged
 * by the win rate of the side (points). Red abilities: the mirror of an Uncommon to a Rare (T2-10).
 */
export const VALUE_TARGETS: Readonly<
  Record<string, { readonly measure: 'success' | 'win'; readonly range: readonly [number, number] }>
> = {
  UNCOMMON: { measure: 'success', range: [1, 3] },
  RARE: { measure: 'success', range: [3, 6] },
  ELITE: { measure: 'success', range: [5, 10] },
  LEGENDARY: { measure: 'win', range: [2, 5] },
  NEGATIVE: { measure: 'success', range: [-6, -1] },
};

/** The ability with its effects taken out (same hooks, conditions, limits): marks the plays. */
export function shadowOf(a: AbilityDef): AbilityDef {
  return {
    ...a,
    effects: a.effects.map(
      (e) =>
        ({
          op: 'GRANT_OPTION',
          option: 'AB_SHADOW',
          ...(e.hook ? { hook: e.hook } : {}),
          ...(e.when ? { when: e.when } : {}),
          ...(e.limits ? { limits: e.limits } : {}),
          ...(e.to ? { to: e.to } : {}),
        }) as AbilityDef['effects'][number],
    ),
  };
}

const NEED: Readonly<Record<number, number>> = { 1: 0.4, 2: 0.6, 3: 1, 4: 1 };

/** Whether a play went the offense's way (null: not a play the measure covers). */
export function offenseSucceeded(p: MatchResult['plays'][number]): boolean | null {
  const r = p.result;
  if (p.kind === 'RUN' || p.kind === 'PASS') {
    if (r.type.startsWith('PENALTY')) return null;
    if (r.turnover) return false;
    return r.score === 'TOUCHDOWN' || r.yards >= (NEED[p.down] ?? 1) * p.distance;
  }
  if (p.kind === 'FIELD_GOAL' || p.kind === 'PAT_KICK')
    return r.type === 'FG_GOOD' || r.type === 'PAT_GOOD';
  if (p.kind === 'PUNT') return (r.kick?.net ?? 0) >= 40;
  return null;
}

/**
 * How the holder's own plays are found (T2-10b). Abilities that work on every snap dilute their
 * effect over all target plays, so where the play record names the holder, the value is measured
 * on her plays: `receiver` = thrown to her, `coverage` = she covered the target (success from the
 * defense's side), `rusher` = every target play, success = her own pressure or sack, `blocker` =
 * every target pass, success = no pressure through her (`players.beaten`), `pickup` = passes
 * with a blitz pickup that names her (`players.pickups`), success = any pressure or sack for the
 * defense (pickup abilities; T2-10c measured every pass, T2-10d only hers),
 * `injury` = her snaps, success = she got hurt, `fumble` = her touches, success = she fumbled.
 * T2-14: `runBlocker` = runs where she is the rated blocker (offense) or the defender (defense) of
 * a block (`players.runBlocks`), success = her blocks went her way; `tackler` = plays where she
 * tried a tackle (`players.contacts`; with a CATCH hook also passes where she covered the target),
 * success = the offense failed; `reader` = plays where the pre-snap read is at stake (a disguise, a
 * blitz, or a called play the audible would change against the real coverage), success = the
 * offense's; `playAction` = play-action passes; `pocket` = her dropbacks, success = no pressure
 * and no sack; `deep` = passes thrown to a DEEP route, success = the offense failed.
 * `team` = no record of the holder's part: all target plays, as in T2-10.
 */
export type AbRole =
  | 'receiver'
  | 'coverage'
  | 'rusher'
  | 'blocker'
  | 'pickup'
  | 'injury'
  | 'fumble'
  | 'runBlocker'
  | 'tackler'
  | 'reader'
  | 'playAction'
  | 'pocket'
  | 'deep'
  | 'team';

const RECEIVER_HOOKS: ReadonlySet<string> = new Set(['ROUTE_SEP', 'CATCH', 'YAC']);
const DEFENSE: ReadonlySet<Position> = new Set(['DE', 'DT', 'OLB', 'ILB', 'CB', 'S']);

/** The measuring role of a (non-combo) ability. @see docs/calibration/T2-10b.md */
export function roleOf(a: AbilityDef): AbRole {
  if (a.combo) return 'team';
  const hooks = a.hooks as readonly string[];
  const checks = a.effects.map((e) => ('check' in e ? e.check : undefined));
  if (hooks.length === 1 && hooks[0] === 'INJURY') return 'injury';
  if (hooks.includes('FUMBLE') && checks.every((k) => k === 'fumble' || k === 'strip'))
    return 'fumble';
  if (a.category === 'NEGATIVE') return 'team';
  const pos = a.positions[0]!;
  // A back's pickups decide whether anyone gets through, not who: the team's pressure on her
  // pickups (T2-10d). A blitzer is seldom left to a back: her own pressure (rusher, below).
  if (checks.includes('pickup') && !DEFENSE.has(pos)) return 'pickup';
  // T2-14: the holder's part from the run blocks, tackles, pre-snap reads, the fake and the pocket.
  if (hooks.every((h) => h === 'RUN_BLOCK')) return 'runBlocker';
  if (pos === 'QB' && hooks.every((h) => h === 'PRE_SNAP_READ')) return 'reader';
  if (a.effects.some((e) => e.op === 'ADD_TIME' && e.target === 'HURRY_WINDOW')) return 'pocket';
  if (
    !DEFENSE.has(pos) &&
    a.effects.some((e) => e.op === 'ADD_LOGIT' && e.check === 'playActionBite' && e.value > 0)
  )
    return 'playAction';
  const shifts = a.effects.filter((e) => e.op === 'SHIFT_ATTENTION');
  // A safety who watches the deep routes: every deep pass, whoever covers it (T2-14).
  if (DEFENSE.has(pos) && shifts.some((e) => e.target === 'DEEP')) return 'deep';
  // Drawing the coverage to herself helps the others: measured by team (T2-10b). Drawing it away
  // from herself (Seam Buster) is her own gain: receiver (T2-14).
  if (shifts.some((e) => !(e.target === 'SELF' && e.value < 0))) return 'team';
  if (DEFENSE.has(pos) && hooks.includes('CONTACT') && !hooks.includes('PASS_RUSH'))
    return 'tackler';
  if (DEFENSE.has(pos)) {
    if (hooks.length === 1 && hooks[0] === 'PASS_RUSH') return 'rusher';
    if (hooks.every((h) => h === 'ROUTE_SEP' || h === 'CATCH')) return 'coverage';
    return 'team';
  }
  if (['WR', 'TE', 'RB'].includes(pos) && hooks.every((h) => RECEIVER_HOOKS.has(h)))
    return 'receiver';
  if (hooks.length === 1 && hooks[0] === 'PASS_RUSH') return 'blocker';
  return 'team';
}

/**
 * Whether the play is the holder's own and whether it went the holder's way (null: not hers).
 * `side` is the holder's team on this match.
 */
export function ownPlay(
  p: MatchResult['plays'][number],
  role: AbRole,
  holders: readonly PlayerId[],
  side: 'HOME' | 'AWAY',
  /** Content for the roles that look up the call (reader, playAction, deep; T2-14). */
  lookup?: { readonly pack: ContentPack; readonly balance: BalanceConfig },
  /** The holder's ability has a CATCH hook (tackler: her coverage counts too). */
  catchHook = false,
): boolean | null {
  const ok = offenseSucceeded(p);
  if (ok === null) return null;
  const pl = p.players;
  const has = (id: PlayerId | undefined) => id !== undefined && holders.includes(id);
  switch (role) {
    case 'receiver':
      return has(pl.target) ? ok === (p.offense === side) : null;
    case 'coverage':
      return has(pl.defender) ? ok === (p.offense === side) : null;
    case 'rusher':
      if (p.kind !== 'PASS') return null;
      return has(pl.pressurer) || (p.result.type === 'SACK' && pl.tacklers.some(has));
    case 'blocker':
      if (p.kind !== 'PASS') return null;
      return !(pl.beaten ?? []).some(has);
    case 'pickup': {
      if (p.kind !== 'PASS') return null;
      if (!(pl.pickups ?? []).some((x) => has(x.back) || has(x.rusher))) return null;
      const pressured = pl.pressurer !== undefined || p.result.type === 'SACK';
      return p.offense === side ? !pressured : pressured;
    }
    case 'injury':
      if (!p.participants?.some(has)) return null;
      return (p.result.injuries ?? []).some((x) => has(x.playerId));
    case 'fumble': {
      const r = p.result;
      const fumbled = r.run?.fumble !== undefined || r.type === 'FUMBLE' || r.turnover === 'FUMBLE';
      if (has(pl.carrier)) return fumbled;
      if (has(pl.target) && (r.type === 'COMPLETE' || r.turnover === 'FUMBLE')) return fumbled;
      if (has(pl.passer) && p.kind === 'PASS') return r.type === 'FUMBLE';
      return null;
    }
    case 'runBlocker': {
      if (p.kind !== 'RUN') return null;
      const mine = (pl.runBlocks ?? []).filter((b) => has(b.blocker) || has(b.defender));
      if (!mine.length) return null;
      return mine.every((b) => b.won === has(b.blocker));
    }
    case 'tackler': {
      const covered = catchHook && p.kind === 'PASS' && has(pl.defender);
      if (!(pl.contacts ?? []).some(has) && !covered) return null;
      return ok === (p.offense === side);
    }
    case 'reader': {
      if (!lookup || !p.offCall || !p.defCall || p.offense !== side) return null;
      const called = lookup.pack.offPlays.find((x) => x.id === p.offCall!.play);
      // The audible looks only at the front of the call (and the perceived coverage).
      const call = lookup.pack.defCalls.find((x) => x.front === p.defCall!.front);
      const stake =
        p.defCall.disguisedAs !== undefined ||
        p.defCall.blitz !== undefined ||
        (called !== undefined &&
          call !== undefined &&
          audibleFor(called, call, p.defCall.coverage, lookup.pack, lookup.balance) !== null);
      return stake ? ok : null;
    }
    case 'playAction': {
      if (p.kind !== 'PASS' || !lookup || !p.offCall || p.offense !== side) return null;
      const play = lookup.pack.offPlays.find((x) => x.id === (p.offCall!.audibled ?? p.offCall!.play));
      return play?.family === 'PLAY_ACTION' ? ok : null;
    }
    case 'pocket':
      if (p.kind !== 'PASS' || !has(pl.passer)) return null;
      return !p.result.pass?.pressured && p.result.type !== 'SACK';
    case 'deep': {
      if (p.kind !== 'PASS' || !lookup || p.offense === side) return null;
      const route = p.result.pass?.targetRoute;
      const cls = route ? lookup.pack.routes.find((x) => x.id === route)?.class : undefined;
      return cls === 'DEEP' ? !ok : null;
    }
    case 'team':
      return ok === (p.offense === side);
  }
}

/** Opponent rusher types (T2-10b): the opponent's DE, DT and OLB lean to power or finesse. */
export const RUSHER_TYPES = ['POWER', 'FINESSE'] as const;
export type RusherType = (typeof RUSHER_TYPES)[number];

/** The standard roster whose rushers have PMV/FMV ±`lean` (power: PMV up, FMV down). */
export function rusherTypedTeam(teamId: string, type: RusherType, lean = 10): TeamSnapshot {
  const t = standardTeam(teamId);
  const s = type === 'POWER' ? 1 : -1;
  return {
    ...t,
    players: t.players.map((p) =>
      ['DE', 'DT', 'OLB'].includes(p.position)
        ? {
            ...p,
            attrs: {
              ...p.attrs,
              PMV: Math.min(99, p.attrs.PMV + s * lean),
              FMV: Math.min(99, p.attrs.FMV - s * lean),
            },
          }
        : p,
    ),
  };
}

/** Who holds what for an A/B of `a`: one starter, or two for a combo. */
export function holdersFor(
  a: AbilityDef,
  all: readonly AbilityDef[],
  team: TeamSnapshot,
): { playerId: PlayerId; abilities: string[]; position: Position }[] {
  const first = (pos: Position, second = false): PlayerId => {
    const slot = second ? SECOND_SLOT[pos] : SLOT_OF[pos];
    const id = slot ? team.depth[slot]?.[0] : undefined;
    if (!id) throw new Error(`no starter for ${pos}`);
    return id;
  };
  if (!a.combo)
    return [{ playerId: first(a.positions[0]!), abilities: [a.id], position: a.positions[0]! }];
  const [p, q] = a.combo.parts.map((g) => all.find((x) => x.id === g[0])!);
  const pa = p!.positions[0]!;
  const pb = q!.positions[0]!;
  const ida = first(pa);
  // Adjacent combos (Iron Curtain): the second part to the next man on the line.
  const idb = a.combo.adjacent
    ? team.depth[LINE[LINE.indexOf(SLOT_OF[pa]) + 1]!]![0]!
    : pa === pb
      ? first(pb, true)
      : first(pb);
  // Moonshot / Mind Meld need chemistry: the pair at 100 (set by the caller through chemistryFor).
  return [
    { playerId: ida, abilities: [p!.id], position: pa },
    { playerId: idb, abilities: [q!.id], position: pb },
  ];
}

/** The team with abilities given, attributes moved by `boost` for one player, and pair chemistry. */
export function prepared(
  team: TeamSnapshot,
  give: readonly { playerId: PlayerId; abilities: string[] }[],
  boost?: { playerId: PlayerId; points: number },
  chemistry?: readonly [PlayerId, PlayerId],
): TeamSnapshot {
  const by = new Map(give.map((g) => [g.playerId, g.abilities]));
  return {
    ...team,
    players: team.players.map((p) => {
      let q = by.has(p.id) ? { ...p, abilities: by.get(p.id)! } : p;
      if (boost && p.id === boost.playerId)
        q = {
          ...q,
          attrs: Object.fromEntries(
            ATTR_CODES.map((c) => [c, Math.min(99, q.attrs[c] + boost.points)]),
          ) as typeof q.attrs,
        };
      return q;
    }),
    ...(chemistry ? { chemistry: { [[...chemistry].sort().join('|')]: 100 } } : {}),
  };
}

export interface AbRun {
  /** Point margin of the A side, match by match. */
  readonly margins: number[];
  /** Wins of the A side (ties half). */
  readonly wins: number;
  /** Triggers of the tested abilities per match. */
  readonly triggers: number;
  /** Target plays (where a tested ability fired) and those that went the A side's way. */
  readonly target: { readonly plays: number; readonly success: number };
  /** The holder's own target plays by her role (T2-10b) and those that went her way. */
  readonly own: { readonly plays: number; readonly success: number };
}

/** Plays `n` matches of side A (built from a team id) against the standard roster. */
export function runAb(
  c: LoadedContent,
  makeA: (teamId: string) => TeamSnapshot,
  n: number,
  seed0: bigint,
  abilityIds: readonly string[] = [],
  defs: readonly AbilityDef[] = c.abilities,
  /** The holder's role and player ids without the team prefix (e.g. `CB1`). */
  own: {
    readonly role: AbRole;
    readonly suffixes: readonly string[];
    readonly catchHook?: boolean;
  } = {
    role: 'team',
    suffixes: [],
  },
  /** The opponent (default: the standard roster). */
  makeB: (teamId: string) => TeamSnapshot = standardTeam,
): AbRun {
  const margins: number[] = [];
  let wins = 0;
  let triggers = 0;
  let plays = 0;
  let success = 0;
  let ownPlays = 0;
  let ownSuccess = 0;
  for (let i = 0; i < n; i++) {
    const aHome = i % 2 === 0;
    const home = aHome ? makeA('HOME') : makeB('HOME');
    const away = aHome ? makeB('AWAY') : makeA('AWAY');
    const r = simulateMatch({
      seed: seed0 + BigInt(i),
      rules: c.rules,
      balance: c.balance,
      commentary: c.commentary,
      content: c.pack,
      epTable: c.epTable,
      home,
      away,
      options: { playoff: false, neutralSite: true },
      abilityDefs: defs,
    });
    const m = aHome ? r.finalScore.home - r.finalScore.away : r.finalScore.away - r.finalScore.home;
    margins.push(m);
    wins += m > 0 ? 1 : m === 0 ? 0.5 : 0;
    triggers += r.abilityTriggers.filter((t) => abilityIds.includes(t.abilityId)).length;
    const side = aHome ? 'HOME' : 'AWAY';
    const holderIds = own.suffixes.map((x) => `${side}-${x}`);
    for (const p of r.plays) {
      if (!p.abilities.some((t) => abilityIds.includes(t.abilityId))) continue;
      const ok = offenseSucceeded(p);
      if (ok === null) continue;
      plays++;
      if (ok === (p.offense === side)) success++;
      const mine = ownPlay(
        p,
        own.role,
        holderIds,
        side,
        { pack: c.pack, balance: c.balance },
        own.catchHook ?? false,
      );
      if (mine === null) continue;
      ownPlays++;
      if (mine) ownSuccess++;
    }
  }
  return {
    margins,
    wins,
    triggers: triggers / n,
    target: { plays, success },
    own: { plays: ownPlays, success: ownSuccess },
  };
}

/** Mean and standard error of the paired differences b − a. */
export function pairedDiff(
  a: readonly number[],
  b: readonly number[],
): { mean: number; se: number } {
  const d = a.map((x, i) => b[i]! - x);
  const mean = d.reduce((s, x) => s + x, 0) / d.length;
  const v = d.reduce((s, x) => s + (x - mean) * (x - mean), 0) / Math.max(1, d.length - 1);
  return { mean, se: Math.sqrt(v / d.length) };
}

/**
 * The OVR equivalent: 10 × effect / effect of +10, with its standard error (delta method).
 * Null when the +10 effect is too small to divide by.
 */
export function ovrEquivalent(
  effect: { mean: number; se: number },
  plus10: { mean: number; se: number },
): { value: number; se: number } | null {
  if (Math.abs(plus10.mean) < 2 * plus10.se || plus10.mean === 0) return null;
  const value = (10 * effect.mean) / plus10.mean;
  const se =
    10 *
    Math.sqrt((effect.se / plus10.mean) ** 2 + ((effect.mean * plus10.se) / plus10.mean ** 2) ** 2);
  return { value, se };
}
