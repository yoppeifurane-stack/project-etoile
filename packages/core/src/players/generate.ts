/**
 * Player generation (T2-11): a play style's template → attributes around the target OVR → the OVR
 * fit → starting abilities by OVR band (docs/04 §12.1) → the profile. Every number comes from
 * content/generation.json; every random draw from the given rng (deterministic).
 * @see docs/04_players_abilities.md §12.1, docs/05_balance.md §7, docs/02_gdd.md §6
 */
import type {
  AbilityDef,
  Archetypes,
  Generation,
  GrowthType,
  Personality,
  PotentialGrade,
  Ratings,
} from '@etoile/content';
import {
  ATTR_CODES,
  flatAttrs,
  type Attrs,
  type PlayerSnapshot,
  type Position,
  type Rng,
} from '@etoile/engine';
import { archetype } from './archetype.ts';
import { ovr } from './ratings.ts';

export interface GenerationContent {
  readonly ratings: Ratings;
  readonly archetypes: Archetypes;
  readonly abilities: readonly AbilityDef[];
  readonly generation: Generation;
}

export interface GenerateOptions {
  readonly id: string;
  readonly position: Position;
  /** Target OVR at the position. */
  readonly ovr: number;
  /** Age (default: a rookie's, `profile.rookieAge`). */
  readonly age?: number;
  /** Starting abilities (default true). */
  readonly abilities?: boolean;
  /** × on the bands' Elite / Legendary shares (the thermostat of docs/05 §7.2; default 1). */
  readonly rarityScale?: Readonly<Partial<Record<'RARE' | 'ELITE' | 'LEGENDARY' | 'NEGATIVE', number>>>;
}

/** What the card and the database keep besides the snapshot (docs/08 players). */
export interface PlayerProfile {
  readonly firstName: string;
  readonly lastName: string;
  readonly age: number;
  readonly region: string;
  readonly nativeLang: 'en' | 'fr' | 'ja';
  readonly heightCm: number;
  readonly weightKg: number;
  readonly handedness: 'L' | 'R';
  /** Hidden (docs/02 §6.2). */
  readonly growthType: GrowthType;
  /** Hidden true value S–E. */
  readonly potential: PotentialGrade;
  readonly personality: Personality;
  /** The play style label of the generated attributes (docs/04 §6.1). */
  readonly archetype: string;
  readonly portraitSeed: number;
}

export interface GeneratedPlayer {
  readonly player: PlayerSnapshot;
  readonly profile: PlayerProfile;
}

const RARITY_ORDER = ['UNCOMMON', 'RARE', 'ELITE', 'LEGENDARY'] as const;

/** A key by its share (keys sorted, so the draw does not depend on the JSON's order). */
function drawShare<K extends string>(shares: Readonly<Partial<Record<K, number>>>, rng: Rng): K {
  const keys = (Object.keys(shares) as K[]).sort();
  return keys[rng.weightedIndex(keys.map((k) => shares[k] ?? 0))]!;
}

/** Template → attribute offsets: display stat keys spread over their attributes. */
function styleOffsets(
  position: Position,
  c: GenerationContent,
  rng: Rng,
): Partial<Record<string, number>> {
  const group = c.ratings.displayGroup[position]!;
  const styles = c.archetypes.groups[group]?.archetypes;
  if (!styles) return {};
  const template = rng.pick(styles).template;
  const stats = new Map(c.ratings.displayStats[group]!.map((s) => [s.key, s.weights]));
  const amp = c.generation.attributes.styleAmp;
  const off: Record<string, number> = {};
  for (const key of Object.keys(template).sort()) {
    const t = template[key]!;
    for (const code of Object.keys(stats.get(key) ?? { [key]: 1 }))
      off[code] = (off[code] ?? 0) + amp * t;
  }
  return off;
}

/** Attributes around the target, then shifted until the OVR is the target. @see docs/04 §4.1 */
function attributes(
  o: GenerateOptions,
  c: GenerationContent,
  rng: Rng,
  base: PlayerSnapshot,
): Attrs {
  const A = c.generation.attributes;
  const clamp = (v: number) => Math.min(A.max, Math.max(A.min, Math.round(v)));
  const off = styleOffsets(o.position, c, rng);
  const raw = Object.fromEntries(
    ATTR_CODES.map((code) => [code, o.ovr + (off[code] ?? 0) + rng.normal(0, A.attrSd)]),
  ) as Record<string, number>;
  let attrs = Object.fromEntries(ATTR_CODES.map((k) => [k, clamp(raw[k]!)])) as Attrs;
  for (let i = 0; i < A.fitPasses; i++) {
    const d = o.ovr - ovr({ ...base, attrs }, c.ratings);
    if (d === 0) break;
    for (const k of ATTR_CODES) raw[k]! += d;
    attrs = Object.fromEntries(ATTR_CODES.map((k) => [k, clamp(raw[k]!)])) as Attrs;
  }
  return attrs;
}

/** Starting abilities: a binomial count, rarity by band, weighted toward strong attributes. @see docs/04 §12.1 */
function startingAbilities(
  p: PlayerSnapshot,
  c: GenerationContent,
  rng: Rng,
  scale: GenerateOptions['rarityScale'] = {},
): string[] {
  const G = c.generation.abilities;
  const o = ovr(p, c.ratings);
  const band = [...G.bands].reverse().find((b) => o >= b.minOvr)!;
  const shares = Object.fromEntries(
    Object.entries(band.rarity).map(([k, v]) => [k, (v ?? 0) * (scale[k as 'RARE' | 'ELITE' | 'LEGENDARY'] ?? 1)]),
  ) as typeof band.rarity;
  const values = p.attrs as Readonly<Record<string, number>>;
  const mean = ATTR_CODES.reduce((t, k) => t + values[k]!, 0) / ATTR_CODES.length;
  const weight = (a: AbilityDef) => {
    if (a.relatedAttrs.length === 0) return 1;
    const rel = a.relatedAttrs.reduce((t, k) => t + values[k]!, 0) / a.relatedAttrs.length;
    return Math.max(G.minWeight, 1 + G.affinity * (rel - mean));
  };
  const mine = [...c.abilities]
    .filter((a) => a.positions.includes(p.position) && !a.signature)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const held: AbilityDef[] = [];
  const free = (a: AbilityDef) =>
    !held.some((h) => h.id === a.id || h.upgradeTo === a.id || a.upgradeTo === h.id);

  const p1 = Math.min(1, band.mean / G.maxPositive);
  let n = 0;
  for (let i = 0; i < G.maxPositive; i++) if (rng.chance(p1)) n++;
  for (let i = 0; i < n; i++) {
    let r = RARITY_ORDER.indexOf(drawShare(shares, rng));
    if (r === 3 && held.some((h) => h.rarity === 'LEGENDARY')) r = 2;
    // No ability of that rarity for the position: the next rarity down.
    for (; r >= 0; r--) {
      const pool = mine.filter(
        (a) => a.category === 'POSITIVE' && a.rarity === RARITY_ORDER[r] && free(a),
      );
      if (pool.length === 0) continue;
      held.push(pool[rng.weightedIndex(pool.map(weight))]!);
      break;
    }
  }
  const redRate = Math.min(1, (o >= G.red.highOvr ? G.red.highRate : G.red.rate) * (scale.NEGATIVE ?? 1));
  if (rng.chance(redRate)) {
    const pool = mine.filter((a) => a.category === 'NEGATIVE');
    if (pool.length > 0) held.push(rng.pick(pool));
  }
  return held.map((a) => a.id);
}

function profileOf(
  o: GenerateOptions,
  p: PlayerSnapshot,
  c: GenerationContent,
  rng: Rng,
): PlayerProfile {
  const P = c.generation.profile;
  const region = P.regions[rng.weightedIndex(P.regions.map((r) => r.weight))]!;
  const body = P.body[o.position]!;
  return {
    firstName: rng.pick(region.first),
    lastName: rng.pick(region.last),
    age: o.age ?? rng.int(P.rookieAge.min, P.rookieAge.max),
    region: region.id,
    nativeLang: region.lang,
    heightCm: Math.round(rng.normal(body.heightCm[0], body.heightCm[1])),
    weightKg: Math.round(rng.normal(body.weightKg[0], body.weightKg[1])),
    handedness: rng.chance(P.leftHanded) ? 'L' : 'R',
    growthType: drawShare(P.growthTypes, rng),
    potential: drawShare(P.potential, rng),
    personality: drawShare(P.personalities, rng),
    archetype: archetype(p, c).id,
    portraitSeed: rng.nextU32() >>> 1,
  };
}

/** A new player. @see docs/04 §12.1, docs/05 §7 */
export function generatePlayer(
  o: GenerateOptions,
  c: GenerationContent,
  rng: Rng,
): GeneratedPlayer {
  const base: PlayerSnapshot = {
    id: o.id,
    position: o.position,
    attrs: flatAttrs(o.ovr),
    condition: 'NORMAL',
    fit: { [o.position]: 100 },
    abilities: [],
  };
  const withAttrs: PlayerSnapshot = { ...base, attrs: attributes(o, c, rng, base) };
  const abilities = o.abilities === false ? [] : startingAbilities(withAttrs, c, rng, o.rarityScale);
  const draft = { ...withAttrs, abilities };
  const profile = profileOf(o, draft, c, rng);
  return { player: { ...draft, name: `${profile.firstName} ${profile.lastName}` }, profile };
}
