/**
 * The app's AudioManager, joined to the SceneDirector, the gestures that allow sound and the
 * window's visibility (docs/12 §7, T8-03).
 * @see docs/12_assets.md §7, docs/adr/ADR-012-ios.md
 */
import { director } from '../scene/director.ts';
import { AudioManager } from './manager.ts';
import { loadVolumes, saveVolumes, type Volumes } from './settings.ts';
import { primeSpeech } from '../learning/speech.ts';
import { lastSeAt, playSe } from '../stage/audio.ts';
import { isSeName } from './synth.ts';

export const audio = new AudioManager({ volumes: loadVolumes(), onError: (file) => director.fail(file) });
director.audio = audio;

/** Changes and saves the volumes. */
export function changeVolumes(v: Volumes): void {
  audio.setVolumes(v);
  saveVolumes(v);
}

/**
 * The gestures that allow sound (T8-03): a click, the end of a tap or a key. On the iPhone a
 * touch's `pointerdown` does not count, so the end of the touch is listened for too. The
 * listeners stay: a later gesture starts the sound again after a call or another app's sound,
 * and the first one also readies the OS voice (`primeSpeech`).
 */
export const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

/** Listens for the gestures that allow sound and for the window being hidden. */
export function installAudio(win: Window = window): void {
  let primed = false;
  const unlock = () => {
    if (!primed) {
      primed = true;
      primeSpeech();
    }
    if (!audio.running) audio.unlock();
  };
  for (const g of GESTURES) win.addEventListener(g, unlock, { capture: true, passive: true });
  win.document.addEventListener('visibilitychange', () => audio.setHidden(win.document.hidden));
  // Every button sounds (T12-02): after the button's own handler (bubbling to the window), unless
  // it asked for its own effect just now. The main step decides, `data-se` names another effect.
  win.addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest?.('button');
    if (!b || (b as HTMLButtonElement).disabled) return;
    // The shared controls feel their own tap at the press (T18-01, ui/feel.ts).
    if (b.hasAttribute('data-feel')) return;
    if (performance.now() - lastSeAt() < 60) return;
    const named = b.getAttribute('data-se');
    playSe(named && isSeName(named) ? named : b.matches('.primary, .main-action') ? 'decide' : 'tap');
  });
}
