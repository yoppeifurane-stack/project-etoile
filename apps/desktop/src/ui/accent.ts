/**
 * A character's own colour (T11-03, docs/06 §4.0): the light behind her on the showpiece screens
 * (the stage, an event, the character cards). Picked from her portrait's seed, so it stays hers;
 * the palette is bright enough for white text on its dark end and a glow on its light end.
 * @see docs/06_ui_ux.md §4.0
 */
export const ACCENTS = ['#e0607e', '#f08a4b', '#e5b33e', '#4fbf8f', '#3fb3c4', '#5b8def', '#9a6be0', '#d65fc0'] as const;

/** Her colour, from her portrait's seed (the same seed, the same colour). */
export function accentOf(seed: number): string {
  const n = Math.abs(Math.trunc(seed)) % ACCENTS.length;
  return ACCENTS[n]!;
}
