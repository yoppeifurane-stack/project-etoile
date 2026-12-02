/**
 * Chemistry over a season (docs/04 §11.2, T2-09): the pairs that count (quarterback–receivers,
 * neighbouring linemen, linebackers, corners–safeties), their starting value, the gain for each
 * snap played together, and the weekly decay of pairs that did not play together.
 * Practice, learning points and events come with the weekly loop (Phase 4).
 * @see docs/04_players_abilities.md §11
 */
import type { BalanceConfig } from '@etoile/content';
import {
  pairKey,
  type MatchResult,
  type PlayerId,
  type Slot,
  type TeamSnapshot,
} from '@etoile/engine';

const RECEIVERS = new Set(['RB', 'FB', 'WR', 'TE']);
const LBS = new Set(['OLB', 'ILB']);
const LINE: readonly Slot[] = ['LT', 'LG', 'C', 'RG', 'RT'];

/** The pairs that count on a roster, by pairKey. @see docs/04 §11.1 */
export function chemistryPairs(team: TeamSnapshot): string[] {
  const by = (pred: (pos: string) => boolean) =>
    team.players.filter((p) => pred(p.position)).map((p) => p.id);
  const qbs = by((p) => p === 'QB');
  const receivers = by((p) => RECEIVERS.has(p));
  const ol = by((p) => p === 'OT' || p === 'OG' || p === 'C');
  const lbs = by((p) => LBS.has(p));
  const cbs = by((p) => p === 'CB');
  const ss = by((p) => p === 'S');
  const keys = new Set<string>();
  const cross = (a: string[], b: string[]) => {
    for (const x of a) for (const y of b) if (x !== y) keys.add(pairKey(x, y));
  };
  cross(qbs, receivers);
  cross(ol, ol);
  cross(lbs, lbs);
  cross(cbs, ss);
  return [...keys].sort();
}

/** Every pair at `chemistry.initial` (new teammates). */
export function startingChemistry(
  team: TeamSnapshot,
  balance: BalanceConfig,
): Record<string, number> {
  return Object.fromEntries(chemistryPairs(team).map((k) => [k, balance.chemistry.initial]));
}

/**
 * Chemistry after a match for `team` (the HOME or AWAY side of `match`): every snap on which both
 * players of a pair were on the field in their roles adds gain × (1 − value / gainCap). Linemen
 * count as a pair only when they are neighbours in the depth chart's line. Returns the new values
 * and the pairs that played together.
 */
export function chemistryAfterMatch(
  team: TeamSnapshot,
  values: Readonly<Record<string, number>>,
  match: MatchResult,
  balance: BalanceConfig,
): { values: Record<string, number>; together: Set<string> } {
  const K = balance.chemistry;
  const out: Record<string, number> = { ...values };
  const together = new Set<string>();
  const pos = new Map(team.players.map((p) => [p.id, p.position]));
  const starters = LINE.map((s) => team.depth[s]?.[0]);
  const neighbours = new Set<string>();
  for (let i = 0; i + 1 < starters.length; i++) {
    const a = starters[i];
    const b = starters[i + 1];
    if (a && b) neighbours.add(pairKey(a, b));
  }
  const related = (a: PlayerId, b: PlayerId): boolean => {
    const pa = pos.get(a);
    const pb = pos.get(b);
    if (!pa || !pb) return false;
    if (pa === 'QB' || pb === 'QB') return RECEIVERS.has(pa === 'QB' ? pb : pa);
    if (LBS.has(pa) && LBS.has(pb)) return true;
    if ((pa === 'CB' && pb === 'S') || (pa === 'S' && pb === 'CB')) return true;
    return neighbours.has(pairKey(a, b));
  };
  for (const play of match.plays) {
    if (play.kind !== 'RUN' && play.kind !== 'PASS') continue;
    const mine = (play.participants ?? []).filter((id) => pos.has(id)).sort();
    for (let i = 0; i < mine.length; i++)
      for (let j = i + 1; j < mine.length; j++) {
        if (!related(mine[i]!, mine[j]!)) continue;
        const k = pairKey(mine[i]!, mine[j]!);
        const v = out[k] ?? K.initial;
        out[k] = v + K.gain * (1 - v / K.gainCap);
        together.add(k);
      }
  }
  return { values: out, together };
}

/** The weekly decay: pairs that did not play together lose `chemistry.decay` (not below 0). */
export function chemistryDecay(
  values: Readonly<Record<string, number>>,
  together: ReadonlySet<string>,
  balance: BalanceConfig,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(values).map(([k, v]) => [
      k,
      together.has(k) ? v : Math.max(0, v - balance.chemistry.decay),
    ]),
  );
}
