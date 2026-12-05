/**
 * The portrait screen (width 700 px or less, docs/06 §9): where nothing scrolls (ADR-015) and the
 * long things are paged. Follows the window as it changes.
 * @see docs/06_ui_ux.md §9, docs/adr/ADR-015-iphone-ui.md
 */
import { useSyncExternalStore } from 'react';

export const PORTRAIT_QUERY = '(max-width: 700px)';

function query(): MediaQueryList | null {
  return typeof matchMedia === 'function' ? matchMedia(PORTRAIT_QUERY) : null;
}

/** Whether the screen is a portrait one now (false where it cannot be told: the tests, a worker). */
export function isPortrait(): boolean {
  return query()?.matches ?? false;
}

export function usePortrait(): boolean {
  return useSyncExternalStore(
    (f) => {
      const q = query();
      q?.addEventListener?.('change', f);
      return () => q?.removeEventListener?.('change', f);
    },
    isPortrait,
    () => false,
  );
}
