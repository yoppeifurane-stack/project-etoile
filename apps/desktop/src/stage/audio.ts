/**
 * The sound effects' hook (docs/06 §4.0, T6-05). The music and the jingles go through the
 * SceneDirector (docs/12 §7); a button's click asks for its effect by name here.
 * @see docs/06_ui_ux.md §4.0
 */
import { audio } from '../audio/index.ts';

let lastSe: string | null = null;

/** A sound effect (a button, a notice). */
export function playSe(name: string): void {
  lastSe = name;
  audio.se(name);
}

/** The effect asked for last (tests). */
export const currentSe = () => lastSe;
