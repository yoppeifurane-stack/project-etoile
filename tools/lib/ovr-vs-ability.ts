/**
 * "OVR 80, no ability" against "OVR 75 with one Elite" (docs/05 §4.2; M2 ③; T2-12). Each version of
 * the player plays on a standard roster against a standard roster (same seeds, neutral site, home
 * and away in turn); the roster's own scheme varies. The question: does the better version change
 * with the scheme? The standard roster has every attribute 70 (OVR 70), so the two versions are
 * the starter with +10 and with +5 and the ability.
 * @see docs/05_balance.md §4.2
 */
import type { AbilityDef, LoadedContent, Position } from '../../packages/content/src/index.ts';
import {
  DEFAULT_DEFENSE_PLAN,
  DEFAULT_OFFENSE_PLAN,
  standardTeam,
  type DefensePlan,
  type OffensePlan,
  type TeamSnapshot,
} from '../../packages/engine/src/index.ts';
import { holdersFor, pairedDiff, prepared, runAb, type AbRun } from './ability-ab.ts';

export type Side = 'offense' | 'defense';

/** Scheme presets by side: the part of the game plan they change (docs/02 §9.4). */
export const SCHEMES: {
  readonly offense: Readonly<Record<string, Partial<OffensePlan>>>;
  readonly defense: Readonly<Record<string, Partial<DefensePlan>>>;
} = {
  offense: {
    AIR_RAID: { passRatio: 65, deepShots: 'HIGH' },
    BALANCED: {},
    GROUND: { passRatio: 35, deepShots: 'LOW' },
  },
  defense: {
    MAN_PRESSURE: { coverageLean: 'MAN', blitzRate: 0.35 },
    BALANCED: {},
    ZONE: { coverageLean: 'ZONE', blitzRate: 0.1 },
  },
};

const DEFENSE: ReadonlySet<Position> = new Set(['DE', 'DT', 'OLB', 'ILB', 'CB', 'S']);

/** The side of the ability's first position (K and P count as offense: their own plan). */
export function sideOf(a: AbilityDef): Side {
  return DEFENSE.has(a.positions[0]!) ? 'defense' : 'offense';
}

/** The team with one side's plan replaced by the preset. */
export function withScheme(team: TeamSnapshot, side: Side, scheme: string): TeamSnapshot {
  if (side === 'offense') {
    const s = SCHEMES.offense[scheme];
    if (!s) throw new Error(`unknown offense scheme ${scheme}`);
    return { ...team, plan: { ...(team.plan ?? DEFAULT_OFFENSE_PLAN), ...s } };
  }
  const s = SCHEMES.defense[scheme];
  if (!s) throw new Error(`unknown defense scheme ${scheme}`);
  return { ...team, defensePlan: { ...(team.defensePlan ?? DEFAULT_DEFENSE_PLAN), ...s } };
}

export interface Comparison {
  readonly abilityId: string;
  readonly scheme: string;
  readonly ovr80: AbRun;
  readonly elite75: AbRun;
  /** Point margin of the Elite version minus the OVR 80 version (paired by seed). */
  readonly margin: { readonly mean: number; readonly se: number };
  /** Win % of the Elite version minus the OVR 80 version. */
  readonly win: number;
}

/** Plays both versions `n` times in one scheme. @see docs/05 §4.2 */
export function compareOvrAbility(
  c: LoadedContent,
  abilityId: string,
  scheme: string,
  n: number,
  seed0: bigint,
): Comparison {
  const a = c.abilities.find((x) => x.id === abilityId);
  if (!a) throw new Error(`unknown ability ${abilityId}`);
  if (a.category !== 'POSITIVE') throw new Error(`${abilityId} is not a positive ability`);
  const side = sideOf(a);
  const holder = holdersFor(a, c.abilities, standardTeam('X'))[0]!.playerId.slice(2);
  const make = (abilities: string[], points: number) => (tid: string) =>
    withScheme(
      prepared(standardTeam(tid), [{ playerId: `${tid}-${holder}`, abilities }], {
        playerId: `${tid}-${holder}`,
        points,
      }),
      side,
      scheme,
    );
  const ovr80 = runAb(c, make([], 10), n, seed0, [abilityId]);
  const elite75 = runAb(c, make([abilityId], 5), n, seed0, [abilityId]);
  return {
    abilityId,
    scheme,
    ovr80,
    elite75,
    margin: pairedDiff(ovr80.margins, elite75.margins),
    win: (100 * (elite75.wins - ovr80.wins)) / n,
  };
}

/**
 * The verdict over schemes: "flips" when the Elite version is ahead (by the mean margin) in one
 * scheme and behind in another; "clear" adds that both signs are beyond two standard errors.
 */
export function flipVerdict(
  rows: readonly Pick<Comparison, 'margin'>[],
): 'clear flip' | 'flip' | 'elite' | 'ovr' {
  const up = rows.filter((r) => r.margin.mean > 0);
  const down = rows.filter((r) => r.margin.mean < 0);
  if (up.length > 0 && down.length > 0) {
    const sig = (r: Pick<Comparison, 'margin'>) => Math.abs(r.margin.mean) > 2 * r.margin.se;
    return up.some(sig) && down.some(sig) ? 'clear flip' : 'flip';
  }
  return up.length > 0 ? 'elite' : 'ovr';
}
