/**
 * The imported assets joined to the scenes (AS-13, docs/12 §10): the art library's list given to
 * the director at start and after every import or removal.
 * @see docs/12_assets.md §10
 */
import { useEffect } from 'react';
import type { ArtLibrary } from '../art/library.ts';
import { director } from './director.ts';

/** Reads the library's imported assets and hands them to the director (errors leave the app's standard). */
export async function refreshUserAssets(lib: ArtLibrary): Promise<void> {
  try {
    const rows = await lib.assets();
    director.setUserAssets(rows, (hash, variant) => lib.assetUrl(hash, variant));
  } catch {
    // No library (the browser preview without one, or it failed): the app's own files stay.
  }
}

/** Loads the imported assets once the app starts. */
export function useUserAssets(lib: ArtLibrary): void {
  useEffect(() => {
    void refreshUserAssets(lib);
  }, [lib]);
}

/** Whether a URL is an imported file (the art library's protocol), not one in the app. */
export function isLibraryUrl(url: string): boolean {
  return /^etoile-art:|^https?:\/\/etoile-art\.localhost\//.test(url);
}
