/**
 * The content folder bundled into the worker (Vite reads the JSON files as text at build time),
 * loaded and checked the same way as the tools do (`loadContent`).
 * @see docs/08_data_model.md §12
 */
import { loadContent, type ContentFile, type LoadedContent } from '@etoile/content';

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
