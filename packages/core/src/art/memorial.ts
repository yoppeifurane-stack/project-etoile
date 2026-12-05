/**
 * The memorial prompt (docs/11 §5.3, T6-13): the style block, the scene of the milestone (place,
 * time, weather), each character's look (docs/11 §5.1), the team's colours, the adult statement and
 * the freedom left to the artist. English only; the game copies it, it never sends it anywhere.
 * @see docs/11_art_pipeline.md §5.3, docs/02_gdd.md §11.11
 */
import { colorName, fillTemplate, promptVars, type PromptInput } from './prompt.ts';

/** The prompt's parts (`memorial_prompts.json`). */
export interface MemorialTemplate {
  readonly style: string;
  readonly character: string;
  /** A unique character's line: `{look}` is her own looks (T7-11). */
  readonly characterLook: string;
  readonly team: string;
  readonly colors: string;
  readonly adults: string;
  readonly freedom: string;
  readonly kinds: Readonly<Record<string, { readonly scene: string; readonly place: string; readonly time: string }>>;
  readonly details: Readonly<Record<string, string>>;
}

export interface MemorialInput {
  readonly kind: string;
  /** An award's or a record's code (`{detail}`). */
  readonly detail?: string | undefined;
  /** The user's own style block; the template's when empty. */
  readonly style?: string | undefined;
  readonly weather?: string | undefined;
  /** An event picture's own scene (T7-17, the event's `art`), instead of the kind's. */
  readonly scene?: { readonly scene: string; readonly place: string; readonly time: string } | undefined;
  readonly colors: { readonly primary: string; readonly secondary: string };
  /** The characters in the picture (none: the team). */
  readonly cast: readonly (Omit<PromptInput, 'lang' | 'slot'> & { readonly look?: string | undefined })[];
}

const WEATHER: Readonly<Record<string, string>> = {
  clear: 'clear sky',
  rain: 'light rain',
  snow: 'falling snow',
  fog: 'soft fog',
};

/** The memorial prompt of a milestone. @see docs/11 §5.3 */
export function memorialPrompt(t: MemorialTemplate, i: MemorialInput): string {
  const k = i.scene ?? t.kinds[i.kind];
  if (!k) throw new Error(`no memorial scene for ${i.kind}`);
  const detail = i.detail ? (t.details[i.detail] ?? i.detail) : '';
  const weather = i.weather ? WEATHER[i.weather] : undefined;
  const scene = [k.scene.replace('{detail}', detail), k.place, k.time, ...(weather ? [weather] : [])].join(', ');
  const people =
    i.cast.length === 0
      ? [t.team]
      : i.cast.map((c, n) => {
          // A unique character is drawn by her own looks (T7-11), a generated player by her appearance.
          const body = c.look ? t.characterLook.replace('{look}', c.look) : t.character;
          const line = fillTemplate(body, promptVars({ ...c, lang: 'en', slot: 'CARD' }), 'en');
          return i.cast.length === 1 ? line.replace(/\n/g, ' ') : `character ${n + 1}: ${line.replace(/\n/g, ' ')}`;
        });
  const colors = t.colors
    .replace('{color_primary}', colorName(i.colors.primary, 'en'))
    .replace('{primary_hex}', i.colors.primary)
    .replace('{color_secondary}', colorName(i.colors.secondary, 'en'))
    .replace('{secondary_hex}', i.colors.secondary);
  return [(i.style ?? '').trim() || t.style, scene, ...people, colors, t.adults, t.freedom].join('\n');
}
