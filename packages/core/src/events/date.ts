/**
 * An outing (docs/02 §11.9, T6-10): whether she says yes (her level, a spot she dislikes), and how
 * much she enjoys it (the tastes of her personality, the spots her profile likes or dislikes, the
 * level, a little luck). Pure; the draws on the event stream (`hash64(seed, 'date', …)`).
 * @see docs/02_gdd.md §11.9
 */
import { hash64 } from '@etoile/engine';
import type { DateReaction, Dates } from '@etoile/content';

export interface DatePartner {
  readonly playerId: string;
  readonly personality: string;
  /** Affinity level with the GM (1–5). */
  readonly level: number;
  readonly likes?: readonly string[];
  readonly dislikes?: readonly string[];
}

export interface DateResult {
  readonly accepted: boolean;
  readonly reaction?: DateReaction;
  /** The line's index (in `dates.lines[reaction or REFUSE]`). */
  readonly line: number;
  readonly score: number;
}

const unit = (seed: bigint, ...parts: readonly (string | number)[]) => Number(hash64(seed, 'date', ...parts) % 1000000n) / 1000000;

/** @see docs/02 §11.9 */
export function dateResult(o: { readonly seed: bigint; readonly date: string; readonly slot: string; readonly partner: DatePartner; readonly spot: string; readonly invited?: boolean }, dates: Dates): DateResult {
  const spot = dates.spots.find((x) => x.id === o.spot);
  if (!spot) throw new Error(`unknown spot ${o.spot}`);
  const r = dates.rules;
  const p = o.partner;
  const dislikes = p.dislikes?.includes(spot.id) ?? false;
  const likes = p.likes?.includes(spot.id) ?? false;
  const key = [o.date, o.slot, p.playerId, spot.id] as const;
  const accept = Math.min(1, r.acceptBase + (p.level - 1) * r.acceptPerLevel - (dislikes ? r.acceptDislike : 0));
  // She asked herself (a promise, T15-04): no answer to wait for.
  if (!o.invited && unit(o.seed, 'accept', ...key) >= accept)
    return { accepted: false, line: Math.floor(unit(o.seed, 'line', ...key) * dates.lines.REFUSE.length), score: 0 };
  const tastes = dates.tastes[p.personality as keyof Dates['tastes']] ?? {};
  const score =
    spot.tags.reduce((s, t) => s + (tastes[t] ?? 0), 0) +
    (likes ? r.likeBonus : 0) -
    (dislikes ? r.dislikePenalty : 0) +
    (p.level - 1) * r.levelBonus +
    (unit(o.seed, 'luck', ...key) * 2 - 1) * r.luck;
  const reaction: DateReaction = score >= r.great ? 'GREAT' : score >= r.good ? 'GOOD' : score >= r.ok ? 'OK' : 'BAD';
  return { accepted: true, reaction, line: Math.floor(unit(o.seed, 'line', ...key) * dates.lines[reaction].length), score };
}
