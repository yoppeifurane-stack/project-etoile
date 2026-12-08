/**
 * The accessibility settings (docs/06 §7, T7-05): the text size (three steps), the UI zoom
 * (90–150%) and less motion. They belong to the screen in front of the player, not to a save: kept
 * in the browser's storage of this device, and applied on the root element (`data-text`,
 * `data-motion`, `--ui-zoom`: the body's zoom).
 * @see docs/06_ui_ux.md §7
 */
export const TEXT_SIZES = ['S', 'M', 'L'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export const ZOOMS = [90, 100, 110, 120, 130, 140, 150] as const;

export interface A11yPrefs {
  readonly text: TextSize;
  readonly zoom: number;
  readonly reduceMotion: boolean;
  /** Enter (and Space) on the stage moves the day on too (T9-07; off: a key never moves the day by mistake). */
  readonly stageEnter: boolean;
  /** The phone's haptics (T17-05; on by default). Not a motion: 「動きを減らす」 leaves it alone. */
  readonly vibrate: boolean;
}

export const DEFAULT_PREFS: A11yPrefs = { text: 'M', zoom: 100, reduceMotion: false, stageEnter: false, vibrate: true };
const KEY = 'etoile.a11y';

/** The saved settings, or the defaults (storage can be missing or refuse: a private window). */
export function loadPrefs(): A11yPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    const x = JSON.parse(raw) as Partial<A11yPrefs>;
    return {
      text: TEXT_SIZES.includes(x.text as TextSize) ? (x.text as TextSize) : DEFAULT_PREFS.text,
      zoom: (ZOOMS as readonly number[]).includes(Number(x.zoom))
        ? Number(x.zoom)
        : DEFAULT_PREFS.zoom,
      reduceMotion: x.reduceMotion === true,
      stageEnter: x.stageEnter === true,
      vibrate: x.vibrate !== false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

/** Applies the settings to the page (and keeps them for the next start). */
export function applyPrefs(p: A11yPrefs, root: HTMLElement = document.documentElement): void {
  root.dataset['text'] = p.text;
  if (p.reduceMotion) root.dataset['motion'] = 'reduce';
  else delete root.dataset['motion'];
  root.style.setProperty('--ui-zoom', String(p.zoom / 100));
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // no storage: the settings last until the window closes
  }
}
