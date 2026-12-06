/**
 * The home's team ranks (ADR-016, T12-03, docs/06 §4.0): five values 1–99 read from what the team
 * already is — the starters' OVR by side (weighted as the TSI, docs/05 §3), the kickers, the
 * backups behind the starters and the scheme familiarity — with the squad's fatigue and morale.
 * Display only: nothing reads them back.
 * @see docs/06_ui_ux.md §4.0
 * @see docs/05_balance.md §3
 */
import { TSI_WEIGHTS, type PlayerSnapshot, type Slot, type TeamSnapshot } from '@etoile/engine';

export const HOME_RANK_KEYS = ['OFF', 'DEF', 'KICK', 'DEPTH', 'TACTICS'] as const;
export type HomeRankKey = (typeof HOME_RANK_KEYS)[number];

type Group = { readonly w: number; readonly slots: readonly Slot[] };
const OFFENSE: readonly Group[] = [
  { w: TSI_WEIGHTS.QB, slots: ['QB'] },
  { w: TSI_WEIGHTS.OL, slots: ['LT', 'LG', 'C', 'RG', 'RT'] },
  { w: TSI_WEIGHTS.WR, slots: ['X', 'Z', 'SL'] },
  { w: TSI_WEIGHTS.RB, slots: ['RB'] },
  { w: TSI_WEIGHTS.TE, slots: ['Y'] },
];
const DEFENSE: readonly Group[] = [
  { w: TSI_WEIGHTS.DL, slots: ['DE_L', 'DT_L', 'DT_R', 'DE_R'] },
  { w: TSI_WEIGHTS.LB, slots: ['OLB_L', 'MLB', 'OLB_R'] },
  { w: TSI_WEIGHTS.CB, slots: ['CB1', 'CB2', 'CB3'] },
  { w: TSI_WEIGHTS.S, slots: ['FS', 'SS'] },
];
const KICKERS: readonly Slot[] = ['K', 'P'];

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const clamp = (x: number) => Math.min(99, Math.max(1, Math.round(x)));

/**
 * The five ranks' values (1–99): offense, defense, kicking, depth (the first backup of each
 * starting slot) and the tactics (the mean of the offense's and the defense's familiarity).
 * @see docs/06_ui_ux.md §4.0
 */
export function homeTeamRatings(
  team: TeamSnapshot,
  ovr: (p: PlayerSnapshot) => number,
  familiarity: { readonly OFF: number; readonly DEF: number },
): Readonly<Record<HomeRankKey, number>> {
  const byId = new Map(team.players.map((p) => [p.id, p]));
  const at = (slot: Slot, i: number) => {
    const id = team.depth[slot]?.[i];
    return id === undefined ? undefined : byId.get(id);
  };
  const side = (groups: readonly Group[]) => {
    let sum = 0;
    let w = 0;
    for (const g of groups) {
      const ps = [...new Set(g.slots.map((s) => at(s, 0)).filter((p) => p !== undefined))];
      if (!ps.length) continue;
      sum += g.w * mean(ps.map(ovr));
      w += g.w;
    }
    return w ? sum / w : 0;
  };
  // A starter anywhere (a returner too) is not a backup.
  const starters = new Set(Object.values(team.depth).map((ids) => ids?.[0]));
  const backups = [...OFFENSE, ...DEFENSE]
    .flatMap((g) => g.slots)
    .map((s) => at(s, 1))
    .filter((p) => p !== undefined && !starters.has(p.id));
  return {
    OFF: clamp(side(OFFENSE)),
    DEF: clamp(side(DEFENSE)),
    KICK: clamp(mean(KICKERS.map((s) => at(s, 0)).filter((p) => p !== undefined).map(ovr))),
    DEPTH: clamp(mean([...new Map(backups.map((p) => [p!.id, p!])).values()].map(ovr))),
    TACTICS: clamp((familiarity.OFF + familiarity.DEF) / 2),
  };
}

/** The morale's face (1 worst … 5 best) from the squad's mean morale (0–100). */
export function moraleFace(morale: number): 1 | 2 | 3 | 4 | 5 {
  return morale >= 80 ? 5 : morale >= 60 ? 4 : morale >= 40 ? 3 : morale >= 20 ? 2 : 1;
}
