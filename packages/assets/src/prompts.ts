/**
 * The image and music generator prompts (docs/12 §8), built from `prompts.json`. The game only shows
 * and copies them; it never calls a generator (rule 8).
 * @see docs/12_assets.md §8
 */
import type { AssetKind, Vocabulary } from './types.ts';
import { parseName } from './names.ts';

/** `content/assets/prompts.json` (only what the builder reads). */
export interface Prompts {
  readonly bg: {
    /** The portrait background (2:3, the base; AS-12). */
    readonly template: string;
    /** The optional landscape one (`_wide`, 16:9). */
    readonly wide?: { readonly template: string };
    readonly places: Readonly<Record<string, string>>; readonly times: Readonly<Record<string, string>>; readonly weathers: Readonly<Record<string, string>> };
  readonly bgm: { readonly template: string; readonly scenes: Readonly<Record<string, string>>; readonly moods: Readonly<Record<string, string>> };
  readonly jingle: { readonly template: string; readonly events: Readonly<Record<string, string>> };
  readonly fx: { readonly template: string; readonly events: Readonly<Record<string, string>> };
}

const put = (template: string, values: Readonly<Record<string, string>>): string => template.replace(/\{([a-z]+)\}/g, (_, k: string) => values[k] ?? '');

/**
 * The prompt for a key (without its number), or '' when the key is not valid. `wide`: a
 * background's optional landscape version (AS-12).
 * @see docs/12 §8
 */
export function promptFor(kind: AssetKind, key: string, v: Vocabulary, p: Prompts, wide = false): string {
  const ext = kind === 'bg' ? 'png' : kind === 'fx' ? 'mp4' : 'mp3';
  const parsed = parseName(kind, `${key}.${ext}`, v);
  if (!parsed.ok) return '';
  const a = parsed.parts;
  if (kind === 'bg') return put(wide && p.bg.wide ? p.bg.wide.template : p.bg.template, { place: p.bg.places[a.location!] ?? a.location!, time: p.bg.times[a.time!] ?? a.time!, weather: p.bg.weathers[a.weather!] ?? '' });
  if (kind === 'bgm') return put(p.bgm.template, { scene: p.bgm.scenes[a.scene!] ?? a.scene!, mood: a.mood ? (p.bgm.moods[a.mood] ?? a.mood) : 'any' });
  const table = kind === 'jingle' ? p.jingle : p.fx;
  return put(table.template, { event: table.events[a.event!] ?? a.event! });
}
