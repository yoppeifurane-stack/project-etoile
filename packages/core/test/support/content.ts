/**
 * Loads the real content/ for core's tests.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { loadContent, type ContentFile, type LoadedContent } from '@etoile/content';

const dir = new URL('../../../../content/', import.meta.url).pathname;
let cached: LoadedContent | null = null;

export function content(): LoadedContent {
  if (cached) return cached;
  const files: ContentFile[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.json'))
        files.push({ path: relative(dir, p).split(sep).join('/'), text: readFileSync(p, 'utf8') });
    }
  };
  walk(dir);
  cached = loadContent(files);
  return cached;
}
