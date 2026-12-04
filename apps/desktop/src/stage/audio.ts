/**
 * The sound's hooks (docs/06 §4.0, T6-05): the stage asks for its music by the scene key and for a
 * sound effect by name. Silent until the sound comes: nothing is played, the requests are kept for
 * the tests.
 * @see docs/06_ui_ux.md §4.0
 */
let lastBgm: string | null = null;

/** The music of a scene (`<location>.<time>.<weather>`); silent for now. */
export function playBgm(sceneKey: string): void {
  lastBgm = sceneKey;
}

/** A sound effect (a button, a notice); silent for now. */
export function playSe(_name: string): void {}

/** The scene whose music was asked for last (tests). */
export const currentBgm = () => lastBgm;
