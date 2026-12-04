/**
 * The learning partner's lines (docs/02 §10.8, T6-14): a template of `relationship.json` with a
 * word the user learned (`{word}`, `{meaning}`, `{example}`, `{exampleJa}`), chosen by a key so the
 * same moment says the same thing.
 * @see docs/02_gdd.md §10.8
 */
import type { VocabItem } from '@etoile/learning';

/** A stable pick (FNV-1a over the key). */
export function pickBy<T>(items: readonly T[], key: string): T | undefined {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0;
  return items.length ? items[h % items.length] : undefined;
}

/** A line with a word filled in; undefined when the line needs an example the word does not have. */
export function partnerLine(template: string, item?: VocabItem): string | undefined {
  if (/\{(word|meaning)\}/.test(template) && !item) return undefined;
  if (/\{example(Ja)?\}/.test(template) && !(item?.exampleFr && item.exampleJa)) return undefined;
  return template
    .replace(/\{word\}/g, item?.lemma ?? '')
    .replace(/\{meaning\}/g, item?.meanings[0] ?? '')
    .replace(/\{example\}/g, item?.exampleFr ?? '')
    .replace(/\{exampleJa\}/g, item?.exampleJa ?? '');
}
