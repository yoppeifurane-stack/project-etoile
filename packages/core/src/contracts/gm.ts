/**
 * The AI GM's rules (T4-09, docs/02 §7.6): the club's mode from its record and age, whom it
 * re-signs, how it ranks free agents, and the O8 cutdown to the roster limit with the practice
 * squad (D-17: 46 + 6). Pure; numbers are content/economy.json `gm` and `roster`.
 * @see docs/02_gdd.md §7.6, §9.1
 */
import { rosterGroup, type Economy } from '@etoile/content';
import type { Rng } from '@etoile/engine';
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
 * the mode's youth points (+ `extraYouth`, the style's, T4-15) up to `max`; of the rest, the youngest-best up to the practice squad's
 * size and age go there, the others are released. `practice` already on the squad count first.
 * `always` are kept whatever their OVR, and count toward the minimums and `max` (the user's main
 * characters, T7-16).
 * @see docs/02 §5.1 O8, §9.1
 */
export function gmCutdown(
  players: readonly GmPlayer[],
  mode: TeamMode,
  eco: Economy,
  max = eco.roster.max,
  extraYouth = 0,
  always: ReadonlySet<number> = new Set(),
): Cutdown {
  const C = eco.gm.cutdown;
  const youth = ((C.youth as Record<string, number>)[mode] ?? 0) + extraYouth;
  const score = (p: GmPlayer) => p.ovr + (p.age <= C.youthAge ? youth : 0);
  const order = [...players].sort((a, b) => score(b) - score(a) || a.id - b.id);
  const keep = new Set(order.filter((p) => always.has(p.id)).map((p) => p.id));
  for (const [g, n] of Object.entries(eco.roster.minimum).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const group = order.filter((p) => rosterGroup(p.position) === g);
    let have = group.filter((p) => keep.has(p.id)).length;
    for (const p of group) {
      if (have >= n) break;
      if (keep.has(p.id)) continue;
      keep.add(p.id);
      have++;
    }
  }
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

/** A club's style of building (T4-15, ADR-007). */
export type GmStyle = 'FA' | 'DRAFT' | 'BALANCED';

/** A club's colours: its style and its GM's eye (−1 the worst … 1 the best). */
export interface GmProfile {
  readonly style: GmStyle;
  readonly acumen: number;
}

/**
 * The club's profile: the style its personality implies (else by lot by `styleWeights`) and the
 * GM's acumen, uniform in −1..1. `rng` is the club's own stream, so a save keeps its colours.
 * @see docs/02 §7.6 (T4-15)
 */
export function gmProfile(personality: string, rng: Rng, eco: Economy): GmProfile {
  const P = eco.gm.profile;
  const fixed = P.styleOf[personality];
  const draw = rng.uniform(0, 1);
  const acumen = rng.uniform(-1, 1);
  if (fixed) return { style: fixed, acumen };
  const w = P.styleWeights;
  const total = w.FA + w.DRAFT + w.BALANCED;
  const style: GmStyle = draw * total < w.FA ? 'FA' : draw * total < w.FA + w.DRAFT ? 'DRAFT' : 'BALANCED';
  return { style, acumen };
}

/**
 * The SD of the GM's misjudgement of a player's OVR in a market: from `eye.worst` (acumen −1) to
 * `eye.best` (1), × `ownMarket` in the style's own market (FA for an FA-led club, the draft for a
 * draft-led one). @see docs/02 §7.6 (T4-15)
 */
export function gmEyeSd(profile: GmProfile, market: 'FA' | 'DRAFT', eco: Economy): number {
  const E = eco.gm.profile.eye;
  const sd = E.worst + ((profile.acumen + 1) / 2) * (E.best - E.worst);
  return profile.style === market ? sd * E.ownMarket : sd;
}

/** The share of the cap the club spends up to, by mode and style. @see docs/02 §7.6 (T4-15) */
export function gmPayrollShare(mode: TeamMode, style: GmStyle, eco: Economy, acumen = 0): number {
  const P = eco.gm.profile;
  return Math.min(1, (P.payroll[mode] ?? 1) + (P.payrollStyle[style] ?? 0) + P.front.payroll * acumen);
}

/**
 * The front office's development (D-21, T6-02): the practice and coaching of an AI club grow its
 * players × this (a good front's plans and staff work; the user's club has its own choices).
 * @see docs/05 §11 (D-21)
 */
export function frontGrowth(profile: GmProfile, eco: Economy): number {
  return 1 + eco.gm.profile.front.growth * profile.acumen;
}

/** The front office's grade as the league sees it (S best … D), from the GM's acumen (D-21). */
export function frontGrade(acumen: number): 'S' | 'A' | 'B' | 'C' | 'D' {
  return acumen >= 0.6 ? 'S' : acumen >= 0.2 ? 'A' : acumen >= -0.2 ? 'B' : acumen >= -0.6 ? 'C' : 'D';
}

/** The yearly decline × for an AI club's front: its conditioning and medical work (D-21, T6-02). */
export function frontDecline(profile: GmProfile, eco: Economy): number {
  return Math.max(0, 1 - eco.gm.profile.front.decline * profile.acumen);
}

/** The re-signing price × for an AI club's front (D-21, T6-02). @see docs/05 §11 (D-21) */
export function frontResign(profile: GmProfile, eco: Economy): number {
  return 1 - eco.gm.profile.front.resign * profile.acumen;
}

/** The AI's FA offer as a multiple of the ask, by mode and style. @see docs/02 §7.6 (T4-15) */
export function gmFaBid(mode: TeamMode, style: GmStyle, eco: Economy): number {
  const P = eco.gm.profile;
  return (P.faBid[mode] ?? 1) * (P.faBidStyle[style] ?? 1);
}

/** A club's mode and the year it began. */
export interface GmCycle {
  readonly mode: TeamMode;
  readonly since: number;
}

/**
 * The contend–rebuild cycle at O1 of `year` (T4-15): see `gm.cycle` in content/economy.json.
 * Without a previous state, the mode from the record and age (`gmMode`).
 * @see docs/02 §7.6 (T4-15)
 */
export function nextGmCycle(
  prev: GmCycle | undefined,
  s: { readonly winShare: number; readonly startersAge: number; readonly year: number },
  eco: Economy,
): GmCycle {
  const C = eco.gm.cycle;
  if (!prev) return { mode: gmMode(s.winShare, s.startersAge, eco), since: s.year };
  const years = s.year - prev.since;
  const to = (mode: TeamMode): GmCycle => (mode === prev.mode ? prev : { mode, since: s.year });
  const old = s.startersAge >= C.oldAge;
  switch (prev.mode) {
    case 'CONTEND':
      if (s.winShare >= C.contend.keep && years < C.contend.maxYears && !old) return prev;
      return to(old || s.winShare < C.contend.keep ? 'REBUILD' : 'MIDDLE');
    case 'REBUILD':
      if (years < C.rebuild.minYears) return prev;
      if (s.winShare >= C.rebuild.win || s.startersAge <= C.youngAge) return to('CONTEND');
      return years >= C.rebuild.maxYears || s.winShare >= C.rebuild.middle ? to('MIDDLE') : prev;
    default:
      if (s.winShare >= C.middle.contend) return to('CONTEND');
      if (s.winShare <= C.middle.rebuild || old) return to('REBUILD');
      return prev;
  }
}
