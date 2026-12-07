/**
 * Scene photos (ADR-018, docs/11 §12, T13-03): the file names `名_姓_場所_番号.png`, and the photo a
 * visit shows — one not seen yet, chosen by the visit's hash; when every one has been seen they
 * start over, leaving out the last one shown.
 * @see docs/11_art_pipeline.md §12
 */
import { hash64 } from '@etoile/engine';
import { normalizeName } from './filename.ts';
import { positionEn } from './prompt.ts';

/** The place words of the file names (the ids of `content/scenes/venues.json`). */
export const SCENE_VENUES = ['sauna', 'pool', 'jacuzzi', 'massage', 'nightpool', 'spa'] as const;
export type SceneVenue = (typeof SCENE_VENUES)[number];

/** A main character as the file names know her: the content key and her romaji names. */
export interface SceneCharacter {
  readonly key: string;
  readonly firstName: string;
  readonly lastName: string;
}

export interface ParsedSceneName {
  readonly key: string;
  readonly venue: SceneVenue;
  /** The number in the name (1 or more), or undefined (the next free one). */
  readonly number?: number;
}

const isVenue = (w: string): w is SceneVenue => (SCENE_VENUES as readonly string[]).includes(w);

/**
 * `eva_carlisle_sauna_01.png` → Eva, the sauna, 1 (the full name, or the first name alone when it
 * is the content key; any case; png, jpeg or webp). Undefined when it is not a scene photo's name.
 * @see docs/11 §12
 */
export function parseSceneFilename(file: string, characters: readonly SceneCharacter[]): ParsedSceneName | undefined {
  const m = /^(.+)\.(png|jpe?g|webp)$/i.exec(file.replace(/^.*[\\/]/, '').trim());
  if (!m) return undefined;
  const parts = m[1]!.toLowerCase().split(/[_\s-]+/).filter((x) => x !== '');
  const at = parts.findIndex((x, i) => i > 0 && isVenue(x));
  if (at < 1) return undefined;
  const rest = parts.slice(at + 1);
  if (rest.length > 1 || (rest.length === 1 && !/^\d{1,4}$/.test(rest[0]!))) return undefined;
  const head = normalizeName(parts.slice(0, at).join(''));
  const who = characters.filter((c) => normalizeName(c.firstName + c.lastName) === head);
  const found = who.length === 1 ? who[0] : characters.find((c) => c.key === head);
  if (!found) return undefined;
  const number = rest.length === 1 ? Number(rest[0]) : 0;
  return { key: found.key, venue: parts[at] as SceneVenue, ...(number > 0 ? { number } : {}) };
}

/** The file name a photo is written as (`eva_carlisle_sauna_01.png`). */
export function sceneFilename(c: SceneCharacter, venue: SceneVenue, number: number, ext = 'png'): string {
  const word = (s: string) => normalizeName(s);
  return `${word(c.firstName)}_${word(c.lastName)}_${venue}_${String(number).padStart(2, '0')}.${ext === 'jpeg' ? 'jpg' : ext}`;
}

export interface ScenePick {
  readonly hash: string;
  /** Every photo had been seen: the others are to be marked unseen. */
  readonly reset: boolean;
}

/**
 * The photo a visit shows (docs/11 §12): one not seen yet, by the visit's hash; when all are seen,
 * any but `last` (the one shown before). Undefined when she has no photo there.
 * @see docs/11 §12
 */
export function pickScenePhoto(
  photos: readonly { readonly hash: string; readonly number: number; readonly seen: boolean }[],
  visit: string,
  last?: string,
): ScenePick | undefined {
  if (photos.length === 0) return undefined;
  const sorted = [...photos].sort((a, b) => a.number - b.number);
  const unseen = sorted.filter((p) => !p.seen);
  const reset = unseen.length === 0;
  const pool = reset ? (sorted.length > 1 ? sorted.filter((p) => p.hash !== last) : sorted) : unseen;
  const i = Number(hash64('scene-photo', visit) % BigInt(pool.length));
  return { hash: pool[i]!.hash, reset };
}

/** What a scene photo's prompt is made of (docs/11 §12, T13-04; content `scenes/venues.json` `photo`). */
export interface ScenePromptInput {
  /** Her name in English (first and last). */
  readonly name: string;
  readonly position: string;
  /** Her looks in English (content `looks.en`). */
  readonly looks: string;
  /** The user's FACE SHEET (T7-17), if any. */
  readonly faceSheet?: string | undefined;
  readonly place: {
    readonly setting: string;
    readonly gestures: readonly string[];
    readonly outfit: string;
    readonly cover: string;
    /** The place's fan-service level (2 swimwear, 3 towels). */
    readonly tier: number;
  };
  readonly shared: {
    readonly attach: string;
    readonly style: string;
    /** Expressions and head angles; one of each drawn by the seed (T13-06). */
    readonly expressions: readonly string[];
    readonly heads: readonly string[];
    readonly rules: string;
    readonly softer: string;
  };
  /** The gestures are drawn by its hash (a new draw each time the user asks for one). */
  readonly seed: string;
}

/** Three of the place's gestures, different ones, by the seed's hash. */
export function sceneGestures(gestures: readonly string[], seed: string, n = 3): string[] {
  const pool = [...gestures];
  const out: string[] = [];
  for (let k = 0; k < n && pool.length > 0; k++) {
    const i = Number(hash64('scene-gesture', seed, k) % BigInt(pool.length));
    out.push(pool.splice(i, 1)[0]!);
  }
  return out;
}

/** One of the choices by the seed's hash, on its own stream (independent of the gestures). */
export function sceneDraw(choices: readonly string[], stream: string, seed: string): string {
  if (choices.length === 0) return '';
  return choices[Number(hash64(stream, seed) % BigInt(choices.length))]!;
}

/**
 * A scene photo's English prompt (docs/11 §12): the attachment line first, her looks and FACE
 * SHEET, the place's sheet (the same paragraph for everyone), three gestures to choose from, an
 * expression and a head angle (T13-06, each drawn on its own stream), the outfit, the photo style
 * and the rules; the line to add when refused last. The game copies it and
 * never sends it anywhere (rule 8).
 * @see docs/11 §12
 */
export function scenePrompt(i: ScenePromptInput): string {
  const face = i.faceSheet?.trim();
  const gestures = sceneGestures(i.place.gestures, i.seed);
  return [
    i.shared.attach,
    `CHARACTER — ${i.name}: adult woman, 20 years old, professional American football ${positionEn(i.position)}; ${i.looks}${face ? `; FACE SHEET (keep this exact face): ${face}` : ''}`,
    `PLACE: ${i.place.setting}`,
    `POSE (choose one): ${gestures.map((g, k) => `${k + 1}) ${g}`).join('; ')}.`,
    `EXPRESSION: ${sceneDraw(i.shared.expressions, 'scene-expression', i.seed)}, clear and strong.`,
    `HEAD: ${sceneDraw(i.shared.heads, 'scene-head', i.seed)}; her eyes meet the camera.`,
    `OUTFIT: ${i.place.outfit}.`,
    i.shared.style,
    i.shared.rules.replaceAll('{cover}', i.place.cover).replaceAll('{tier}', String(i.place.tier)),
    `IF REFUSED: ${i.shared.softer}`,
  ].join('\n\n');
}
