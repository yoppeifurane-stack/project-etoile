/**
 * Jersey numbers for a club's players (docs/06 §4.3 card「#12」, T3-05): each position takes the
 * first free number in its usual ranges (the NFL's conventions), in roster order; a club never
 * repeats a number. A label only.
 * @see docs/06_ui_ux.md §4.3
 */
import type { Position } from '@etoile/engine';

const RANGES: Readonly<Record<Position, readonly (readonly [number, number])[]>> = {
  QB: [[1, 19]], K: [[1, 19]], P: [[1, 19]],
  RB: [[20, 49], [1, 19]], FB: [[30, 49], [20, 29]],
  WR: [[10, 19], [80, 89], [1, 9]], TE: [[80, 89], [40, 49]],
  OT: [[60, 79], [50, 59]], OG: [[60, 79], [50, 59]], C: [[50, 79]],
  DE: [[90, 99], [50, 79]], DT: [[90, 99], [50, 79]],
  OLB: [[40, 59], [90, 99]], ILB: [[40, 59], [90, 99]],
  CB: [[20, 49], [1, 19]], S: [[20, 49], [1, 19]],
}; // prettier-ignore

/**
 * Number by player id, for players in roster order. `fixed` numbers (a main character's own, e.g.
 * Eva's 12, T7-11) are kept and the others fill in around them.
 */
export function jerseyNumbers(
  players: readonly { readonly id: string; readonly position: Position }[],
  fixed: ReadonlyMap<string, number> = new Map(),
): Map<string, number> {
  const used = new Set<number>(fixed.values());
  const out = new Map<string, number>();
  for (const p of players) {
    let n: number | undefined = fixed.get(p.id);
    if (n !== undefined) {
      out.set(p.id, n);
      continue;
    }
    for (const [lo, hi] of RANGES[p.position]) {
      for (let k = lo; k <= hi && n === undefined; k++) if (!used.has(k)) n = k;
      if (n !== undefined) break;
    }
    for (let k = 0; k <= 99 && n === undefined; k++) if (!used.has(k)) n = k;
    if (n === undefined) throw new Error('no jersey number left');
    used.add(n);
    out.set(p.id, n);
  }
  return out;
}
