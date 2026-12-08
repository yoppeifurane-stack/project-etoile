/**
 * The phone's haptics (T17-05, docs/06 §4.15): a light tap for a right answer, a firmer one for a
 * run or a photo switch, a success for the toast. Through the Tauri haptics plugin, on the phone
 * only (iOS and Android; the desktop and a plain browser do nothing). The 「振動」 setting turns it
 * off (`a11y/prefs.ts`). It never waits and never fails a screen. No network (rule 8).
 * @see docs/06_ui_ux.md §4.15
 */
import { inTauri } from './ipc/tauri-sql.ts';
import { isMobile } from './platform.ts';
import { loadPrefs } from './a11y/prefs.ts';

/** The strengths of `content/ui/feel.json` (T18-01); the study's names (T17-05) stay: RIGHT = LIGHT, TOAST = SUCCESS. */
export type Haptic = 'LIGHT' | 'MEDIUM' | 'STRONG' | 'SUCCESS' | 'RIGHT' | 'TOAST';

type Backend = (h: Haptic) => Promise<unknown>;

/** The plugin, loaded only on the phone (its JS asks the native side; desktop never calls it). */
const plugin: Backend = async (h) => {
  const m = await import('@tauri-apps/plugin-haptics');
  if (h === 'TOAST' || h === 'SUCCESS') return m.notificationFeedback('success');
  return m.impactFeedback(h === 'RIGHT' || h === 'LIGHT' ? 'light' : h === 'MEDIUM' ? 'medium' : 'heavy');
};

let backend: Backend | null = null;
let asked: Haptic[] = [];

/** Tests: a backend that records (null back to the default). */
export function setHapticBackend(b: Backend | null): void {
  backend = b;
  asked = [];
}

/** What was asked for (tests). */
export const hapticsAsked = (): readonly Haptic[] => asked;

/** Whether the device can vibrate here: in the app, on a phone. */
export const canVibrate = (): boolean => backend !== null || (inTauri() && isMobile());

/**
 * One haptic, when the setting is on and the device has them. Fire and forget.
 * @see docs/06 §4.15
 */
export function haptic(h: Haptic): void {
  if (!loadPrefs().vibrate || !canVibrate()) return;
  asked = [...asked, h];
  void (backend ?? plugin)(h).catch(() => undefined);
}
