/**
 * What the scenes can ask for (docs/12 §9): every name a scene pattern can expand to. Used by the
 * to-do list and the asset status screen.
 * @see docs/12_assets.md §5, §9
 */
import type { AssetKind, Manifest, Scenes, Vocabulary } from './types.ts';

/** One name a scene can ask for; `optional` when it is a weather variant (the clear one is enough). */
export interface Need {
  readonly kind: AssetKind;
  readonly key: string;
  readonly optional: boolean;
}

/** The outcome words of `match.end` (a subset of the events). */
const OUTCOMES = ['win', 'loss', 'tie'] as const;

/** Fills `{name}` with `valueOf(name)`; an empty value drops its leading underscore. */
export function fill(pattern: string, valueOf: (name: string) => string): string {
  return pattern
    .replace(/_?\{([a-zA-Z]+)\}/g, (m, name: string) => {
      const val = valueOf(name);
      if (val === '') return '';
      return m.startsWith('_') ? `_${val}` : val;
    })
    .replace(/^_+/, '');
}

function valuesOf(name: string, kind: AssetKind, v: Vocabulary, scenes: Scenes): readonly string[] {
  const variable = scenes.variables[name];
  if (variable) return [...new Set(Object.values(variable.map))];
  if (name === 'location') return v.bg.locations;
  if (name === 'time') return v.bg.times;
  if (name === 'weather') return ['', ...v.bg.weathers];
  const events = kind === 'jingle' ? v.jingle.events : kind === 'fx' ? v.fx.events : [];
  if (name === 'outcome') return OUTCOMES.filter((o) => events.includes(o));
  return events;
}

/** Every name a pattern can expand to (in a stable order). */
export function expandAll(pattern: string, kind: AssetKind, v: Vocabulary, scenes: Scenes): Need[] {
  const names = [...new Set([...pattern.matchAll(/\{([a-zA-Z]+)\}/g)].map((m) => m[1]!))];
  let combos: Record<string, string>[] = [{}];
  for (const n of names) combos = combos.flatMap((c) => valuesOf(n, kind, v, scenes).map((x) => ({ ...c, [n]: x })));
  const out: Need[] = [];
  const seen = new Set<string>();
  for (const c of combos) {
    const key = fill(pattern, (n) => c[n] ?? '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ kind, key, optional: (c.weather ?? '') !== '' });
  }
  return out;
}

/** The names of each scene by kind. */
export function sceneNeeds(v: Vocabulary, scenes: Scenes): Record<string, Need[]> {
  const out: Record<string, Need[]> = {};
  for (const sceneKey of Object.keys(scenes.scenes).sort()) {
    const s = scenes.scenes[sceneKey]!;
    out[sceneKey] = (['bg', 'bgm', 'jingle', 'fx'] as const).flatMap((k) => (s[k] === undefined ? [] : expandAll(s[k]!, k, v, scenes)));
  }
  return out;
}

/** Every name any scene can ask for, without repeats: `first` on top, then required, then optional. */
export function allNeeds(v: Vocabulary, scenes: Scenes): Need[] {
  const map = new Map<string, Need>();
  for (const list of Object.values(sceneNeeds(v, scenes))) {
    for (const n of list) {
      const id = `${n.kind}:${n.key}`;
      const prev = map.get(id);
      if (!prev || (prev.optional && !n.optional)) map.set(id, n);
    }
  }
  const order: Record<AssetKind, number> = { bg: 0, bgm: 1, jingle: 2, fx: 3 };
  const byKind = (a: Need, b: Need): number => order[a.kind] - order[b.kind] || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  // a key of `first` counts once, for its earliest kind (a jingle before the effect of the same name)
  const firstOf = new Map<string, string>();
  for (const n of [...map.values()].sort(byKind)) if (scenes.first.includes(n.key) && !firstOf.has(n.key)) firstOf.set(n.key, `${n.kind}:${n.key}`);
  const firstRank = (n: Need): number => (firstOf.get(n.key) === `${n.kind}:${n.key}` ? scenes.first.indexOf(n.key) : 1e9);
  return [...map.values()].sort((a, b) => firstRank(a) - firstRank(b) || Number(a.optional) - Number(b.optional) || byKind(a, b));
}

/** Whether a need is one of the `first` (counted once per key). */
export function isFirst(n: Need, all: readonly Need[], scenes: Scenes): boolean {
  return all.slice(0, scenes.first.length).some((x) => x.kind === n.kind && x.key === n.key);
}

/** Whether the manifest has a name. */
export function has(m: Manifest, n: { kind: AssetKind; key: string }): boolean {
  return (m[n.kind][n.key]?.length ?? 0) > 0;
}
