/**
 * How the GM watches (T20-02, docs/02 §17.4): the highlights only (the default; the other plays
 * fold into a line), every play, or the result only. Kept on this device, like the accessibility
 * settings: the next game opens the same way.
 * @see docs/02_gdd.md §17.4
 */
export const WATCH_MODES = ['HIGHLIGHTS', 'ALL', 'RESULT'] as const;
export type WatchMode = (typeof WATCH_MODES)[number];
const KEY = 'etoile.watch';

/** The mode kept, or the highlights (storage can be missing or refuse). */
export function loadWatchMode(): WatchMode {
  try {
    const v = localStorage.getItem(KEY);
    return WATCH_MODES.includes(v as WatchMode) ? (v as WatchMode) : 'HIGHLIGHTS';
  } catch {
    return 'HIGHLIGHTS';
  }
}

/** Keeps the mode for the next game. */
export function saveWatchMode(m: WatchMode): void {
  try {
    localStorage.setItem(KEY, m);
  } catch {
    // no storage: the mode lasts until the window closes
  }
}

/**
 * Where the highlights mode shows next: just past the next highlight from `shown`, or the end of
 * the plays there are when none is left.
 * @see docs/02 §17.4
 */
export function nextHighlight(plays: readonly { readonly highlight?: string }[], shown: number): number {
  for (let i = shown; i < plays.length; i++) if (plays[i]!.highlight) return i + 1;
  return plays.length;
}
