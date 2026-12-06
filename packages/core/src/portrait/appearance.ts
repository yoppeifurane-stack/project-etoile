/**
 * The appearance profile (docs/11 §5.1; T3-11): hair, eyes, skin, build and features. Every player
 * has one, drawn deterministically from the portrait seed (and the region, position and size), and
 * the generated portrait is made from it. Regions shift the spread a little (docs/11 §6.2) but
 * every region keeps the full range: no region is drawn as a caricature.
 * @see docs/11_art_pipeline.md §5.1, §6.2
 */
import { createRng, type Rng } from '@etoile/engine';

export const HAIR_COLORS = [
  'BLACK',
  'DARK_BROWN',
  'BROWN',
  'CHESTNUT',
  'AUBURN',
  'RED',
  'COPPER',
  'DARK_BLONDE',
  'BLONDE',
  'PLATINUM',
  'ASH',
  'PINK',
] as const;
export type HairColor = (typeof HAIR_COLORS)[number];

export const HAIR_STYLES = [
  'PIXIE',
  'BOB',
  'STRAIGHT',
  'WAVY',
  'CURLY',
  'AFRO',
  'PONYTAIL',
  'HIGH_PONYTAIL',
  'BUN',
  'BRAID',
  'TWIN_BRAIDS',
  'SIDE_SWEPT',
  /** Low twin tails (T7-24): for a unique character only, never drawn (weight 0). */
  'TWIN_TAILS',
] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

export type HairLength = 'SHORT' | 'MEDIUM' | 'LONG';
/** The length a style shows (docs/11 §5.1 keeps it as its own item for the prompt helper). */
export const LENGTH_OF: Readonly<Record<HairStyle, HairLength>> = {
  PIXIE: 'SHORT',
  BOB: 'MEDIUM',
  STRAIGHT: 'LONG',
  WAVY: 'LONG',
  CURLY: 'MEDIUM',
  AFRO: 'MEDIUM',
  PONYTAIL: 'LONG',
  HIGH_PONYTAIL: 'LONG',
  BUN: 'LONG',
  BRAID: 'LONG',
  TWIN_BRAIDS: 'LONG',
  SIDE_SWEPT: 'MEDIUM',
  TWIN_TAILS: 'LONG',
};

export const EYE_COLORS = [
  'DARK_BROWN',
  'BROWN',
  'HAZEL',
  'AMBER',
  'GREEN',
  'BLUE',
  'GRAY',
] as const;
export type EyeColor = (typeof EYE_COLORS)[number];

export type Build = 'SLIM' | 'ATHLETIC' | 'STRONG' | 'HEAVY';

/** Accessories (docs/11 §6.2: 8) and face features. */
export const FEATURES = [
  'GLASSES',
  'SPORT_GLASSES',
  'EARRINGS',
  'HEADBAND',
  'EYE_BLACK',
  'NOSE_STRIP',
  'HAIR_CLIP',
  'EAR_CUFF',
  'FRECKLES',
  'BEAUTY_MARK',
] as const;
export type Feature = (typeof FEATURES)[number];

export interface Appearance {
  readonly hairColor: HairColor;
  readonly hairStyle: HairStyle;
  readonly hairLength: HairLength;
  readonly eyeColor: EyeColor;
  /** 1 (lightest) – 10 (darkest). */
  readonly skinTone: number;
  readonly build: Build;
  readonly features: readonly Feature[];
}

/** Skin tone weights (tones 1–10) by region: every tone everywhere, a mild shift. */
const SKIN: Readonly<Record<string, readonly number[]>> = {
  US: [6, 9, 10, 10, 10, 10, 10, 10, 9, 8],
  FR: [10, 12, 12, 11, 10, 10, 9, 9, 8, 7],
  BE: [12, 13, 12, 11, 10, 9, 9, 8, 8, 6],
  QC: [13, 13, 12, 11, 10, 9, 8, 8, 8, 6],
};
/** Hair colour weights for lighter (tones 1–5) and darker (6–10) skin; dyed colours for anyone. */
const HAIR_LIGHT = [8, 14, 14, 10, 6, 4, 4, 9, 10, 3, 3, 1];
const HAIR_DARK = [30, 30, 14, 6, 3, 1, 2, 2, 2, 2, 2, 2];
const EYES_LIGHT = [8, 16, 12, 4, 10, 14, 8];
const EYES_DARK = [36, 30, 10, 6, 3, 2, 2];
/**
 * Style weights; curls a little likelier for darker skin, every drawn style for everyone. The last,
 * TWIN_TAILS (T7-24), has weight 0: only a unique character wears it, and the draws stay the same.
 */
const STYLE_LIGHT = [6, 10, 10, 9, 6, 1, 14, 9, 9, 8, 5, 8, 0];
const STYLE_DARK = [7, 9, 8, 7, 11, 9, 11, 8, 9, 9, 6, 6, 0];
/** Chance of each feature (in FEATURES order). */
const FEATURE_CHANCE = [0.06, 0.04, 0.22, 0.12, 0.1, 0.05, 0.08, 0.05, 0.14, 0.08];

const pickWeighted = <T>(rng: Rng, xs: readonly T[], w: readonly number[]) =>
  xs[rng.weightedIndex(w)]!;

/** Build from position and body mass (docs/11 §5.1: from the position, height and weight). */
export function buildOf(position: string, heightCm: number, weightKg: number): Build {
  const bmi = weightKg / ((heightCm / 100) * (heightCm / 100));
  if (position === 'OL' || position === 'DT' || bmi >= 30) return 'HEAVY';
  if (
    position === 'DE' ||
    position === 'TE' ||
    position === 'FB' ||
    position === 'ILB' ||
    bmi >= 26
  )
    return 'STRONG';
  if (bmi < 21.5) return 'SLIM';
  return 'ATHLETIC';
}

/** A player's appearance, the same every time for the same seed. @see docs/11 §5.1 */
export function appearanceOf(p: {
  readonly portraitSeed: number;
  readonly region: string;
  readonly position: string;
  readonly heightCm: number;
  readonly weightKg: number;
}): Appearance {
  const rng = createRng(BigInt(p.portraitSeed), 'appearance');
  const skinTone = rng.weightedIndex(SKIN[p.region] ?? SKIN['US']!) + 1;
  const dark = skinTone >= 6;
  const hairStyle = pickWeighted(rng, HAIR_STYLES, dark ? STYLE_DARK : STYLE_LIGHT);
  const hairColor = pickWeighted(rng, HAIR_COLORS, dark ? HAIR_DARK : HAIR_LIGHT);
  const eyeColor = pickWeighted(rng, EYE_COLORS, dark ? EYES_DARK : EYES_LIGHT);
  const features = FEATURES.filter((_, i) => rng.next() < FEATURE_CHANCE[i]!);
  // One pair of glasses at most.
  const glasses = features.includes('GLASSES') && features.includes('SPORT_GLASSES');
  return {
    hairColor,
    hairStyle,
    hairLength: LENGTH_OF[hairStyle],
    eyeColor,
    skinTone,
    build: buildOf(p.position, p.heightCm, p.weightKg),
    features: glasses ? features.filter((f) => f !== 'SPORT_GLASSES') : features,
  };
}
