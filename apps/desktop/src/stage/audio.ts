/**
 * The sound effects' hook (docs/06 §4.0, T6-05; T12-02): a screen asks for an effect by name. It
 * plays the effect's jingle when that has a file, else the synthesized effect (`audio/synth.ts`).
 * The music and the jingles of the scenes go through the SceneDirector (docs/12 §7).
 * @see docs/06_ui_ux.md §3.1
 * @see docs/12_assets.md §7
 */
import { director } from '../scene/director.ts';
import { isSeName, type SeName } from '../audio/synth.ts';

let lastSe: string | null = null;
let lastAt = -Infinity;
const playedAt = new Map<string, number>();

/** Not the same effect twice within this (ms): many UP! at once are one sound. */
const SAME_GAP = 90;

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : 0);

/**
 * A sound effect (a button, a notice, an UP!). `click` is the old name of `tap`.
 * @see docs/06_ui_ux.md §3.1
 */
export function playSe(name: SeName | 'click'): void {
  const se: SeName = name === 'click' || !isSeName(name) ? 'tap' : name;
  const now = nowMs();
  lastSe = name;
  lastAt = now;
  if (now - (playedAt.get(se) ?? -Infinity) < SAME_GAP) return;
  playedAt.set(se, now);
  director.sound(se);
}

/** The effect asked for last (tests). */
export const currentSe = () => lastSe;

/** When the last effect was asked for (ms; the button's own tap gives way to it). */
export const lastSeAt = () => lastAt;

/**
 * A moment's jingle event (T18-01): the file when there is one, else its synthesized effect. Counts
 * as the last effect asked for (the button's own tap gives way to it).
 * @see docs/06_ui_ux.md §3.3
 */
export function playJingleEvent(key: string): void {
  const now = nowMs();
  lastSe = key;
  lastAt = now;
  if (now - (playedAt.get(key) ?? -Infinity) < SAME_GAP) return;
  playedAt.set(key, now);
  director.soundEvent(key);
}
