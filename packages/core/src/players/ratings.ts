/**
 * Display stats, OVR, rank letters and ★ ranks from content/ratings.json. Display only: the
 * engine never reads them (docs/04 §4.1).
 * @see docs/04_players_abilities.md §1, §3, §4
 */
import type { Position, Ratings } from '@etoile/content';
import type { PlayerSnapshot } from '@etoile/engine';

/** Σ weight × attribute. */
function weighted(p: PlayerSnapshot, weights: Readonly<Record<string, number>>): number {
  let v = 0;
  for (const [code, w] of Object.entries(weights))
    v += w * (p.attrs as Readonly<Record<string, number>>)[code]!;
  return v;
}

const clamp99 = (v: number) => Math.min(99, Math.max(1, Math.round(v)));

/** OVR at `position` (default: the player's own): clamp(round(Σ w × attribute), 1, 99). @see docs/04 §4.1 */
export function ovr(p: PlayerSnapshot, ratings: Ratings, position: Position = p.position): number {
  return clamp99(weighted(p, ratings.ovrWeights[ratings.ovrGroup[position]]!));
}

/** The rank letter of a value 1–99 (S 90+ … G). @see docs/04 §1 */
export function rankOf(value: number, ratings: Ratings): string {
  return (ratings.ranks.find((r) => value >= r.min) ?? ratings.ranks.at(-1)!).rank;
}

/** ★1–★5 by OVR. @see docs/04 §4.3 */
export function starsOf(ovrValue: number, ratings: Ratings): number {
  return (ratings.stars.find((s) => ovrValue >= s.min) ?? ratings.stars.at(-1)!).stars;
}

export interface DisplayStat {
  readonly key: string;
  /** Japanese name (shown in the game). */
  readonly ja: string;
  readonly value: number;
  readonly rank: string;
}

/** The position group's display stats (six; three for K and P), rounded, with rank letters. @see docs/04 §3 */
export function displayStats(
  p: PlayerSnapshot,
  ratings: Ratings,
  position: Position = p.position,
): DisplayStat[] {
  return ratings.displayStats[ratings.displayGroup[position]]!.map((s) => {
    const value = clamp99(weighted(p, s.weights));
    return { key: s.key, ja: s.ja, value, rank: rankOf(value, ratings) };
  });
}
