/**
 * The assistant GM's imported pictures (T9-08, docs/11 §4.6): kept in the art library
 * (`character_art_presets`, key `assistant`), so every save and the pictures' zip share them. The
 * guide, the help and the stage read them here; the staff panel writes them and reloads.
 * @see docs/11_art_pipeline.md §4.6
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { Crop, PlayerArt } from '@etoile/core';
import { ASSISTANT_KEY } from '../ipc/protocol.ts';
import { useArt, type ArtLibrary, type CharacterPreset } from '../art/library.ts';

interface Entry {
  presets: readonly CharacterPreset[];
  loading: Promise<void> | null;
  loaded: boolean;
  readonly listeners: Set<() => void>;
}

const entries = new WeakMap<ArtLibrary, Entry>();
const EMPTY: readonly CharacterPreset[] = [];

function entry(lib: ArtLibrary): Entry {
  let e = entries.get(lib);
  if (!e) {
    e = { presets: EMPTY, loading: null, loaded: false, listeners: new Set() };
    entries.set(lib, e);
  }
  return e;
}

/** Reads her pictures again (after the staff panel changed them, or a zip was read). */
export function reloadAssistantArt(lib: ArtLibrary): Promise<void> {
  const e = entry(lib);
  e.loading = lib
    .presets(ASSISTANT_KEY)
    .then((p) => {
      e.presets = p;
    })
    .catch(() => {
      // No library (an old build) or a read error: the generated portrait stays.
      e.presets = EMPTY;
    })
    .finally(() => {
      e.loaded = true;
      e.loading = null;
      for (const f of e.listeners) f();
    });
  return e.loading;
}

/** Her pictures as a player's slots (the base ones) and her MAIN variants ('' = the base). */
export function assistantArt(presets: readonly CharacterPreset[]): { art: PlayerArt | undefined; variants: ReadonlyMap<string, string> } {
  const art: Record<string, { hash: string; crop: Crop | null }> = {};
  const variants = new Map<string, string>();
  for (const p of presets) {
    if (p.slot === 'MAIN') variants.set(p.variant, p.hash);
    if (p.variant !== '') continue;
    let crop: Crop | null = null;
    try {
      crop = p.cropJson ? (JSON.parse(p.cropJson) as Crop) : null;
    } catch {
      crop = null;
    }
    art[p.slot] = { hash: p.hash, crop };
  }
  return { art: Object.keys(art).length ? (art as PlayerArt) : undefined, variants };
}

/** Her pictures, loaded once per library and shared by every screen. */
export function useAssistantPresets(): readonly CharacterPreset[] {
  const lib = useArt();
  const e = entry(lib);
  const presets = useSyncExternalStore(
    (f) => {
      e.listeners.add(f);
      return () => e.listeners.delete(f);
    },
    () => e.presets,
  );
  useEffect(() => {
    if (!e.loaded && !e.loading) void reloadAssistantArt(lib);
  }, [lib, e]);
  return presets;
}
