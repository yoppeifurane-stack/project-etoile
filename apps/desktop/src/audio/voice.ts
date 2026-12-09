/**
 * A character's imported voice for a slot (docs/12 §10.4; the study's T17-06, the home, cut-in, MVP
 * and win T21-04): the slot's next voice in turn (not the last one played), at the 「声」 volume.
 * None imported, and nothing plays (the words are shown as ever).
 * @see docs/12_assets.md §10.4
 */
import { isVoiceScene, nextStudyVoice, voiceKey } from '@etoile/assets';
import type { ArtLibrary } from '../art/library.ts';
import { director } from '../scene/director.ts';
import { audio } from './index.ts';

/** Where the last voice played of each slot is kept (this device), for the turn. */
const VOICE_LAST = 'etoile.studyVoice';

/** Plays her voice for the scene; whether one played. @see docs/12 §10.4 */
export function playVoice(lib: ArtLibrary, character: string, scene: string): boolean {
  if (!isVoiceScene(scene)) return false;
  const key = voiceKey(character, scene);
  let last: Record<string, number> = {};
  try {
    last = JSON.parse(localStorage.getItem(VOICE_LAST) ?? '{}') as Record<string, number>;
  } catch {
    // no storage: the turn starts again
  }
  const v = nextStudyVoice(director.provider.user, key, last[key]);
  if (!v) return false;
  audio.voice({ key, url: lib.assetUrl(v.hash, 'asset'), file: v.hash });
  try {
    localStorage.setItem(VOICE_LAST, JSON.stringify({ ...last, [key]: v.number }));
  } catch {
    // no storage
  }
  return true;
}

/** Whether she has a voice in the slot (nothing played). @see docs/12 §10.4 */
export function hasVoice(character: string, scene: string): boolean {
  return isVoiceScene(scene) && nextStudyVoice(director.provider.user, voiceKey(character, scene)) !== undefined;
}
