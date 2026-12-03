/**
 * The weekly practice (T4-04): the team's plan (intensity, focus, unit drills), each player's menu,
 * and what they do to growth, season fatigue and the injury chance. Pure; the numbers are
 * content/development.json `practice`.
 * @see docs/02_gdd.md §9.6, docs/06_ui_ux.md §4.8
 */
import type { Development, Drill, Focus, Intensity, Menu } from '@etoile/content';
import { ATTR_CODES, type AttrCode, type Attrs, type Position } from '@etoile/engine';

export interface PracticePlan {
  readonly intensity: Intensity;
  readonly focus: Focus;
  readonly drills: readonly Drill[];
  /** 「コーチに任せる」 */
  readonly auto: boolean;
}

export const OFFENSE_POSITIONS: ReadonlySet<Position> = new Set([
  'QB', 'RB', 'FB', 'WR', 'TE', 'OT', 'OG', 'C',
]); // prettier-ignore
export const DEFENSE_POSITIONS: ReadonlySet<Position> = new Set([
  'DE', 'DT', 'OLB', 'ILB', 'CB', 'S',
]); // prettier-ignore

/** The menus a coach picks from by position (the weakest of them). */
const MENUS_BY_POSITION: Readonly<Record<Position, readonly Menu[]>> = {
  QB: ['ACCURACY', 'READ'],
  RB: ['SPEED', 'CATCH', 'STRENGTH'],
  FB: ['BLOCK', 'STRENGTH'],
  WR: ['ROUTE', 'CATCH', 'SPEED'],
  TE: ['CATCH', 'BLOCK', 'ROUTE'],
  OT: ['BLOCK', 'STRENGTH'],
  OG: ['BLOCK', 'STRENGTH'],
  C: ['BLOCK', 'STRENGTH', 'READ'],
  DE: ['TACKLE', 'STRENGTH', 'SPEED'],
  DT: ['TACKLE', 'STRENGTH'],
  OLB: ['TACKLE', 'SPEED', 'READ'],
  ILB: ['TACKLE', 'READ'],
  CB: ['READ', 'SPEED'],
  S: ['READ', 'TACKLE', 'SPEED'],
  K: ['STRENGTH'],
  P: ['STRENGTH'],
};

/** The plan the coach sets: LIGHT when the team is worn out, else NORMAL and BALANCED. */
export function autoPlan(teamFatigue: number, dev: Development): PracticePlan {
  return {
    intensity: teamFatigue >= dev.practice.autoLight ? 'LIGHT' : 'NORMAL',
    focus: 'BALANCED',
    drills: [],
    auto: true,
  };
}

/** The menu the coach gives a player: REST when worn out, else the weakest of the position's menus. */
export function autoMenu(
  p: { readonly position: Position; readonly fatigue: number; readonly attrs: Attrs },
  dev: Development,
): Menu {
  if (p.fatigue >= dev.practice.autoRest) return 'REST';
  const mean = (m: Menu) => {
    const codes = (dev.practice.menus[m] ?? []) as readonly AttrCode[];
    return codes.reduce((t, a) => t + p.attrs[a], 0) / Math.max(1, codes.length);
  };
  let best: Menu = MENUS_BY_POSITION[p.position][0]!;
  for (const m of MENUS_BY_POSITION[p.position]) if (mean(m) < mean(best)) best = m;
  return best;
}

export interface PracticeEffect {
  /** Practice experience × per attribute (0 = no practice). */
  readonly exp: Readonly<Record<AttrCode, number>>;
  /** Season fatigue added (negative = recovery). */
  readonly fatigue: number;
}

/** What a week of practice does for one player. @see docs/02 §9.6 */
export function practiceEffect(
  p: { readonly position: Position; readonly fastLearner: boolean },
  plan: PracticePlan,
  menu: Menu,
  dev: Development,
): PracticeEffect {
  const P = dev.practice;
  const I = P.intensity[plan.intensity]!;
  if (menu === 'REST')
    return {
      exp: Object.fromEntries(ATTR_CODES.map((a) => [a, 0])) as Record<AttrCode, number>,
      fatigue: Math.min(0, I.fatigue) - P.restFatigue,
    };
  const F = P.focus[plan.focus]!;
  const side = OFFENSE_POSITIONS.has(p.position)
    ? F.offense
    : DEFENSE_POSITIONS.has(p.position)
      ? F.defense
      : 1;
  const drilled = new Set(plan.drills.flatMap((d) => P.drills[d]?.attrs ?? []));
  const focus = new Set(P.menus[menu] ?? []);
  const base = I.exp * side * (p.fastLearner ? P.fastLearner : 1);
  const exp = {} as Record<AttrCode, number>;
  for (const a of ATTR_CODES) {
    const m = focus.size === 0 ? 1 : focus.has(a) ? P.menuFocus : P.menuOther;
    exp[a] = base * m * (drilled.has(a) ? P.drillExp : 1);
  }
  return { exp, fatigue: I.fatigue };
}

/**
 * The injury chance × in a game: season fatigue at or above `fatigue.high` and the intensity.
 * @see docs/02 §6.5, §9.6
 */
export function injuryFactor(fatigue: number, intensity: Intensity, dev: Development): number {
  return (
    (fatigue >= dev.fatigue.high ? dev.fatigue.injury : 1) * dev.practice.intensity[intensity]!.injury
  );
}

/**
 * The INJ that gives the engine's injury chance × `factor`: the chance is linear in
 * (injBase − INJ/injDiv) (docs/03 §12.3), so the game-day snapshot carries the factor without
 * changing the engine.
 */
export function injWithFactor(inj: number, factor: number, injBase: number, injDiv: number): number {
  return injDiv * (injBase - factor * (injBase - inj / injDiv));
}

/** Weekly experience a player can expect from practice (the mean over all attributes). */
export function expectedPractice(effect: PracticeEffect, dev: Development): number {
  const sum = ATTR_CODES.reduce((t, a) => t + effect.exp[a], 0);
  return (dev.growth.weeklyPractice * sum) / ATTR_CODES.length;
}
