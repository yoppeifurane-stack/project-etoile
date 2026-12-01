/**
 * Play styles: the archetype whose template (relative strengths) is closest, by cosine
 * similarity, to the player's display stats around their own mean; a flat profile (RMS under
 * `neutralRms`) gets the group's neutral style. A label: the engine never reads it.
 * @see docs/04_players_abilities.md §6.1
 */
import type { Archetypes, Position, Ratings } from '@etoile/content';
import type { PlayerSnapshot } from '@etoile/engine';
import { displayStats } from './ratings.ts';

export interface Archetype {
  readonly id: string;
  readonly ja: string;
  /** Cosine similarity to the template (1 for the neutral style of a flat profile). */
  readonly similarity: number;
}

/** The player's play style at `position` (default: his own). @see docs/04 §6.1 */
export function archetype(
  p: PlayerSnapshot,
  c: { readonly ratings: Ratings; readonly archetypes: Archetypes },
  position: Position = p.position,
): Archetype {
  const groupId = c.ratings.displayGroup[position]!;
  const group = c.archetypes.groups[groupId];
  if (!group) throw new Error(`no play styles for ${groupId}`);
  const stats = new Map(displayStats(p, c.ratings, position).map((s) => [s.key, s.value]));
  const values = [...stats.values()];
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const rms = Math.sqrt(values.reduce((t, v) => t + (v - mean) * (v - mean), 0) / values.length);
  const neutral = group.archetypes.find((a) => a.id === group.neutral)!;
  if (rms < c.archetypes.neutralRms) return { id: neutral.id, ja: neutral.ja, similarity: 1 };
  // The space: every key any template of the group uses; the player's values around his mean.
  const keys = [...new Set(group.archetypes.flatMap((a) => Object.keys(a.template)))].sort();
  const attrs = p.attrs as Readonly<Record<string, number>>;
  const x = keys.map((k) => (stats.get(k) ?? attrs[k]!) - mean);
  const norm = (v: readonly number[]) => Math.sqrt(v.reduce((t, a) => t + a * a, 0));
  const nx = norm(x);
  let best: Archetype = { id: neutral.id, ja: neutral.ja, similarity: 0 };
  let bestSim = -Infinity;
  for (const a of group.archetypes) {
    const t = keys.map((k) => a.template[k] ?? 0);
    const nt = norm(t);
    if (nt === 0 || nx === 0) continue;
    const sim = t.reduce((s, v, i) => s + v * x[i]!, 0) / (nt * nx);
    if (sim > bestSim) {
      bestSim = sim;
      best = { id: a.id, ja: a.ja, similarity: sim };
    }
  }
  return best;
}
