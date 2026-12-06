/**
 * The file names (docs/12 §2): `place_time[_weather][_n][_wide]` for a background (portrait;
 * `_wide` the optional landscape one, AS-12), `scene[_mood][_n]` for
 * music, `event[_n]` for a jingle or an effect. Places contain underscores, so a name is read by
 * the longest word of the vocabulary that fits.
 * @see docs/12_assets.md §2
 */
import type { AssetKind, Vocabulary } from './types.ts';

/** The extensions each kind takes (lower case). §1 */
export const EXTENSIONS: Readonly<Record<AssetKind, readonly string[]>> = {
  bg: ['png', 'jpg', 'jpeg', 'webp'],
  bgm: ['mp3', 'wav', 'ogg', 'm4a', 'flac'],
  jingle: ['mp3', 'wav', 'ogg', 'm4a', 'flac'],
  fx: ['mp4', 'mov', 'webm', 'gif'],
};

/** A name read: its key (without the number) and its number (1 when none). */
export interface ParsedName {
  readonly ok: true;
  readonly kind: AssetKind;
  readonly key: string;
  readonly index: number;
  readonly ext: string;
  /** bg: location, time, weather ('' = clear); bgm: scene, mood ('' = none); jingle/fx: event. */
  readonly parts: Readonly<Record<string, string>>;
  /** bg: the landscape version (`…_wide`, AS-12); the base is portrait. */
  readonly wide: boolean;
}
export interface BadName {
  readonly ok: false;
  readonly reason: string;
  /** Close names that would be read (keys, with the file's number and extension). */
  readonly suggestions: readonly string[];
}

/** The longest word of `words` at the start of `rest` followed by `_` or the end. */
function take(rest: string, words: readonly string[]): { word: string; rest: string } | undefined {
  let best: string | undefined;
  for (const w of words) if ((rest === w || rest.startsWith(`${w}_`)) && (!best || w.length > best.length)) best = w;
  return best === undefined ? undefined : { word: best, rest: rest.slice(best.length + 1) };
}

/** The parts of a key without its number, or a reason. */
function readKey(kind: AssetKind, base: string, v: Vocabulary): Readonly<Record<string, string>> | string {
  if (kind === 'bg') {
    const loc = take(base, v.bg.locations);
    if (!loc) return 'the place is not one of the vocabulary';
    const time = take(loc.rest, v.bg.times);
    if (!time) return 'the time of day (day, evening, night) is missing or unknown';
    if (time.rest === '') return { location: loc.word, time: time.word, weather: '' };
    const weather = take(time.rest, v.bg.weathers);
    if (!weather || weather.rest !== '') return 'the weather (rain, snow, fog) is unknown, or a word is left over';
    return { location: loc.word, time: time.word, weather: weather.word };
  }
  if (kind === 'bgm') {
    const scene = take(base, v.bgm.scenes);
    if (!scene) return 'the scene is not one of the vocabulary';
    if (scene.rest === '') return { scene: scene.word, mood: '' };
    const mood = take(scene.rest, v.bgm.moods);
    if (!mood || mood.rest !== '') return 'the mood is unknown, or a word is left over';
    return { scene: scene.word, mood: mood.word };
  }
  const events = kind === 'jingle' ? v.jingle.events : v.fx.events;
  return events.includes(base) ? { event: base } : 'the event is not one of the vocabulary';
}

/** Every key a kind can have (for the suggestions and the to-do list). */
export function allKeys(kind: AssetKind, v: Vocabulary): string[] {
  if (kind === 'bg') {
    const out: string[] = [];
    for (const l of v.bg.locations) for (const t of v.bg.times) for (const w of ['', ...v.bg.weathers]) out.push(w ? `${l}_${t}_${w}` : `${l}_${t}`);
    return out;
  }
  if (kind === 'bgm') return v.bgm.scenes.flatMap((s) => [s, ...v.bgm.moods.map((m) => `${s}_${m}`)]);
  return [...(kind === 'jingle' ? v.jingle.events : v.fx.events)];
}

/** The edit distance (Levenshtein). */
export function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * Reads a file name of a kind. A bad name gets a reason and up to three close names.
 * @see docs/12 §2
 */
export function parseName(kind: AssetKind, fileName: string, v: Vocabulary): ParsedName | BadName {
  const dot = fileName.lastIndexOf('.');
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  const original = dot > 0 ? fileName.slice(0, dot) : fileName;
  let base = original;
  const fail = (reason: string): BadName => {
    const clean = original.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
    const isWide = kind === 'bg' && clean.endsWith(`_${v.bg.wide}`);
    const m = /^(.*?)(?:_(\d+))?$/.exec(isWide ? clean.slice(0, -v.bg.wide.length - 1) : clean)!;
    const stem = m[1]!;
    const tail = `${m[2] && Number(m[2]) >= 2 ? `_${Number(m[2])}` : ''}${isWide ? `_${v.bg.wide}` : ''}.${EXTENSIONS[kind].includes(ext) ? ext : EXTENSIONS[kind][0]!}`;
    const ranked = allKeys(kind, v)
      .map((k) => ({ k, d: distance(stem, k) }))
      .sort((a, b) => a.d - b.d || a.k.length - b.k.length || (a.k < b.k ? -1 : 1));
    return { ok: false, reason, suggestions: ranked.slice(0, 3).map((x) => `${x.k}${tail}`) };
  };
  if (!EXTENSIONS[kind].includes(ext)) return fail(`the extension must be one of ${EXTENSIONS[kind].join(', ')}`);
  if (!/^[a-z0-9_]+$/.test(base)) return fail('only lower-case letters, digits and underscores');
  // A landscape background ends with `_wide` (after the number, AS-12).
  let wide = false;
  if (kind === 'bg' && base.endsWith(`_${v.bg.wide}`)) {
    wide = true;
    base = base.slice(0, -v.bg.wide.length - 1);
  }
  let index = 1;
  const num = /^(.+)_(\d+)$/.exec(base);
  if (num) {
    index = Number(num[2]);
    if (index < 1) return fail('the number starts at 1 (or 2: no number is the first)');
    base = num[1]!;
  }
  const parts = readKey(kind, base, v);
  if (typeof parts === 'string') return fail(parts);
  return { ok: true, kind, key: base, index, ext, parts, wide };
}
