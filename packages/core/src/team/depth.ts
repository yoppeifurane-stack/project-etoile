/**
 * The depth chart outside the match (docs/06 §4.2, T3-06): the automatic chart, its warnings and
 * a check of an edited chart. The engine reads one list per slot (starter first); slots that are
 * on the field together (e.g. X, Z, SL) get different starters, ranked by the player's OVR at the
 * slot's position minus the position-fit penalty of the engine (docs/04 §5.1).
 * @see docs/06_ui_ux.md §4.2, docs/04_players_abilities.md §5
 */
import type { BalanceConfig, Ratings } from '@etoile/content';
import {
  positionFitPenalty,
  SLOT_POSITION,
  type PlayerId,
  type PlayerSnapshot,
  type Slot,
  type TeamSnapshot,
} from '@etoile/engine';
import { ovr } from '../players/ratings.ts';

/**
 * Slots filled together, best player first: each group gets distinct starters. Groups that never
 * share the field (the 4-3 MLB and the 3-4 inside linebackers) may share a starter.
 */
export const DEPTH_GROUPS: readonly (readonly Slot[])[] = [
  ['QB'], ['RB'], ['FB'], ['X', 'Z', 'SL', 'SR', 'S3'], ['Y', 'Y2', 'Y3'],
  ['LT', 'RT'], ['LG', 'RG'], ['C'],
  ['DE_L', 'DE_R'], ['DT_L', 'DT_R'], ['NT', 'DL_L', 'DL_R'],
  ['OLB_L', 'OLB_R'], ['MLB'], ['ILB_L', 'ILB_R'],
  ['CB1', 'CB2', 'CB3', 'CB4'], ['FS', 'SS'],
  ['K'], ['P'], ['KR', 'PR'],
]; // prettier-ignore

export const ALL_SLOTS: readonly Slot[] = DEPTH_GROUPS.flat();

/** Entries kept per slot by the automatic chart (starter and backups). */
export const AUTO_DEPTH_LENGTH = 4;

/** Below this proficiency a player is not a candidate for the automatic chart. */
export const AUTO_MIN_FIT = 50;

const RETURN_ATTRS = ['SPD', 'ACC', 'ELU', 'BCV'] as const;

/**
 * How good `p` is at `slot`: the OVR at its position plus the fit penalty; returners by speed,
 * acceleration, elusiveness and vision. @see docs/04 §5.1
 */
export function slotScore(
  p: PlayerSnapshot,
  slot: Slot,
  c: { readonly ratings: Ratings; readonly balance: BalanceConfig },
): number {
  const pos = SLOT_POSITION[slot];
  if (pos === null) return RETURN_ATTRS.reduce((s, a) => s + p.attrs[a], 0) / RETURN_ATTRS.length;
  return ovr(p, c.ratings, pos) + positionFitPenalty(p.fit[pos] ?? 0, c.balance);
}

const candidates = (team: TeamSnapshot, slot: Slot) => {
  const pos = SLOT_POSITION[slot];
  if (pos === null)
    return team.players.filter(
      (p) => p.position !== 'QB' && p.position !== 'K' && p.position !== 'P',
    );
  return team.players.filter((p) => p.position === pos || (p.fit[pos] ?? 0) >= AUTO_MIN_FIT);
};

/** The automatic depth chart (docs/06 §4.2 「自動」). Deterministic: ties by player id. */
export function autoDepth(
  team: TeamSnapshot,
  c: { readonly ratings: Ratings; readonly balance: BalanceConfig },
): Partial<Record<Slot, PlayerId[]>> {
  const out: Partial<Record<Slot, PlayerId[]>> = {};
  for (const group of DEPTH_GROUPS) {
    // Rank by the group's first slot (all slots of a group play the same position).
    const ranked = candidates(team, group[0]!)
      .map((p) => ({ id: p.id, score: slotScore(p, group[0]!, c) }))
      .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
      .map((x) => x.id);
    const starters = ranked.slice(0, group.length);
    const bench = ranked.slice(group.length);
    group.forEach((slot, k) => {
      const first = starters[k];
      if (first === undefined) return;
      out[slot] = [first, ...bench].slice(0, AUTO_DEPTH_LENGTH);
    });
  }
  return out;
}

/**
 * The chart a match can play with (T4-09 fix, docs/02 §9.1): every slot of `ALL_SLOTS` keeps its
 * entries, and a slot with nobody on the team gets the automatic chart's list, or — when no player
 * fits the position — every player by the slot's score (an emergency fill-in, e.g. a kicker
 * nobody signed). Players already on the chart stay first.
 * @see docs/02_gdd.md §9.1, docs/06_ui_ux.md §4.2
 */
export function completeDepth(
  team: TeamSnapshot,
  c: { readonly ratings: Ratings; readonly balance: BalanceConfig },
): Partial<Record<Slot, PlayerId[]>> {
  const on = new Set(team.players.map((p) => p.id));
  const out: Partial<Record<Slot, PlayerId[]>> = {};
  let auto: Partial<Record<Slot, PlayerId[]>> | undefined;
  for (const slot of ALL_SLOTS) {
    const mine = (team.depth[slot] ?? []).filter((id) => on.has(id));
    if (mine.length > 0) {
      out[slot] = [...mine];
      continue;
    }
    auto ??= autoDepth(team, c);
    const fill = auto[slot]?.length
      ? auto[slot]!
      : [...team.players]
          .map((p) => ({ id: p.id, score: slotScore(p, slot, c) }))
          .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
          .slice(0, AUTO_DEPTH_LENGTH)
          .map((x) => x.id);
    if (fill.length) out[slot] = [...fill];
  }
  return out;
}

export type DepthIssue =
  | { readonly kind: 'EMPTY'; readonly slot: Slot }
  | { readonly kind: 'UNKNOWN_PLAYER'; readonly slot: Slot; readonly player: PlayerId }
  | { readonly kind: 'DOUBLE_START'; readonly slots: readonly Slot[]; readonly player: PlayerId }
  | {
      readonly kind: 'LOW_FIT';
      readonly slot: Slot;
      readonly player: PlayerId;
      readonly fit: number;
    };

/** Starters below this proficiency are flagged (docs/06 §4.2 「適性ペナルティは赤枠で警告」). */
export const WARN_FIT = 100;

/**
 * What is wrong with a chart: empty slots and unknown players (errors), a player starting twice
 * in one group, starters out of position (warnings). @see docs/06 §4.2
 */
export function depthIssues(
  team: { readonly players: readonly Pick<PlayerSnapshot, 'id' | 'fit'>[] },
  depth: Readonly<Partial<Record<Slot, readonly PlayerId[]>>>,
): DepthIssue[] {
  const byId = new Map(team.players.map((p) => [p.id, p]));
  const out: DepthIssue[] = [];
  for (const group of DEPTH_GROUPS) {
    const starts = new Map<PlayerId, Slot[]>();
    for (const slot of group) {
      const ids = depth[slot] ?? [];
      for (const id of ids)
        if (!byId.has(id)) out.push({ kind: 'UNKNOWN_PLAYER', slot, player: id });
      const first = ids.find((id) => byId.has(id));
      if (first === undefined) {
        out.push({ kind: 'EMPTY', slot });
        continue;
      }
      starts.set(first, [...(starts.get(first) ?? []), slot]);
      const pos = SLOT_POSITION[slot];
      const fit = pos === null ? 100 : (byId.get(first)!.fit[pos] ?? 0);
      if (fit < WARN_FIT) out.push({ kind: 'LOW_FIT', slot, player: first, fit });
    }
    for (const [player, slots] of starts)
      if (slots.length > 1) out.push({ kind: 'DOUBLE_START', slots, player });
  }
  return out;
}
