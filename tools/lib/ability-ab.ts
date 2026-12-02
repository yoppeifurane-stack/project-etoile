/**
 * Ability A/B tests (docs/05 §4, docs/04 §7.2; T2-10): a standard roster with one ability against a
 * standard roster, at a neutral site, the ability side at home in every other match. The OFF run
 * gives the same player a shadow of the ability (same hooks, conditions and limits, no effect), so
 * both runs mark the same kind of plays: the target plays. Measures: the success rate of the
 * target plays for the ability side (docs/04 §7.2), the point margin and the win rate.
 * @see docs/05_balance.md §4, docs/04_players_abilities.md §7.2
 */
import type { AbilityDef, LoadedContent, Position } from '../../packages/content/src/index.ts';
import {
  ATTR_CODES,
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
}

/** Plays `n` matches of side A (built from a team id) against the standard roster. */
export function runAb(
  c: LoadedContent,
  makeA: (teamId: string) => TeamSnapshot,
  n: number,
  seed0: bigint,
  abilityIds: readonly string[] = [],
  defs: readonly AbilityDef[] = c.abilities,
): AbRun {
  const margins: number[] = [];
  let wins = 0;
  let triggers = 0;
  let plays = 0;
  let success = 0;
  for (let i = 0; i < n; i++) {
    const aHome = i % 2 === 0;
    const home = aHome ? makeA('HOME') : standardTeam('HOME');
    const away = aHome ? standardTeam('AWAY') : makeA('AWAY');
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
    for (const p of r.plays) {
      if (!p.abilities.some((t) => abilityIds.includes(t.abilityId))) continue;
      const ok = offenseSucceeded(p);
      if (ok === null) continue;
      plays++;
      if (ok === (p.offense === side)) success++;
    }
  }
  return { margins, wins, triggers: triggers / n, target: { plays, success } };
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
