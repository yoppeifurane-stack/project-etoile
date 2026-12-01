/**
 * Loads the real content/ for tests (through content-lint's loader, so it is checked).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { loadContent, type ContentFile, type LoadedContent } from '@etoile/content';

const dir = new URL('../../../../content/', import.meta.url).pathname;

function files(): ContentFile[] {
  const out: ContentFile[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.json'))
        out.push({ path: relative(dir, p).split(sep).join('/'), text: readFileSync(p, 'utf8') });
    }
  };
  walk(dir);
  return out;
}

let cached: LoadedContent | null = null;

/** The checked content (loaded once per test file). */
export function content(): LoadedContent {
  cached ??= loadContent(files());
  return cached;
}

let formula: LoadedContent | null = null;

/**
 * The content with the talent spread switched off (`eff.spread` 1, docs/03 §5.2): for unit tests
 * that check a resolution formula `k × (rating difference)` against raw ratings. Match-level
 * tests and the golden matches use `content()`.
 */
export function formulaContent(): LoadedContent {
  const c = content();
  formula ??= { ...c, balance: { ...c.balance, eff: { ...c.balance.eff, spread: 1 } } };
  return formula;
}

/** The balance with the talent spread switched off (see `formulaContent`). */
export function noSpread<B extends { eff: { spread: number } }>(balance: B): B {
  return { ...balance, eff: { ...balance.eff, spread: 1 } };
}
