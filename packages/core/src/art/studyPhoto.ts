/**
 * Study photos (ADR-023, docs/11 §13, T17-01): the tiers, the file names `名_姓_study<段階>_番号.png`,
 * and the photo a study together shows — one not seen yet of the tier, by its own display stream;
 * when every one has been seen they start over, leaving out the last one shown. The intimate spots'
 * scene photos count in the tier of their place. A tier with none falls to the one below, then to
 * her costume picture, then to her base picture. Never above what the fan-service setting allows.
 * @see docs/11_art_pipeline.md §13, docs/02_gdd.md §10.13
 */
import { hash64 } from '@etoile/engine';
import { normalizeName } from './filename.ts';
import type { SceneCharacter } from './scenePhoto.ts';

/** The tiers: 1 casual and shy, 2 swimwear, 3 towel or underwear, 4 the last photo. */
export const STUDY_TIERS = [1, 2, 3, 4] as const;
export type StudyTier = (typeof STUDY_TIERS)[number];

/**
 * The training's photos (T24-01, docs/11 §14): a plain everyday photo, tier 5 of the same ledger
 * (NEW, seen, numbers, one file once). Never hidden by the fan-service setting or the display.
 */
export const TRAINING_TIER = 5;
/** The image at a training's end (T24-01): tier 6, as open as the training's photos. */
export const CLEAR_TIER = 6;
/** Every tier of the ledger: the study's four, then the training's photo and its clear image. */
export const PHOTO_TIERS = [...STUDY_TIERS, TRAINING_TIER, CLEAR_TIER] as const;
export type PhotoTier = (typeof PHOTO_TIERS)[number];
/** The tiers any setting shows (T24-01): the training's and the clear image. */
export const OPEN_TIERS: readonly PhotoTier[] = [TRAINING_TIER, CLEAR_TIER];

/** The tier a place's scene photos count in (docs/11 §13). */
export const SCENE_VENUE_TIER: Readonly<Record<string, StudyTier>> = {
  sauna: 2,
  pool: 2,
  jacuzzi: 2,
  nightpool: 2,
  massage: 3,
  spa: 3,
};

/** The highest tier the fan-service setting shows (0 none, 1 → 1, 2 → 2, 3 → 4). */
export function studyTierCap(fanService: number): number {
  return fanService >= 3 ? 4 : Math.max(0, Math.min(2, Math.floor(fanService)));
}

export interface ParsedStudyName {
  readonly key: string;
  readonly tier: PhotoTier;
  /** The number in the name (1 or more), or undefined (the next free one). */
  readonly number?: number;
}

/** The word of a tier in a file name: `study1`…`study4`, `training` (5), `clear` (6). */
const tierWord = (tier: PhotoTier): string =>
  tier === TRAINING_TIER ? 'training' : tier === CLEAR_TIER ? 'clear' : `study${tier}`;

/**
 * `eva_carlisle_study3_01.png` → Eva, tier 3, 1 (the full name, or the first name alone when it is
 * the content key; any case; png, jpeg or webp; `study3` or `study_3`). `nico_training_03.png` →
 * tier 5 and `nico_clear_01.png` → tier 6 (T24-01). Undefined when it is not a study photo's name.
 * Read as `parseSceneFilename`.
 * @see docs/11 §13, §14
 */
export function parseStudyFilename(
  file: string,
  characters: readonly SceneCharacter[],
): ParsedStudyName | undefined {
  const m = /^(.+)\.(png|jpe?g|webp)$/i.exec(file.replace(/^.*[\\/]/, '').trim());
  if (!m) return undefined;
  const parts = m[1]!
    .toLowerCase()
    .replace(/study[_\s-]+(\d)/g, 'study$1')
    .split(/[_\s-]+/)
    .filter((x) => x !== '');
  const at = parts.findIndex((x, i) => i > 0 && /^(study[1-4]|training|clear)$/.test(x));
  if (at < 1) return undefined;
  const rest = parts.slice(at + 1);
  if (rest.length > 1 || (rest.length === 1 && !/^\d{1,4}$/.test(rest[0]!))) return undefined;
  const head = normalizeName(parts.slice(0, at).join(''));
  const who = characters.filter((c) => normalizeName(c.firstName + c.lastName) === head);
  const found = who.length === 1 ? who[0] : characters.find((c) => c.key === head);
  if (!found) return undefined;
  const number = rest.length === 1 ? Number(rest[0]) : 0;
  const word = parts[at]!;
  const tier: PhotoTier =
    word === 'training'
      ? TRAINING_TIER
      : word === 'clear'
        ? CLEAR_TIER
        : (Number(word.slice(5)) as StudyTier);
  return { key: found.key, tier, ...(number > 0 ? { number } : {}) };
}

/** The file name a ledger photo is written as (`eva_carlisle_study3_01.png`, `eva_carlisle_training_01.png`). @see docs/11 §13, §14 */
export function studyFilename(
  c: SceneCharacter,
  tier: PhotoTier,
  number: number,
  ext = 'png',
): string {
  const word = (s: string) => normalizeName(s);
  return `${word(c.firstName)}_${word(c.lastName)}_${tierWord(tier)}_${String(number).padStart(2, '0')}.${ext === 'jpeg' ? 'jpg' : ext}`;
}

/** A photo a study together can show: a study photo, or a scene photo counted in its place's tier. */
export interface StudyCandidate {
  readonly source: 'study' | 'scene';
  readonly hash: string;
  readonly tier: number;
  /** For the order: a study photo's number; a scene photo's place and number. */
  readonly order: string;
  readonly seen: boolean;
  /** Where its seen flag is written: the tier (study) or the place (scene). */
  readonly group: string;
}

/** Her study photos and scene photos as candidates (the ledgers stay apart). */
export function studyCandidates(
  study: readonly {
    readonly tier: number;
    readonly number: number;
    readonly hash: string;
    readonly seen: boolean;
  }[],
  scenes: readonly {
    readonly venue: string;
    readonly number: number;
    readonly hash: string;
    readonly seen: boolean;
  }[],
): StudyCandidate[] {
  const pad = (n: number) => String(n).padStart(4, '0');
  return [
    ...study.map((p) => ({
      source: 'study' as const,
      hash: p.hash,
      tier: p.tier,
      order: `a${pad(p.number)}`,
      seen: p.seen,
      group: String(p.tier),
    })),
    ...scenes.flatMap((p) => {
      const tier = SCENE_VENUE_TIER[p.venue];
      return tier
        ? [
            {
              source: 'scene' as const,
              hash: p.hash,
              tier,
              order: `b${p.venue}${pad(p.number)}`,
              seen: p.seen,
              group: p.venue,
            },
          ]
        : [];
    }),
  ];
}

export type StudyPick =
  | {
      readonly kind: 'PHOTO';
      readonly photo: StudyCandidate;
      /** The tier it came from (lower than asked when that tier had none). */
      readonly tier: number;
      /** Every photo of the tier had been seen: the others are to be marked unseen. */
      readonly reset: boolean;
    }
  | { readonly kind: 'COSTUME' }
  | { readonly kind: 'BASE' };

/**
 * The photo a study together shows (docs/11 §13): of `tier` (capped by the fan-service setting),
 * one not seen yet by `hash64('study-photo', seed)`; when all are seen, any but `last`; a tier
 * with none falls to the one below, then to the costume picture (when she has one), then the base.
 * @see docs/11 §13, docs/02 §10.13
 */
export function pickStudyPhoto(
  candidates: readonly StudyCandidate[],
  a: {
    readonly tier: number;
    readonly fanService: number;
    readonly seed: string;
    readonly last?: string | undefined;
    readonly hasCostume?: boolean;
  },
): StudyPick {
  const cap = studyTierCap(a.fanService);
  for (let tier = Math.min(a.tier, cap); tier >= 1; tier--) {
    const pool0 = candidates
      .filter((c) => c.tier === tier)
      .sort((x, y) => (x.order < y.order ? -1 : x.order > y.order ? 1 : 0));
    if (pool0.length === 0) continue;
    const unseen = pool0.filter((c) => !c.seen);
    const reset = unseen.length === 0;
    const pool = reset
      ? pool0.length > 1
        ? pool0.filter((c) => c.hash !== a.last)
        : pool0
      : unseen;
    const i = Number(hash64('study-photo', a.seed) % BigInt(pool.length));
    return { kind: 'PHOTO', photo: pool[i]!, tier, reset };
  }
  return a.hasCostume ? { kind: 'COSTUME' } : { kind: 'BASE' };
}

/** The order of a tier's photos (their place in the ledger). */
const byOrder = (x: StudyCandidate, y: StudyCandidate) =>
  x.order < y.order ? -1 : x.order > y.order ? 1 : 0;

/**
 * The training's photo, or its clear image (docs/11 §14, docs/02 §10.15, T24-03): open tiers, whatever
 * the fan-service setting. Of `tier`, one not seen yet by `hash64('training-photo', seed)`; when all
 * are seen, any but `last` (`reset`). No training photo: her costume picture, else the base. No clear
 * image: a training photo not `shown` this time (not seen first), else the base.
 * @see docs/11_art_pipeline.md §14, docs/02_gdd.md §10.15
 */
export function pickTrainingPhoto(
  candidates: readonly StudyCandidate[],
  a: {
    readonly tier: typeof TRAINING_TIER | typeof CLEAR_TIER;
    readonly seed: string;
    readonly last?: string | undefined;
    readonly hasCostume?: boolean;
    /** The photos shown this time (the clear's stand-in is another one). */
    readonly shown?: ReadonlySet<string>;
  },
): StudyPick {
  const of = (tier: number) => candidates.filter((c) => c.tier === tier).sort(byOrder);
  const at = (pool: readonly StudyCandidate[]) =>
    pool[Number(hash64('training-photo', a.seed) % BigInt(pool.length))]!;
  const own = of(a.tier);
  if (own.length > 0) {
    const unseen = own.filter((c) => !c.seen);
    const reset = unseen.length === 0;
    const pool = reset ? (own.length > 1 ? own.filter((c) => c.hash !== a.last) : own) : unseen;
    return { kind: 'PHOTO', photo: at(pool), tier: a.tier, reset };
  }
  if (a.tier === TRAINING_TIER) return a.hasCostume ? { kind: 'COSTUME' } : { kind: 'BASE' };
  const rest = of(TRAINING_TIER).filter((c) => !a.shown?.has(c.hash));
  if (rest.length === 0) return { kind: 'BASE' };
  const unseen = rest.filter((c) => !c.seen);
  return {
    kind: 'PHOTO',
    photo: at(unseen.length > 0 ? unseen : rest),
    tier: TRAINING_TIER,
    reset: false,
  };
}
