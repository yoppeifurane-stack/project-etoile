/**
 * The weekly practice (T4-04, T12-04): the team's plan (intensity and the week's focus unit), each
 * player's menu, the practice levels, and what they do to growth, season fatigue and the injury
 * chance. Pure; the numbers are content/development.json `practice`.
 * @see docs/02_gdd.md §9.6, docs/06_ui_ux.md §4.8, docs/adr/ADR-016-phase12-training-and-rewards.md
 */
import { TRAIN_UNITS, type Development, type FocusUnit, type Intensity, type Menu, type TrainUnit } from '@etoile/content';
import { ATTR_CODES, type AttrCode, type Attrs, type Position } from '@etoile/engine';

export interface PracticePlan {
  readonly intensity: Intensity;
  /** The week's focus unit (T12-04): a unit trained more, or REST for the whole club. */
  readonly unit: FocusUnit;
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

/** The unit a position trains with (T12-04), if any. @see docs/02 §9.6 */
export function unitOf(position: Position, dev: Development): TrainUnit | undefined {
  return TRAIN_UNITS.find((u) => dev.practice.units[u]?.positions.includes(position));
}

/** The starters' mean OVR of each unit (units without starters are missing). */
export function unitMeans(
  starters: readonly { readonly position: Position; readonly ovr: number }[],
  dev: Development,
): Map<TrainUnit, number> {
  const out = new Map<TrainUnit, number>();
  for (const u of TRAIN_UNITS) {
    const xs = starters.filter((s) => unitOf(s.position, dev) === u);
    if (xs.length) out.set(u, xs.reduce((t, s) => t + s.ovr, 0) / xs.length);
  }
  return out;
}

/**
 * The unit the coach picks (T12-04): the one whose starters' mean OVR is lowest against the
 * league's starters of that unit (`league`, from `unitMeans` over every club; OVR scales differ by
 * position, so without it the coach would always pick the same unit). Ties: the first in
 * `TRAIN_UNITS`. Without starters in any unit, PASS_GAME.
 * @see docs/02 §9.6
 */
export function coachUnit(
  starters: readonly { readonly position: Position; readonly ovr: number }[],
  dev: Development,
  league?: ReadonlyMap<TrainUnit, number>,
): TrainUnit {
  let best: TrainUnit = 'PASS_GAME';
  let low = Infinity;
  for (const [u, mean] of unitMeans(starters, dev)) {
    const m = mean - (league?.get(u) ?? 0);
    if (m < low) {
      low = m;
      best = u;
    }
  }
  return best;
}

/**
 * The plan the coach sets: the whole club rests when it is worn out (`autoRestTeam`), LIGHT when
 * tired (`autoLight`), else NORMAL; the unit is `unit` (the coach's pick, `coachUnit`).
 */
export function autoPlan(teamFatigue: number, dev: Development, unit: TrainUnit = 'PASS_GAME'): PracticePlan {
  return {
    intensity: teamFatigue >= dev.practice.autoLight ? 'LIGHT' : 'NORMAL',
    unit: teamFatigue >= dev.practice.autoRestTeam ? 'REST' : unit,
    auto: true,
  };
}

/** The practice level (1–5) of a unit's points. @see docs/02 §9.6 */
export function practiceLevel(points: number, dev: Development): number {
  const t = dev.practice.level.points;
  let lv = 1;
  for (let i = 1; i < t.length; i++) if (points >= t[i]!) lv = i + 1;
  return lv;
}

/** The unit players' growth × at a level. */
export function levelGrowth(level: number, dev: Development): number {
  const g = dev.practice.level.growth;
  return g[Math.min(g.length, Math.max(1, level)) - 1]!;
}

/** The points after the new season's drop (one level down; Lv1 keeps its points). */
export function levelDrop(points: number, dev: Development): number {
  const lv = practiceLevel(points, dev);
  return lv <= 1 ? points : dev.practice.level.points[lv - 2]!;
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

/** The menu's weight on each attribute (1 without a menu). */
function menuWeight(menu: Menu, a: AttrCode, dev: Development): number {
  const focus = dev.practice.menus[menu];
  if (!focus || focus.length === 0) return 1;
  return focus.includes(a) ? dev.practice.menuFocus : dev.practice.menuOther;
}

/**
 * What a week of practice does for one player. `other` is the club's × for the players outside
 * the unit (`otherFactor`), `level` the unit's practice level. REST (her menu, or the club's
 * unit) gives no practice experience and takes season fatigue off.
 * @see docs/02 §9.6
 */
export function practiceEffect(
  p: { readonly position: Position; readonly fastLearner: boolean },
  plan: PracticePlan,
  menu: Menu,
  dev: Development,
  other = 1,
  level = 1,
): PracticeEffect {
  const P = dev.practice;
  const I = P.intensity[plan.intensity]!;
  if (menu === 'REST' || plan.unit === 'REST')
    return {
      exp: Object.fromEntries(ATTR_CODES.map((a) => [a, 0])) as Record<AttrCode, number>,
      fatigue: Math.min(0, I.fatigue) - P.restFatigue,
    };
  const U = P.units[plan.unit]!;
  const inUnit = U.positions.includes(p.position);
  const base = I.exp * (p.fastLearner ? P.fastLearner : 1) * (inUnit ? P.unitExp * levelGrowth(level, dev) : other);
  const exp = {} as Record<AttrCode, number>;
  for (const a of ATTR_CODES) exp[a] = base * menuWeight(menu, a, dev) * (inUnit && U.attrs.includes(a) ? P.unitAttr : 1);
  return { exp, fatigue: I.fatigue };
}

/**
 * The × for the players outside the week's unit (T12-04): the club's total practice experience
 * stays what it is without a unit (every player ×1), so what the unit gains — its practice level's
 * growth too — the others give up. Floored at `otherMin`.
 * @see docs/02 §9.6, docs/adr/ADR-016-phase12-training-and-rewards.md
 */
export function otherFactor(
  team: readonly { readonly position: Position; readonly fastLearner: boolean; readonly menu: Menu }[],
  plan: PracticePlan,
  dev: Development,
  level = 1,
): number {
  if (plan.unit === 'REST') return 1;
  const P = dev.practice;
  const U = P.units[plan.unit]!;
  const grow = P.unitExp * levelGrowth(level, dev);
  let baseIn = 0;
  let unitIn = 0;
  let baseOut = 0;
  for (const p of team) {
    if (p.menu === 'REST') continue;
    const k = p.fastLearner ? P.fastLearner : 1;
    const inUnit = U.positions.includes(p.position);
    for (const a of ATTR_CODES) {
      const w = k * menuWeight(p.menu, a, dev);
      if (inUnit) {
        baseIn += w;
        unitIn += w * grow * (U.attrs.includes(a) ? P.unitAttr : 1);
      } else baseOut += w;
    }
  }
  if (baseOut === 0) return 1;
  return Math.min(1, Math.max(P.otherMin, (baseOut + baseIn - unitIn) / baseOut));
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
