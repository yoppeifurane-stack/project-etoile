/**
 * The scenes (docs/12 §5): a scene key and its context give the names of the background, the
 * music, the jingle and the effect.
 * @see docs/12_assets.md §5
 */
import type { Scenes } from './types.ts';

/** The context a screen passes (all strings; a missing value expands to ''). */
export type SceneContext = Readonly<Record<string, string | undefined>>;

/** The names a scene asks for (before the fallbacks). */
export interface SceneAssets {
  readonly bg?: string;
  readonly bgm?: string;
  readonly jingle?: string;
  readonly fx?: string;
}

/**
 * Fills `{var}` in a pattern from the context and the variables. `{weather}` of 'clear' is empty;
 * an empty value drops its leading underscore.
 */
export function expand(pattern: string, ctx: SceneContext, scenes: Scenes): string {
  const value = (name: string): string => {
    const v = scenes.variables[name];
    if (v) return v.map[ctx[v.from] ?? ''] ?? v.map['*'] ?? '';
    const raw = ctx[name] ?? '';
    return name === 'weather' && raw === 'clear' ? '' : raw;
  };
  return pattern
    .replace(/_?\{([a-zA-Z]+)\}/g, (m, name: string) => {
      const val = value(name);
      if (val === '') return '';
      return m.startsWith('_') ? `_${val}` : val;
    })
    .replace(/^_+/, '');
}

/** The asset names of a scene with a context; an unknown scene asks for nothing. */
export function sceneAssets(sceneKey: string, ctx: SceneContext, scenes: Scenes): SceneAssets {
  const s = scenes.scenes[sceneKey];
  if (!s) return {};
  const out: { bg?: string; bgm?: string; jingle?: string; fx?: string } = {};
  for (const k of ['bg', 'bgm', 'jingle', 'fx'] as const) {
    const p = s[k];
    if (p !== undefined) {
      const name = expand(p, ctx, scenes);
      if (name) out[k] = name;
    }
  }
  return out;
}
