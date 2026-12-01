/**
 * In-game energy (cost per play on the field, recovery on the sideline), substitutions by
 * energy and injuries (the depth chart seen by the lineup), and injuries on contact.
 * @see docs/03_football_engine.md §11.8, §12.1, §12.3
 */
import type { BalanceConfig, FatigueGroup } from '@etoile/content';
import type { Rng } from '../rng/index.ts';
import {
  SLOT_POSITION,
  type PlayerId,
  type PlayerSnapshot,
  type Position,
  type Slot,
  type TeamSnapshot,
} from './types.ts';

const GROUP: Readonly<Record<Position, FatigueGroup | null>> = {
  QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE', OT: 'OL', OG: 'OL', C: 'OL',
  DE: 'DL', DT: 'DL', OLB: 'LB', ILB: 'LB', CB: 'CB', S: 'S', K: null, P: null,
}; // prettier-ignore

const OFFENSE_GROUPS: ReadonlySet<FatigueGroup> = new Set(['QB', 'RB', 'WR', 'TE', 'OL']);

/** The player's fatigue group by his own position (kickers: none). */
export function fatigueGroup(p: PlayerSnapshot): FatigueGroup | null {
  return GROUP[p.position];
}

export type HeavyCost = keyof BalanceConfig['fatigue']['special'];

/**
 * Energy one play costs (§12.1): BASE_COST of the group (or the heavy case: pass rush, deep
 * coverage, deep route, carry, scramble) × (costBase − STA / costStaDiv).
 */
export function playCost(
  p: PlayerSnapshot,
  heavy: HeavyCost | null,
  balance: BalanceConfig,
): number {
  const F = balance.fatigue;
  const g = fatigueGroup(p);
  if (!g) return 0;
  const base = heavy ? F.special[heavy] : F.baseCost[g];
  return base * (F.costBase - p.attrs.STA / F.costStaDiv);
}

/** Energy back per play on the sideline: sidelineRecovery × (recoveryBase + STA / recoveryStaDiv). */
export function recoveryPerPlay(p: PlayerSnapshot, balance: BalanceConfig): number {
  const F = balance.fatigue;
  return F.sidelineRecovery * (F.recoveryBase + p.attrs.STA / F.recoveryStaDiv);
}

export interface Availability {
  /** Energy 0–100 by player (missing = 100). */
  readonly energy: ReadonlyMap<PlayerId, number>;
  /** Out for the rest of the game. */
  readonly injured: ReadonlySet<PlayerId>;
  /** Players resting (updated in place: in under the threshold, out at threshold + returnMargin). */
  readonly resting: Set<PlayerId>;
  readonly balance: BalanceConfig;
}

/**
 * The team as the lineup should see it now (§11.8): injured players removed; resting players
 * (under the group's substitution threshold, shifted by the unit's rotation policy; back at
 * threshold + returnMargin) moved behind everyone else; a slot with nobody left gets every
 * healthy player by position fit (best first). Players' order otherwise as in the depth chart.
 */
export function availableTeam(team: TeamSnapshot, a: Availability): TeamSnapshot {
  const F = a.balance.fatigue;
  const rotation = team.rotation ?? { offense: 'STANDARD', defense: 'STANDARD' };
  for (const p of team.players) {
    const g = fatigueGroup(p);
    if (!g) continue;
    const policy = OFFENSE_GROUPS.has(g) ? rotation.offense : rotation.defense;
    const threshold = F.subThreshold[g] + F.rotationShift[policy];
    const e = a.energy.get(p.id) ?? 100;
    if (e < threshold) a.resting.add(p.id);
    else if (a.resting.has(p.id) && e >= threshold + F.returnMargin) a.resting.delete(p.id);
  }
  const byId = new Map(team.players.map((p) => [p.id, p]));
  const healthy = team.players.filter((p) => !a.injured.has(p.id));
  const depth: Partial<Record<Slot, PlayerId[]>> = {};
  for (const [slot, ids] of Object.entries(team.depth) as [Slot, readonly PlayerId[]][]) {
    const ok = ids.filter((id) => !a.injured.has(id) && byId.has(id));
    const fresh = ok.filter((id) => !a.resting.has(id));
    const tired = ok.filter((id) => a.resting.has(id));
    const position = SLOT_POSITION[slot];
    const fallback = healthy
      .filter((p) => !ok.includes(p.id) && GROUP[p.position] !== null)
      .sort(
        (x, y) =>
          (position ? (y.fit[position] ?? 0) - (x.fit[position] ?? 0) : 0) ||
          (x.id < y.id ? -1 : x.id > y.id ? 1 : 0),
      )
      .map((p) => p.id);
    depth[slot] = [...fresh, ...tired, ...fallback];
  }
  return { ...team, depth };
}

/**
 * Injury chance for one player in one contact (§12.3): base × (injBase − INJ / injDiv) ×
 * (1 + (fatigueBelow − energy) / fatigueDiv under fatigueBelow) × settings rate.
 */
export function injuryChance(
  p: PlayerSnapshot,
  energy: number,
  balance: BalanceConfig,
  rate: number,
): number {
  const I = balance.injury;
  const tired = energy < I.fatigueBelow ? 1 + (I.fatigueBelow - energy) / I.fatigueDiv : 1;
  return Math.max(0, I.base * (I.injBase - p.attrs.INJ / I.injDiv) * tired * rate);
}

/** Weeks out for an injury (0 = the rest of this game only; 99 = the season). Two draws. */
export function injuryWeeks(rng: Rng, balance: BalanceConfig): number {
  const S = balance.injury.severity;
  const total = S.reduce((t, s) => t + s.share, 0);
  let r = rng.next() * total;
  let pick = S[S.length - 1]!;
  for (const s of S) {
    r -= s.share;
    if (r < 0) {
      pick = s;
      break;
    }
  }
  return rng.int(pick.weeks.min, pick.weeks.max);
}
