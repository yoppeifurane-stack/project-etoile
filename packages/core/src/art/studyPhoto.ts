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

/** The tier a place's scene photos count in (docs/11 §13). */
export const SCENE_VENUE_TIER: Readonly<Record<string, StudyTier>> = { sauna: 2, pool: 2, jacuzzi: 2, nightpool: 2, massage: 3, spa: 3 };

/** The highest tier the fan-service setting shows (0 none, 1 → 1, 2 → 2, 3 → 4). */
export function studyTierCap(fanService: number): number {
  return fanService >= 3 ? 4 : Math.max(0, Math.min(2, Math.floor(fanService)));
}

export interface ParsedStudyName {
  readonly key: string;
  readonly tier: StudyTier;
  /** The number in the name (1 or more), or undefined (the next free one). */
  readonly number?: number;
}

/**
 * `eva_carlisle_study3_01.png` → Eva, tier 3, 1 (the full name, or the first name alone when it is
 * the content key; any case; png, jpeg or webp; `study3` or `study_3`). Undefined when it is not a
 * study photo's name. Read as `parseSceneFilename`.
 * @see docs/11 §13
 */
export function parseStudyFilename(file: string, characters: readonly SceneCharacter[]): ParsedStudyName | undefined {
  const m = /^(.+)\.(png|jpe?g|webp)$/i.exec(file.replace(/^.*[\\/]/, '').trim());
  if (!m) return undefined;
  const parts = m[1]!
    .toLowerCase()
    .replace(/study[_\s-]+(\d)/g, 'study$1')
    .split(/[_\s-]+/)
    .filter((x) => x !== '');
  const at = parts.findIndex((x, i) => i > 0 && /^study[1-4]$/.test(x));
  if (at < 1) return undefined;
  const rest = parts.slice(at + 1);
  if (rest.length > 1 || (rest.length === 1 && !/^\d{1,4}$/.test(rest[0]!))) return undefined;
  const head = normalizeName(parts.slice(0, at).join(''));
  const who = characters.filter((c) => normalizeName(c.firstName + c.lastName) === head);
  const found = who.length === 1 ? who[0] : characters.find((c) => c.key === head);
  if (!found) return undefined;
  const number = rest.length === 1 ? Number(rest[0]) : 0;
  return { key: found.key, tier: Number(parts[at]!.slice(5)) as StudyTier, ...(number > 0 ? { number } : {}) };
}

/** The file name a study photo is written as (`eva_carlisle_study3_01.png`). */
export function studyFilename(c: SceneCharacter, tier: StudyTier, number: number, ext = 'png'): string {
  const word = (s: string) => normalizeName(s);
  return `${word(c.firstName)}_${word(c.lastName)}_study${tier}_${String(number).padStart(2, '0')}.${ext === 'jpeg' ? 'jpg' : ext}`;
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
  study: readonly { readonly tier: number; readonly number: number; readonly hash: string; readonly seen: boolean }[],
  scenes: readonly { readonly venue: string; readonly number: number; readonly hash: string; readonly seen: boolean }[],
): StudyCandidate[] {
  const pad = (n: number) => String(n).padStart(4, '0');
  return [
    ...study.map((p) => ({ source: 'study' as const, hash: p.hash, tier: p.tier, order: `a${pad(p.number)}`, seen: p.seen, group: String(p.tier) })),
    ...scenes.flatMap((p) => {
      const tier = SCENE_VENUE_TIER[p.venue];
      return tier ? [{ source: 'scene' as const, hash: p.hash, tier, order: `b${p.venue}${pad(p.number)}`, seen: p.seen, group: p.venue }] : [];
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
  a: { readonly tier: number; readonly fanService: number; readonly seed: string; readonly last?: string | undefined; readonly hasCostume?: boolean },
): StudyPick {
  const cap = studyTierCap(a.fanService);
  for (let tier = Math.min(a.tier, cap); tier >= 1; tier--) {
    const pool0 = candidates.filter((c) => c.tier === tier).sort((x, y) => (x.order < y.order ? -1 : x.order > y.order ? 1 : 0));
    if (pool0.length === 0) continue;
    const unseen = pool0.filter((c) => !c.seen);
    const reset = unseen.length === 0;
    const pool = reset ? (pool0.length > 1 ? pool0.filter((c) => c.hash !== a.last) : pool0) : unseen;
    const i = Number(hash64('study-photo', a.seed) % BigInt(pool.length));
    return { kind: 'PHOTO', photo: pool[i]!, tier, reset };
  }
  return a.hasCostume ? { kind: 'COSTUME' } : { kind: 'BASE' };
}
