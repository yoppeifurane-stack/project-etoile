/**
 * Team Strength Index (TSI) for tests and the pre-match comparison; the engine never reads it.
 * Until the display OVR exists (T2-01, docs/04 §4), a player's OVR is the mean of his 48
 * attributes (`provisionalOvr`); it equals the real OVR whenever all attributes are equal,
 * which is the case for the shifted rosters of `pnpm strength-curve`.
 * @see docs/05_balance.md §3, docs/03_football_engine.md §14.2
 */
import { ATTR_CODES } from '../team/attrs.ts';
import { DEFAULT_COACH, type PlayerSnapshot, type Slot, type TeamSnapshot } from '../team/types.ts';

/** The weights of docs/05 §3 (sum 1). */
export const TSI_WEIGHTS = {
  QB: 0.18, OL: 0.14, WR: 0.12, RB: 0.04, TE: 0.04, DL: 0.14, LB: 0.08, CB: 0.12, S: 0.08,
  KP: 0.02, HC: 0.04,
} as const; // prettier-ignore

/** The starting slots of each group (base offense and the 4-3 base defense). */
const GROUP_SLOTS: Readonly<Record<Exclude<keyof typeof TSI_WEIGHTS, 'HC'>, readonly Slot[]>> = {
  QB: ['QB'], OL: ['LT', 'LG', 'C', 'RG', 'RT'], WR: ['X', 'Z', 'SL'], RB: ['RB'], TE: ['Y'],
  DL: ['DE_L', 'DT_L', 'DT_R', 'DE_R'], LB: ['OLB_L', 'MLB', 'OLB_R'], CB: ['CB1', 'CB2', 'CB3'],
  S: ['FS', 'SS'], KP: ['K', 'P'],
}; // prettier-ignore

/** Mean of the 48 attributes (stand-in for the display OVR of T2-01). @see docs/04 §4.1 */
export function provisionalOvr(p: PlayerSnapshot): number {
  return ATTR_CODES.reduce((s, c) => s + p.attrs[c], 0) / ATTR_CODES.length;
}

/**
 * TSI = Σ weight × mean OVR of the group's starters (first in the depth chart of each slot)
 * + 0.04 × the head coach's mean rating. Abilities are not included. @see docs/05 §3
 */
export function teamStrength(
  team: TeamSnapshot,
  ovr: (p: PlayerSnapshot) => number = provisionalOvr,
): number {
  const byId = new Map(team.players.map((p) => [p.id, p]));
  let tsi = 0;
  for (const [group, slots] of Object.entries(GROUP_SLOTS) as [
    keyof typeof GROUP_SLOTS,
    readonly Slot[],
  ][]) {
    const ids = [...new Set(slots.map((s) => team.depth[s]?.[0]).filter((x) => x !== undefined))];
    const players = ids.map((id) => byId.get(id)).filter((p) => p !== undefined);
    if (players.length === 0) continue;
    tsi += TSI_WEIGHTS[group] * (players.reduce((s, p) => s + ovr(p), 0) / players.length);
  }
  const coach = Object.values(team.coach ?? DEFAULT_COACH);
  return tsi + TSI_WEIGHTS.HC * (coach.reduce((s, x) => s + x, 0) / coach.length);
}

const clampRating = (x: number) => Math.min(99, Math.max(1, x));

/**
 * The team with every attribute and coach rating moved by `d` (kept within 1–99): `d` TSI
 * points stronger while no rating hits a bound. @see docs/05 §3, docs/03 §14.2
 */
export function shiftedTeam(team: TeamSnapshot, d: number): TeamSnapshot {
  const coach = team.coach ?? DEFAULT_COACH;
  return {
    ...team,
    players: team.players.map((p) => ({
      ...p,
      attrs: Object.fromEntries(
        ATTR_CODES.map((c) => [c, clampRating(p.attrs[c] + d)]),
      ) as typeof p.attrs,
    })),
    coach: {
      offPlaycalling: clampRating(coach.offPlaycalling + d),
      defPlaycalling: clampRating(coach.defPlaycalling + d),
      adaptability: clampRating(coach.adaptability + d),
      gameManagement: clampRating(coach.gameManagement + d),
      discipline: clampRating(coach.discipline + d),
    },
  };
}

/** Win % of the stronger team by TSI difference at a neutral site (docs/03 §14.2). */
export const STRENGTH_TARGETS: readonly {
  readonly diff: number;
  readonly min: number;
  readonly max: number;
}[] = [
  { diff: 0, min: 50, max: 50 },
  { diff: 3, min: 57, max: 60 },
  { diff: 6, min: 64, max: 68 },
  { diff: 10, min: 73, max: 78 },
  { diff: 15, min: 82, max: 88 },
];
