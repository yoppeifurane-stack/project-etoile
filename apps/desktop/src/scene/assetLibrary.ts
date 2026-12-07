/**
 * The 「素材」 screen's rules (AS-13b, docs/12 §10.3): the places' pages, the keys of a cell or a
 * row, whether a key has an imported file, the app's own or none, the required count, and how a
 * bulk add reads file names. No React here (tested alone).
 * @see docs/12_assets.md §10.3
 */
import { allNeeds, has, parseName, type AssetKind, type Manifest, type Scenes, type Vocabulary } from '@etoile/assets';

/** The places' pages (docs/12 §2; the recovery facility of Phase 13 on its own page). */
export const PLACE_GROUPS = [
  { id: 'daily', places: ['office', 'locker', 'practice_field', 'stadium', 'gym', 'cafeteria', 'city', 'cafe'] },
  // The streets of Paris (ADR-020, T14-04): without their own art the game shows `city`.
  { id: 'paris', places: ['city_montmartre', 'city_marais', 'city_seine', 'city_saint_germain', 'city_champs', 'city_canal'] },
  { id: 'study', places: ['library'] },
  { id: 'travel', places: ['hotel', 'airport', 'beach', 'camp'] },
  { id: 'outing', places: ['cinema', 'aquarium', 'night_view', 'shopping', 'amusement_park', 'museum', 'bowling', 'food_stall', 'drive'] },
  { id: 'romance', places: ['night_drive', 'onsen', 'night_pool', 'cruise', 'festival', 'apartment'] },
  { id: 'recovery', places: ['sauna', 'pool', 'jacuzzi', 'massage', 'spa'] },
] as const;
export type PlaceGroup = (typeof PLACE_GROUPS)[number]['id'];

/** The weather of the cells ('clear' is no word in the name). */
export const WEATHERS = ['clear', 'rain', 'snow', 'fog'] as const;
export type Weather = (typeof WEATHERS)[number];

/** A background's key: `place_time[_weather]`. */
export function bgKey(place: string, time: string, weather: string): string {
  return weather && weather !== 'clear' ? `${place}_${time}_${weather}` : `${place}_${time}`;
}

/** What a key has: an imported file, only the app's, or none. */
export type KeyState = 'user' | 'app' | 'none';

export function keyState(m: Manifest, kind: AssetKind, key: string): KeyState {
  const list = m[kind][key] ?? [];
  if (list.some((e) => e.source === 'user')) return 'user';
  return list.length > 0 ? 'app' : 'none';
}

/** The required assets filled (imported and the app's together) and how many there are. */
export function requiredCount(m: Manifest, v: Vocabulary, scenes: Scenes): { have: number; total: number } {
  const req = allNeeds(v, scenes).filter((n) => !n.optional);
  return { have: req.filter((n) => has(m, n)).length, total: req.length };
}

/**
 * The rows of a sound or video tab: music by the keys the scenes ask for (required first, then the
 * others the scenes may ask for), jingles and effects by their events.
 */
export function rowKeys(kind: Exclude<AssetKind, 'bg'>, v: Vocabulary, scenes: Scenes): string[] {
  if (kind === 'jingle') return [...v.jingle.events];
  if (kind === 'fx') return [...v.fx.events];
  const needs = allNeeds(v, scenes).filter((n) => n.kind === 'bgm');
  const req = needs.filter((n) => !n.optional).map((n) => n.key);
  const opt = needs.filter((n) => n.optional).map((n) => n.key);
  return [...new Set([...req, ...opt])];
}

/** A file of a bulk add: read by its name (docs/12 §2), or left for the table. */
export type BulkItem<F> =
  | { readonly file: F; readonly named: true; readonly key: string; readonly number: number }
  | { readonly file: F; readonly named: false };

/**
 * Reads a bulk add's files by name: a name of the rules goes to its key (its number kept, 1 when it
 * has none), any other is asked in the table.
 */
export function readBulk<F extends { readonly name: string }>(kind: AssetKind, files: readonly F[], v: Vocabulary): BulkItem<F>[] {
  return files.map((file) => {
    const p = parseName(kind, file.name, v);
    return p.ok ? { file, named: true, key: p.key, number: p.index } : { file, named: false };
  });
}
