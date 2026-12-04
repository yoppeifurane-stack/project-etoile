/**
 * The coach's recommendations against the next opponent (docs/06 §4.6–4.7 「コーチの推奨」,
 * docs/02 §9.4 「推奨対策」): simple rules on the opponent's expected calls (`plan-preview.ts`) and
 * players. Each one is a change to the user's plan that 「推奨を適用」 applies. They only suggest
 * settings: the match itself has no matchup table (CLAUDE.md rule 5); what a setting does comes from
 * the engine's mechanisms.
 * @see docs/06_ui_ux.md §4.6
 */
import type {
  DefensePlan,
  OffensePlan,
  PlayerId,
  PlayerSnapshot,
  TeamSnapshot,
} from '@etoile/engine';
import type { DefensePreview, OffensePreview } from './plan-preview.ts';

/** Where the rules switch (percent of calls, rating points). */
export const ADVICE_LIMITS = {
  /** Opponent blitzes at least this often → quick game (fewer deep shots). */
  blitzPct: 28,
  /** Single-high coverages at least this share → pass more. */
  singleHighPct: 65,
  /** Two-high coverages at least this share → run more. */
  twoHighPct: 50,
  /** Pass ratio step. */
  passStep: 8,
  /** Opponent WR1 this much better (OVR) than his WR2 → CB shadow. */
  wr1Gap: 4,
  /** Opponent QB speed at least this → QB spy. */
  qbSpeed: 80,
  /** Opponent runs at least / at most this share → single-high / two-high shell. */
  runHeavyPct: 50,
  passHeavyRunPct: 38,
} as const;

const SINGLE_HIGH = new Set(['C0', 'C1', 'C3', 'FZ3', 'C3D']);
const TWO_HIGH = new Set(['C2', 'C4', 'C2M', 'C2T', 'C6']);

export type AdviceId =
  | 'QUICK_VS_BLITZ'
  | 'PASS_VS_SINGLE_HIGH'
  | 'RUN_VS_TWO_HIGH'
  | 'FEATURE_BEST'
  | 'SHADOW_WR1'
  | 'SPY_QB'
  | 'SINGLE_HIGH_VS_RUN'
  | 'TWO_HIGH_VS_PASS';

export interface Advice {
  readonly id: AdviceId;
  /** The player named in the text (featured receiver, shadowed receiver, spy). */
  readonly player?: PlayerId;
  readonly plan?: Partial<OffensePlan>;
  readonly defensePlan?: Partial<DefensePlan>;
}

export interface AdviceInput {
  readonly own: TeamSnapshot;
  readonly opponent: TeamSnapshot;
  readonly oppOffense: OffensePreview;
  readonly oppDefense: DefensePreview;
  /** OVR at the player's own position (core `ovr`). */
  readonly ovr: (p: PlayerSnapshot) => number;
}

const share = (p: DefensePreview, ids: ReadonlySet<string>) =>
  p.coverages.filter((x) => ids.has(x.coverage)).reduce((a, x) => a + x.pct, 0);

/** The best players of some positions, best first (ties by id). */
function best(
  team: TeamSnapshot,
  positions: readonly string[],
  key: (p: PlayerSnapshot) => number,
) {
  return team.players
    .filter((p) => positions.includes(p.position))
    .sort((a, b) => key(b) - key(a) || (a.id < b.id ? -1 : 1));
}

/** All the recommendations that apply, offense first, in a fixed order. */
export function planAdvice(input: AdviceInput): Advice[] {
  const { own, opponent, oppOffense, oppDefense, ovr } = input;
  const L = ADVICE_LIMITS;
  const plan = own.plan;
  const ratio = plan?.passRatio ?? 50;
  const out: Advice[] = [];
  if (oppDefense.blitzPct >= L.blitzPct && plan?.deepShots !== 'LOW')
    out.push({ id: 'QUICK_VS_BLITZ', plan: { deepShots: 'LOW' } });
  if (share(oppDefense, SINGLE_HIGH) >= L.singleHighPct && ratio < 70)
    out.push({ id: 'PASS_VS_SINGLE_HIGH', plan: { passRatio: Math.min(70, ratio + L.passStep) } });
  else if (share(oppDefense, TWO_HIGH) >= L.twoHighPct && ratio > 30)
    out.push({ id: 'RUN_VS_TWO_HIGH', plan: { passRatio: Math.max(30, ratio - L.passStep) } });
  if ((plan?.featured.length ?? 0) === 0) {
    const r = best(own, ['WR', 'TE'], ovr)[0];
    if (r) out.push({ id: 'FEATURE_BEST', player: r.id, plan: { featured: [r.id] } });
  }
  const wrs = best(opponent, ['WR'], ovr);
  if (wrs.length >= 2 && ovr(wrs[0]!) - ovr(wrs[1]!) >= L.wr1Gap && !own.defensePlan?.cbShadow)
    out.push({ id: 'SHADOW_WR1', player: wrs[0]!.id, defensePlan: { cbShadow: wrs[0]!.id } });
  const qbId = opponent.depth.QB?.[0];
  const qb = opponent.players.find((p) => p.id === qbId);
  if (qb && qb.attrs.SPD >= L.qbSpeed && !own.defensePlan?.qbSpy) {
    const spy = best(own, ['ILB', 'OLB'], (p) => p.attrs.SPD)[0];
    if (spy) out.push({ id: 'SPY_QB', player: spy.id, defensePlan: { qbSpy: spy.id } });
  }
  const shell = own.defensePlan?.shellLean ?? 'BALANCED';
  if (oppOffense.runPct >= L.runHeavyPct && shell !== 'SINGLE_HIGH')
    out.push({ id: 'SINGLE_HIGH_VS_RUN', defensePlan: { shellLean: 'SINGLE_HIGH' } });
  else if (oppOffense.runPct <= L.passHeavyRunPct && shell !== 'TWO_HIGH')
    out.push({ id: 'TWO_HIGH_VS_PASS', defensePlan: { shellLean: 'TWO_HIGH' } });
  return out;
}
