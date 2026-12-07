/**
 * The fallbacks (docs/12 §6): what a scene uses when the exact asset is missing, and the rotation
 * of numbered alternates. No randomness: an alternate is chosen by how many times the key was asked.
 * @see docs/12_assets.md §6
 */
import { orientationOf, type Manifest, type ManifestEntry, type Orientation, type Vocabulary } from './types.ts';

/** What a resolver remembers in a session: calls per key, files that failed to load. */
export interface ResolveState {
  readonly calls: Map<string, number>;
  readonly failed: Set<string>;
}

export function newResolveState(): ResolveState {
  return { calls: new Map(), failed: new Set() };
}

/** Records a file that could not be loaded; it is not used again in the session. */
export function markFailed(state: ResolveState, file: string): void {
  state.failed.add(file);
}

/**
 * The entries of a key to choose from (AS-13): the usable imported ones when there are any, else
 * the usable app ones; and the rotation key for that set.
 */
function layer(entries: readonly ManifestEntry[] | undefined, key: string, state: ResolveState): { usable: ManifestEntry[]; key: string } {
  const usable = (entries ?? []).filter((e) => !state.failed.has(e.file));
  const mine = usable.filter((e) => e.source === 'user');
  return mine.length > 0 ? { usable: mine, key: `${key}#user` } : { usable, key };
}

/**
 * The next usable alternate of a key (rotating), or undefined when none is usable. Imported
 * entries (AS-13) come first: the app's own are used only when none of them is usable.
 */
export function pick(entries: readonly ManifestEntry[] | undefined, key: string, state: ResolveState): ManifestEntry | undefined {
  const l = layer(entries, key, state);
  if (l.usable.length === 0) return undefined;
  const n = state.calls.get(l.key) ?? 0;
  state.calls.set(l.key, n + 1);
  return l.usable[n % l.usable.length];
}

/**
 * How a background is laid on the screen (AS-12): `cover` fills it (cut at the sides or the top);
 * `pillar` puts a portrait picture at full height in the middle of a landscape screen, the sides
 * filled with the same picture blurred and darkened.
 */
export type BgFit = 'cover' | 'pillar';

/** A background resolved: the entry, the key it came from and how to lay it, or the gradient. */
export type BgResult =
  | { readonly kind: 'asset'; readonly key: string; readonly entry: ManifestEntry; readonly fit: BgFit }
  | { readonly kind: 'gradient' };

/** The keys tried for a background, in order (exported for the to-do list and the tests). */
export function bgCandidates(location: string, time: string, weather: string, v: Vocabulary): string[] {
  const times = v.bg.times;
  const ti = times.indexOf(time);
  // the other times of day, nearest first (ties: the earlier one)
  const others = times
    .map((t, i) => ({ t, d: Math.abs(i - ti) }))
    .filter((x) => x.t !== time)
    .sort((a, b) => a.d - b.d || times.indexOf(a.t) - times.indexOf(b.t))
    .map((x) => x.t);
  const forPlace = (loc: string): string[] => {
    const out: string[] = [];
    const w = weather && weather !== 'clear' ? weather : '';
    if (w) out.push(`${loc}_${time}_${w}`);
    out.push(`${loc}_${time}`);
    for (const t of others) out.push(`${loc}_${t}`);
    return out;
  };
  const near = v.bg.near[location];
  return [...forPlace(location), ...(near && near !== location ? forPlace(near) : [])];
}

/**
 * Resolves a background for a screen's shape (AS-12): for each key of the fallbacks (exact → no
 * weather → other times → the near place, docs/12 §6), on a portrait screen the portrait picture
 * (cover), else the landscape one (cover); on a landscape screen the landscape one (cover), else
 * the portrait one at full height (pillar). The gradient when no key has any. Within a key the
 * imported pictures (AS-13) come first, in either shape, before the app's own (docs/12 §10).
 * @see docs/12 §6, §10
 */
export function resolveBg(
  m: Manifest,
  v: Vocabulary,
  state: ResolveState,
  location: string,
  time: string,
  weather: string,
  screen: Orientation = 'landscape',
): BgResult {
  for (const key of bgCandidates(location, time, weather, v)) {
    const every = (m.bg[key] ?? []).filter((e) => !state.failed.has(e.file));
    const mine = every.filter((e) => e.source === 'user');
    const all = mine.length > 0 ? mine : every;
    const tall = all.filter((e) => orientationOf(e) === 'portrait');
    const wide = all.filter((e) => orientationOf(e) === 'landscape');
    const fromTall = (): ManifestEntry | undefined => pick(tall, `${key}#portrait`, state);
    const fromWide = (): ManifestEntry | undefined => pick(wide, key, state);
    if (screen === 'portrait') {
      const e = fromTall() ?? fromWide();
      if (e) return { kind: 'asset', key, entry: e, fit: 'cover' };
    } else {
      const w = fromWide();
      if (w) return { kind: 'asset', key, entry: w, fit: 'cover' };
      const t = fromTall();
      if (t) return { kind: 'asset', key, entry: t, fit: 'pillar' };
    }
  }
  return { kind: 'gradient' };
}

/** The keys tried for music, in order. */
export function bgmCandidates(scene: string, mood: string, v: Vocabulary): string[] {
  const out: string[] = [];
  const add = (k: string): void => {
    if (!out.includes(k)) out.push(k);
  };
  if (mood) add(`${scene}_${mood}`);
  for (const m of (mood && v.bgm.nearMoods[mood]) || []) add(`${scene}_${m}`);
  add(scene);
  for (const m of v.bgm.moods) add(`${scene}_${m}`);
  return out;
}

/** Music resolved: a track, keep the current one, or silence. */
export type BgmResult =
  | { readonly kind: 'asset'; readonly key: string; readonly entry: ManifestEntry }
  | { readonly kind: 'keep' }
  | { readonly kind: 'silence' };

/**
 * Resolves music: exact → other moods of the scene → keep the current track → silence.
 * A key already playing is kept (no rotation while it loops).
 * @see docs/12 §6
 */
export function resolveBgm(m: Manifest, v: Vocabulary, state: ResolveState, scene: string, mood: string, current: string | undefined): BgmResult {
  for (const key of bgmCandidates(scene, mood, v)) {
    const entries = m.bgm[key];
    if (!entries || entries.every((e) => state.failed.has(e.file))) continue;
    if (current !== undefined && current === key) return { kind: 'keep' };
    const entry = pick(entries, key, state);
    if (entry) return { kind: 'asset', key, entry };
  }
  return current !== undefined ? { kind: 'keep' } : { kind: 'silence' };
}

/** A jingle or an effect resolved: the file, or nothing (silence / the text banner). */
export function resolveOne(entries: Readonly<Record<string, readonly ManifestEntry[]>>, state: ResolveState, key: string, kind: 'jingle' | 'fx'): ManifestEntry | undefined {
  return pick(entries[key], `${kind}:${key}`, state);
}
