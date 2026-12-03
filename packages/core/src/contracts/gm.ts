/**
 * The AI GM's rules (T4-09, docs/02 §7.6): the club's mode from its record and age, whom it
 * re-signs, how it ranks free agents, and the O8 cutdown to the roster limit with the practice
 * squad (D-17: 46 + 6). Pure; numbers are content/economy.json `gm` and `roster`.
 * @see docs/02_gdd.md §7.6, §9.1
 */
import { rosterGroup, type Economy } from '@etoile/content';
import type { TeamMode } from './trade.ts';
import { teamMode } from './trade.ts';

/** The mode: last season's win share, nudged by the starters' mean age. @see docs/02 §7.6 */
export function gmMode(winShare: number, startersAge: number, eco: Economy): TeamMode {
  const M = eco.gm.mode;
  const shift = startersAge >= M.oldAge ? M.shift : startersAge <= M.youngAge ? -M.shift : 0;
  return teamMode(winShare + shift, eco);
}

export interface GmPlayer {
  readonly id: number;
  readonly position: string;
  readonly ovr: number;
  readonly age: number;
}

/** The player's rank by OVR in its group on the roster (0 = the best). */
export function groupRank(p: GmPlayer, roster: readonly GmPlayer[]): number {
  const g = rosterGroup(p.position);
  return roster.filter((x) => x.id !== p.id && rosterGroup(x.position) === g && (x.ovr > p.ovr || (x.ovr === p.ovr && x.id < p.id))).length;
}

/**
 * Re-sign an expiring player? The core (top of its group) unless far over value; others when at
 * least minOvr, within the group's ideal count and not overpaid; a rebuilding club lets the old
 * go. @see docs/02 §7.6 「中核選手は優先。価値に対して高すぎる要求は見送る」
 */
export function gmResign(
  p: GmPlayer & { readonly ask: number; readonly value: number },
  roster: readonly GmPlayer[],
  mode: TeamMode,
  eco: Economy,
): boolean {
  const R = eco.gm.resign;
  const rank = groupRank(p, roster);
  const core = rank < R.coreRank;
  if (core) return p.ask <= p.value * R.overpay * 1.5;
  if (p.ovr < R.minOvr) return false;
  if (mode === 'REBUILD' && p.age >= R.rebuildMaxAge) return false;
  const ideal = (eco.roster.ideal as Record<string, number>)[rosterGroup(p.position)] ?? 0;
  return rank < ideal && p.ask <= p.value * R.overpay;
}

/** A free agent's appeal to an AI club: OVR plus the mode's age bonus. @see docs/02 §7.6 */
export function gmFaScore(p: { readonly ovr: number; readonly age: number }, mode: TeamMode, eco: Economy): number {
  const F = eco.gm.fa;
  const bonus =
    (mode === 'CONTEND' && p.age >= F.contendAge) || (mode === 'REBUILD' && p.age <= F.rebuildAge) ? F.ageBonus : 0;
  return p.ovr + bonus;
}

export interface Cutdown {
  readonly keep: number[];
  readonly practice: number[];
  readonly release: number[];
}

/**
 * The cutdown to the roster limit: each group's minimum by OVR first, then the best by OVR plus
 * the mode's youth points up to `max`; of the rest, the youngest-best up to the practice squad's
 * size and age go there, the others are released. `practice` already on the squad count first.
 * @see docs/02 §5.1 O8, §9.1
 */
export function gmCutdown(
  players: readonly GmPlayer[],
  mode: TeamMode,
  eco: Economy,
  max = eco.roster.max,
): Cutdown {
  const C = eco.gm.cutdown;
  const youth = (C.youth as Record<string, number>)[mode] ?? 0;
  const score = (p: GmPlayer) => p.ovr + (p.age <= C.youthAge ? youth : 0);
  const order = [...players].sort((a, b) => score(b) - score(a) || a.id - b.id);
  const keep = new Set<number>();
  for (const [g, n] of Object.entries(eco.roster.minimum).sort(([a], [b]) => (a < b ? -1 : 1)))
    order
      .filter((p) => rosterGroup(p.position) === g)
      .slice(0, n)
      .forEach((p) => keep.add(p.id));
  for (const p of order) {
    if (keep.size >= max) break;
    keep.add(p.id);
  }
  const rest = order.filter((p) => !keep.has(p.id));
  const practice = rest
    .filter((p) => p.age <= eco.gm.practiceSquad.maxAge)
    .sort((a, b) => b.ovr - a.ovr || a.age - b.age || a.id - b.id)
    .slice(0, eco.roster.practiceSquad)
    .map((p) => p.id);
  const ps = new Set(practice);
  return {
    keep: order.filter((p) => keep.has(p.id)).map((p) => p.id),
    practice,
    release: rest.filter((p) => !ps.has(p.id)).map((p) => p.id),
  };
}
