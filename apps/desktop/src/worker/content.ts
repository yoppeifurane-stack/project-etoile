/**
 * The content folder bundled into the worker (Vite reads the JSON files as text at build time),
 * loaded and checked the same way as the tools do (`loadContent`).
 * @see docs/08_data_model.md §12
 */
import { loadContent, type ContentFile, type Economy, type LoadedContent } from '@etoile/content';
import { economyAt } from '@etoile/core';

const raw = import.meta.glob('../../../../content/**/*.json', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

let cached: LoadedContent | null = null;

/** The game content (parsed once). */
export function content(): LoadedContent {
  if (!cached) {
    const files: ContentFile[] = Object.entries(raw).map(([path, text]) => ({
      path: path.slice(path.indexOf('/content/') + '/content/'.length),
      text,
    }));
    cached = loadContent(files);
  }
  return cached;
}

let scale = 1;
let scaled: Economy | null = null;

/**
 * The economy of the save's current year (T4-14): salaries grow with the cap. Set once a job
 * (`setEconomyScale`, from jobs.ts); 1 before a save exists.
 * @see docs/02 §8.1
 */
export function economy(): Economy {
  if (!scaled) scaled = economyAt(content().economy, scale);
  return scaled;
}

/** The current year's cap ÷ the first year's. */
export function setEconomyScale(s: number): void {
  if (s === scale) return;
  scale = s;
  scaled = null;
}
