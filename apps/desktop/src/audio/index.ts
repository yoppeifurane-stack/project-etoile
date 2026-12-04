/**
 * The app's AudioManager, joined to the SceneDirector, the first gesture and the window's
 * visibility (docs/12 §7).
 * @see docs/12_assets.md §7
 */
import { director } from '../scene/director.ts';
import { AudioManager } from './manager.ts';
import { loadVolumes, saveVolumes, type Volumes } from './settings.ts';

export const audio = new AudioManager({ volumes: loadVolumes(), onError: (file) => director.fail(file) });
director.audio = audio;

/** Changes and saves the volumes. */
export function changeVolumes(v: Volumes): void {
  audio.setVolumes(v);
  saveVolumes(v);
}

/** Listens for the first click, tap or key (sound allowed) and for the window being hidden. */
export function installAudio(win: Window = window): void {
  const unlock = () => {
    audio.unlock();
    win.removeEventListener('pointerdown', unlock, true);
    win.removeEventListener('keydown', unlock, true);
  };
  win.addEventListener('pointerdown', unlock, true);
  win.addEventListener('keydown', unlock, true);
  win.document.addEventListener('visibilitychange', () => audio.setHidden(win.document.hidden));
}
