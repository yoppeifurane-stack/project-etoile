/**
 * 「今日の鍵」 (T20-01, docs/02 §17.4): before watching a game the GM picks one of three cards — the
 * coach's plan (the current plan with every recommendation of `planAdvice` applied) and the two named
 * keys of `content/gameplan_keys.json` that lean another way. A key only sets game-plan settings: the
 * engine gets no bonus and there is no matchup table (CLAUDE.md rule 5). The chosen plan is used for
 * that game only; the saved plan is not touched.
 * @see docs/02_gdd.md §17.4
 */
import type { DefensePlan, OffensePlan, PlayerSnapshot, TeamSnapshot } from '@etoile/engine';
import type { GameplanKey, GameplanKeys, KeyLean } from '@etoile/content';
import type { Advice } from './plan-advice.ts';

/** The two halves of a game plan a key changes. */
export interface KeyPlan {
  readonly plan: OffensePlan;
  readonly defensePlan: DefensePlan;
}

/** A card of 「今日の鍵」: `COACH` or a key's id, the way it leans, the plan it plays. */
export interface MatchKeyOption extends KeyPlan {
  readonly id: string;
  readonly lean: KeyLean;
}

/**
 * The current plan with every recommendation applied, in their order.
 * @see docs/06 §4.6 「推奨を適用」
 */
export function coachPlan(p: KeyPlan, advice: readonly Advice[]): KeyPlan {
  return advice.reduce<KeyPlan>(
    (acc, a) => ({ plan: { ...acc.plan, ...a.plan }, defensePlan: { ...acc.defensePlan, ...a.defensePlan } }),
    p,
  );
}

/**
 * A key on a plan: the settings it names replace the plan's, the rest stay.
 * @see docs/02 §17.4
 */
export function applyKey(p: KeyPlan, k: GameplanKey): KeyPlan {
  const set = <T extends object>(x: object) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as Partial<T>;
  return { plan: { ...p.plan, ...set<OffensePlan>(k.offense) }, defensePlan: { ...p.defensePlan, ...set<DefensePlan>(k.defense) } };
}

/**
 * The three cards: the coach's plan first, then the keys whose lean differs from its (a pass ratio
 * of `passLeanFrom` or more leans to the pass), in the content's order.
 * @see docs/02 §17.4
 */
export function matchKeyOptions(p: KeyPlan, advice: readonly Advice[], keys: GameplanKeys): MatchKeyOption[] {
  const coach = coachPlan(p, advice);
  const lean: KeyLean = coach.plan.passRatio >= keys.passLeanFrom ? 'PASS' : 'RUN';
  return [
    { id: 'COACH', lean, ...coach },
    ...keys.keys.filter((k) => k.lean !== lean).slice(0, 2).map((k) => ({ id: k.id, lean: k.lean, ...applyKey(p, k) })),
  ];
}

/** The players a unit counts: positions and how many of the best. */
const UNITS: Readonly<Record<KeyLean, readonly { readonly positions: readonly string[]; readonly n: number }[]>> = {
  PASS: [
    { positions: ['QB'], n: 1 },
    { positions: ['WR'], n: 2 },
    { positions: ['TE'], n: 1 },
  ],
  RUN: [
    { positions: ['RB'], n: 1 },
    { positions: ['OT', 'OG', 'C'], n: 5 },
  ],
  DEFENSE: [{ positions: ['DE', 'DT', 'OLB', 'ILB', 'CB', 'S'], n: 11 }],
};

/**
 * Each unit's mean OVR (the best players of its positions) and the strongest — 「こちらの強み」.
 * A tie goes to the first of PASS, RUN, DEFENSE.
 * @see docs/02 §17.4
 */
export function clubStrength(team: TeamSnapshot, ovr: (p: PlayerSnapshot) => number): { readonly units: Readonly<Record<KeyLean, number>>; readonly best: KeyLean } {
  const units = {} as Record<KeyLean, number>;
  for (const lean of ['PASS', 'RUN', 'DEFENSE'] as const) {
    const vals: number[] = [];
    for (const g of UNITS[lean]) {
      const ps = team.players
        .filter((x) => g.positions.includes(x.position))
        .map(ovr)
        .sort((a, b) => b - a)
        .slice(0, g.n);
      vals.push(...ps);
    }
    units[lean] = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
  }
  const best = (['PASS', 'RUN', 'DEFENSE'] as const).reduce((a, b) => (units[b] > units[a] ? b : a));
  return { units, best };
}
