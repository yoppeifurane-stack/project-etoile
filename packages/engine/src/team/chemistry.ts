/**
 * Player chemistry (docs/04 §11, T2-09): pair values 0–100 on the team, and what they do on a
 * snap — boosts for adjacent linemen's blocks, linebackers' run fits and the secondary's pattern
 * matching (the quarterback–receiver effects are applied where the throw and the read happen).
 * Attribute-point effects are added at full size, like abilities (docs/03 §5.2, T2-10).
 * @see docs/04_players_abilities.md §11
 */
import { clamp } from '../rng/dmath.ts';
import type { BalanceConfig } from '@etoile/content';
import type { Lineup } from './lineup.ts';
import type { PlayerId, Slot, TeamSnapshot } from './types.ts';

/** The key of a pair (order-free). */
export const pairKey = (a: PlayerId, b: PlayerId): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The pair's chemistry, 0 when the team keeps none (standard rosters, tests). */
export function chemistryOf(team: TeamSnapshot, a: PlayerId, b: PlayerId): number {
  return team.chemistry?.[pairKey(a, b)] ?? 0;
}

/** Per-player boosts from chemistry on one snap. */
export interface ChemistryBoosts {
  /** Blocking attribute points (PBP, PBF, RBP, RBF), at full size. */
  readonly block: ReadonlyMap<PlayerId, number>;
  /** Run-fit quality (0–1 scale). */
  readonly fit: ReadonlyMap<PlayerId, number>;
  /** Pattern-match share (0–1 scale). */
  readonly pattern: ReadonlyMap<PlayerId, number>;
}

const LINE: readonly Slot[] = ['LT', 'LG', 'C', 'RG', 'RT'];
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** The boosts of both lineups on a snap (empty maps without chemistry). @see docs/04 §11.1 */
export function chemistryBoosts(
  offense: { readonly team: TeamSnapshot; readonly lineup: Lineup },
  defense: { readonly team: TeamSnapshot; readonly lineup: Lineup },
  balance: BalanceConfig,
): ChemistryBoosts {
  const K = balance.chemistry;
  const block = new Map<PlayerId, number>();
  const fit = new Map<PlayerId, number>();
  const pattern = new Map<PlayerId, number>();
  if (offense.team.chemistry) {
    LINE.forEach((slot, i) => {
      const p = offense.lineup[slot];
      if (!p) return;
      const mates = [LINE[i - 1], LINE[i + 1]]
        .map((s) => (s ? offense.lineup[s] : undefined))
        .filter((x) => x !== undefined);
      if (mates.length === 0) return;
      const c = mean(mates.map((m) => chemistryOf(offense.team, p.id, m.id)));
      block.set(p.id, clamp(K.blockK * (c - K.center), -K.blockMax, K.blockMax));
    });
  }
  if (defense.team.chemistry) {
    const on = Object.values(defense.lineup).filter((p) => p !== undefined);
    const lbs = on.filter((p) => p.position === 'OLB' || p.position === 'ILB');
    const cbs = on.filter((p) => p.position === 'CB');
    const ss = on.filter((p) => p.position === 'S');
    for (const p of lbs) {
      const others = lbs.filter((x) => x.id !== p.id);
      if (others.length)
        fit.set(
          p.id,
          K.fitK * (mean(others.map((x) => chemistryOf(defense.team, p.id, x.id))) - K.center),
        );
    }
    for (const [group, partners] of [
      [cbs, ss],
      [ss, cbs],
    ] as const)
      for (const p of group)
        if (partners.length)
          pattern.set(
            p.id,
            clamp(
              K.patternK *
                (mean(partners.map((x) => chemistryOf(defense.team, p.id, x.id))) - K.center),
              -K.patternMax,
              K.patternMax,
            ),
          );
  }
  return { block, fit, pattern };
}
