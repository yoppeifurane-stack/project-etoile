/**
 * The app's AudioManager, joined to the SceneDirector, the gestures that allow sound and the
 * window's visibility (docs/12 §7, T8-03).
 * @see docs/12_assets.md §7, docs/adr/ADR-012-ios.md
 */
import { director } from '../scene/director.ts';
import { AudioManager } from './manager.ts';
import { loadVolumes, saveVolumes, type Volumes } from './settings.ts';
import { primeSpeech } from '../learning/speech.ts';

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
}
