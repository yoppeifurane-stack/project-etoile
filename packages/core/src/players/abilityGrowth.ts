/**
 * Abilities after a player is made (T4-12, docs/04 §12): the epiphany of the week (②), the
 * promotion line (⑤) and the awakening (⑥) at the season's end, and the loss of physical abilities
 * in decline (§12.2). Pure: every coefficient comes from content/ability_growth.json, the lines from
 * the abilities' `upgradeTo`, and every draw from the given rng.
 * @see docs/04_players_abilities.md §12
 */
import type { AbilityDef, AbilityGrowth } from '@etoile/content';
import { PHYSICAL_ATTRS, type AttrCode, type Attrs, type Position, type Rng } from '@etoile/engine';

/** The mean of an ability's related attributes (its "level" for a player). @see docs/04 §12 */
export function abilityLevel(a: Pick<AbilityDef, 'relatedAttrs'>, attrs: Attrs): number {
  if (a.relatedAttrs.length === 0) return 0;
  const v = attrs as Readonly<Record<string, number>>;
  return a.relatedAttrs.reduce((t, k) => t + (v[k] ?? 0), 0) / a.relatedAttrs.length;
}

/** An ability with a physical related attribute (docs/04 §2.0). */
export function isPhysicalAbility(a: Pick<AbilityDef, 'relatedAttrs'>): boolean {
  return a.relatedAttrs.some((k) => PHYSICAL_ATTRS.has(k as AttrCode));
}

export interface AbilityHolder {
  readonly position: Position;
  readonly age: number;
  readonly attrs: Attrs;
  /** The ids she holds (positive and red). */
  readonly abilities: readonly string[];
}

export interface EpiphanyWeek {
  /** Her snaps against the most of her unit this week (0 when she did not play). */
  readonly snapShare: number;
  /** The attributes this week's practice trains for her (team drills and her menu). */
  readonly practiced: ReadonlySet<string>;
  /** × on every chance (the thermostat of docs/05 §7.2; 1 by default). */
  readonly scale?: number;
  /** Her knacks by ability: the level (docs/02 §11.10). */
  readonly knacks?: ReadonlyMap<string, number>;
}

export interface EpiphanyChance {
  readonly id: string;
  readonly chance: number;
  readonly level: number;
  readonly minLevel: number;
}

const positiveHeld = (held: readonly string[], defs: ReadonlyMap<string, AbilityDef>) =>
  held.filter((id) => defs.get(id)?.category === 'POSITIVE');

/**
 * The abilities she could learn by epiphany, each with its level against the threshold and the
 * week's chance (0 when the level or the playing time falls short). Only positive U/R/E abilities
 * of her position, not held, nor a step of a line she holds; none when her positive slots are full.
 * @see docs/04 §12 ②
 */
export function epiphanyCandidates(
  p: AbilityHolder,
  week: EpiphanyWeek,
  abilities: readonly AbilityDef[],
  g: AbilityGrowth,
): EpiphanyChance[] {
  const defs = new Map(abilities.map((a) => [a.id, a]));
  if (positiveHeld(p.abilities, defs).length >= g.maxPositive) return [];
  const heldDefs = p.abilities.map((id) => defs.get(id)).filter((a): a is AbilityDef => a !== undefined);
  // A line she holds a step of: the step below and above are not learned separately.
  const onLine = (a: AbilityDef) => heldDefs.some((h) => h.upgradeTo === a.id || a.upgradeTo === h.id);
  const E = g.epiphany;
  const out: EpiphanyChance[] = [];
  for (const a of [...abilities].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))) {
    if (a.category !== 'POSITIVE' || a.signature || !a.positions.includes(p.position)) continue;
    if (a.rarity !== 'UNCOMMON' && a.rarity !== 'RARE' && a.rarity !== 'ELITE') continue;
    if (p.abilities.includes(a.id) || onLine(a)) continue;
    const r = E.rarities[a.rarity];
    const level = abilityLevel(a, p.attrs);
    let chance = 0;
    if (level >= r.minLevel && week.snapShare >= E.minSnapShare) {
      chance = r.chance * (week.scale ?? 1);
      if (a.relatedAttrs.some((k) => week.practiced.has(k))) chance *= E.practiceMatch;
      if (p.age >= E.veteranAge && !isPhysicalAbility(a)) chance *= E.veteranSkill;
      // A knack (docs/02 §11.10): × (1 + perLevel × Lv).
      const knack = week.knacks?.get(a.id) ?? 0;
      if (knack > 0) chance *= 1 + g.knack.perLevel * knack;
    }
    out.push({ id: a.id, chance: Math.min(1, chance), level, minLevel: r.minLevel });
  }
  return out;
}

/** Whether an ability takes a knack: a positive U/R/E one, unless it says not (docs/02 §11.10). */
export function takesKnack(a: AbilityDef): boolean {
  return a.knack !== false && !a.signature && a.category === 'POSITIVE' && (a.rarity === 'UNCOMMON' || a.rarity === 'RARE' || a.rarity === 'ELITE');
}

/**
 * Where a knack goes: the chosen ability if it is still one she can learn, else her nearest
 * epiphany (the closest to its level, then by id), or none (§11.10).
 */
export function knackTarget(candidates: readonly EpiphanyChance[], abilities: readonly AbilityDef[], focus?: string): string | undefined {
  const defs = new Map(abilities.map((a) => [a.id, a]));
  const ok = candidates.filter((c) => {
    const d = defs.get(c.id);
    return d !== undefined && takesKnack(d);
  });
  if (focus && ok.some((c) => c.id === focus)) return focus;
  return [...ok].sort((a, b) => b.level - b.minLevel - (a.level - a.minLevel) || (a.id < b.id ? -1 : 1))[0]?.id;
}

/** The week's epiphany: at most one ability, the first candidate (by id) whose draw succeeds. */
export function rollEpiphany(candidates: readonly EpiphanyChance[], rng: Rng): string | undefined {
  for (const c of candidates) if (c.chance > 0 && rng.chance(c.chance)) return c.id;
  return undefined;
}

export interface SeasonRecord {
  /** Games she played in the season. */
  readonly games: number;
  /** The season's award types she won (MVP, ALL_LEAGUE_1, ...). */
  readonly awards: readonly string[];
}

export type AbilityChange =
  | { readonly kind: 'PROMOTION' | 'AWAKENING'; readonly from: string; readonly to: string }
  | { readonly kind: 'LOSS'; readonly from: string };

export interface PromotionLine {
  readonly from: string;
  readonly to: string;
  readonly kind: 'PROMOTION' | 'AWAKENING';
  readonly level: number;
  readonly minLevel: number;
  readonly games: number;
  readonly minGames: number;
  /** The season's chance (0 when a condition fails). */
  readonly chance: number;
}

/**
 * Her lines at the season's end: each held R/E ability with an `upgradeTo` of her position — the
 * promotion (level of the next step's attributes and games played), and for an Elite to a Legendary
 * also the awakening (a historic season: one of the awards). @see docs/04 §12 ⑤⑥
 */
export function promotionLines(
  p: AbilityHolder,
  season: SeasonRecord,
  abilities: readonly AbilityDef[],
  g: AbilityGrowth,
): PromotionLine[] {
  const defs = new Map(abilities.map((a) => [a.id, a]));
  const out: PromotionLine[] = [];
  const legendary = p.abilities.some((id) => defs.get(id)?.rarity === 'LEGENDARY');
  for (const id of [...p.abilities].sort()) {
    const a = defs.get(id);
    if (!a?.upgradeTo || (a.rarity !== 'RARE' && a.rarity !== 'ELITE')) continue;
    const to = defs.get(a.upgradeTo);
    if (!to || !to.positions.includes(p.position) || p.abilities.includes(to.id)) continue;
    const level = abilityLevel(to, p.attrs);
    // One Legendary a player (docs/04 §12.1).
    const blocked = to.rarity === 'LEGENDARY' && legendary;
    const r = g.promotion[a.rarity];
    out.push({
      from: id,
      to: to.id,
      kind: 'PROMOTION',
      level,
      minLevel: r.minLevel,
      games: season.games,
      minGames: r.minGames,
      chance: !blocked && level >= r.minLevel && season.games >= r.minGames ? r.chance : 0,
    });
    if (a.rarity === 'ELITE' && to.rarity === 'LEGENDARY') {
      const W = g.awakening;
      const historic = season.awards.some((x) => W.awards.includes(x));
      out.push({
        from: id,
        to: to.id,
        kind: 'AWAKENING',
        level,
        minLevel: W.minLevel,
        games: season.games,
        minGames: 0,
        chance: !blocked && historic && level >= W.minLevel ? W.chance : 0,
      });
    }
  }
  return out;
}

/**
 * The season's end for her abilities: physical abilities lost once she is in decline and their
 * physical attributes fall under the rarity's requirement (§12.2), then the promotions and
 * awakenings (one draw a line; a line that succeeds by promotion skips the awakening). `scale` is
 * the ability thermostat's factor by the rarity a line goes to (Elite, Legendary; T7-01, docs/05 §7.2).
 * @see docs/04 §12 ⑤⑥, §12.2
 */
export function seasonEndChanges(
  p: AbilityHolder & { readonly inDecline: boolean },
  season: SeasonRecord,
  abilities: readonly AbilityDef[],
  g: AbilityGrowth,
  rng: Rng,
  scale?: Readonly<Partial<Record<'ELITE' | 'LEGENDARY', number>>>,
): AbilityChange[] {
  const defs = new Map(abilities.map((a) => [a.id, a]));
  const out: AbilityChange[] = [];
  const lost = new Set<string>();
  if (p.inDecline)
    for (const id of [...p.abilities].sort()) {
      const a = defs.get(id);
      if (!a || a.category !== 'POSITIVE' || a.rarity === 'NEGATIVE' || !isPhysicalAbility(a)) continue;
      const phys = a.relatedAttrs.filter((k) => PHYSICAL_ATTRS.has(k as AttrCode));
      if (abilityLevel({ relatedAttrs: phys }, p.attrs) < g.loss[a.rarity]) {
        lost.add(id);
        out.push({ kind: 'LOSS', from: id });
      }
    }
  const kept = { ...p, abilities: p.abilities.filter((id) => !lost.has(id)) };
  const done = new Set<string>();
  let legendary = kept.abilities.some((id) => defs.get(id)?.rarity === 'LEGENDARY');
  for (const l of promotionLines(kept, season, abilities, g)) {
    if (done.has(l.from) || l.chance <= 0) continue;
    if (legendary && defs.get(l.to)?.rarity === 'LEGENDARY') continue;
    const to = defs.get(l.to)?.rarity;
    const k = to === 'ELITE' || to === 'LEGENDARY' ? (scale?.[to] ?? 1) : 1;
    if (rng.chance(Math.min(1, l.chance * k))) {
      done.add(l.from);
      if (defs.get(l.to)?.rarity === 'LEGENDARY') legendary = true;
      out.push({ kind: l.kind, from: l.from, to: l.to });
    }
  }
  return out;
}

export interface LeagueAbilityShares {
  /** Players holding a Legendary (D-20: the target is a number of players). */
  readonly legendaryCount: number;
  /** % of the roster holding one. */
  readonly legendaryPct: number;
  readonly elitePct: number;
  readonly rarePct: number;
  /** % of the roster holding a red (negative) ability. */
  readonly redPct: number;
  /** Positive abilities a starter. */
  readonly positivePerStarter: number;
}

export interface AbilityThermostat {
  /** × on the next class's Rare / Elite / Legendary rate and its red ability's rate (NEGATIVE). */
  readonly rarityScale: { readonly RARE: number; readonly ELITE: number; readonly LEGENDARY: number; readonly NEGATIVE: number };
  /** × on every epiphany chance (EpiphanyWeek.scale). */
  readonly epiphanyScale: number;
}

/**
 * A knack's level from its points (T7-01, ADR-009): `points / pointsPerLevel`, at most `maxLevel`.
 * @see docs/02_gdd.md §11.10
 */
export function knackLevel(points: number, g: AbilityGrowth): number {
  return Math.min(g.knack.maxLevel, Math.floor(points / g.knack.pointsPerLevel));
}

/**
 * The ability thermostat (docs/05 §7.2): the league's holders against the targets give the next
 * class's Rare, Elite and Legendary rates (Legendary by the number of holders, D-20), its red
 * ability's rate (T4-18) and the epiphany chance. @see docs/05 §7.2
 */
export function abilityThermostat(s: LeagueAbilityShares, g: AbilityGrowth): AbilityThermostat {
  const T = g.thermostat;
  const k = (v: number, t: { readonly range: readonly [number, number]; readonly high: number; readonly low: number }) =>
    v > t.range[1] ? t.high : v < t.range[0] ? t.low : 1;
  return {
    rarityScale: {
      RARE: k(s.rarePct, T.RARE),
      ELITE: k(s.elitePct, T.ELITE),
      LEGENDARY: k(s.legendaryCount, T.LEGENDARY),
      NEGATIVE: k(s.redPct, T.NEGATIVE),
    },
    epiphanyScale: k(s.positivePerStarter, T.positivePerStarter),
  };
}
