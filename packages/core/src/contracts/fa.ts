/**
 * Free agency (T4-06): how a free agent weighs the offers of a turn (sealed bids, docs/02 §7.4),
 * the lower ask of the second turn, and a club's needs by position group (docs/02 §9.1).
 * @see docs/02_gdd.md §7.4, §9.1
 */
import { rosterGroup, type Economy } from '@etoile/content';
import type { Rng } from '@etoile/engine';
import type { Offer } from './contracts.ts';

export interface OfferContext {
  /** The club's win share last season, 0–1. */
  readonly win: number;
  /** 1 = would start at the position, 0.5 = rotation, 0.2 = depth. */
  readonly time: number;
  /** Facilities 0–1 (T4-10). */
  readonly facilities: number;
  /** 1 = the player's former club. */
  readonly ties: number;
}

/** The value of an offer to the player (docs/02 §7.4). */
export function faOfferScore(offer: Offer, ask: number, ctx: OfferContext, eco: Economy): number {
  const W = eco.fa.weights;
  const money = Math.min(eco.fa.moneyCap, offer.salary / ask);
  return W.money * money + W.win * ctx.win + W.time * ctx.time + W.facilities * ctx.facilities + W.ties * ctx.ties;
}

/** The offer the player takes: the best score among those at or above the minimum share of the ask (ties: the lower club order). */
export function bestOffer<T extends { readonly offer: Offer; readonly ctx: OfferContext; readonly order: number }>(
  offers: readonly T[],
  ask: number,
  eco: Economy,
): T | undefined {
  let best: T | undefined;
  let bestScore = -Infinity;
  for (const o of [...offers].sort((a, b) => a.order - b.order)) {
    if (o.offer.salary < ask * eco.fa.minRatio) continue;
    const s = faOfferScore(o.offer, ask, o.ctx, eco);
    if (s > bestScore) {
      best = o;
      bestScore = s;
    }
  }
  return best;
}

/** The share the ask drops by in the second FA turn (docs/02 §7.4: 5–15%). */
export function secondTurnDrop(rng: Rng, eco: Economy): number {
  return rng.uniform(eco.fa.drop[0], eco.fa.drop[1]);
}

/** Position groups where the club has fewer players than the ideal, most short first. */
export function rosterNeeds(positions: readonly string[], eco: Economy): string[] {
  const have = new Map<string, number>();
  for (const p of positions) have.set(rosterGroup(p), (have.get(rosterGroup(p)) ?? 0) + 1);
  return Object.entries(eco.roster.ideal)
    .map(([g, n]) => ({ g, short: n - (have.get(g) ?? 0) }))
    .filter((x) => x.short > 0)
    .sort((a, b) => b.short - a.short || (a.g < b.g ? -1 : 1))
    .map((x) => x.g);
}

/** Position groups where the club has more players than the ideal. */
export function rosterSurplus(positions: readonly string[], eco: Economy): string[] {
  const have = new Map<string, number>();
  for (const p of positions) have.set(rosterGroup(p), (have.get(rosterGroup(p)) ?? 0) + 1);
  return Object.entries(eco.roster.ideal)
    .filter(([g, n]) => (have.get(g) ?? 0) > n)
    .map(([g]) => g)
    .sort();
}
