/**
 * The glossary (docs/06 §8, T7-04): the terms of `content/glossary.ja.json`, found by id or by the
 * word shown on screen (the term or one of its aliases).
 * @see docs/06_ui_ux.md §8
 */
import data from '../../../../content/glossary.ja.json';
import tutorial from '../../../../content/tutorial.json';

export interface Term {
  readonly id: string;
  readonly term: string;
  readonly aliases?: readonly string[];
  readonly category: string;
  readonly text: string;
}

export const GLOSSARY: readonly Term[] = data.terms;
export const CATEGORIES: readonly { readonly id: string; readonly nameJa: string }[] =
  data.categories;
export const TUTORIAL = tutorial;
export type GuideScreen = keyof typeof tutorial.screens;

const byWord = new Map<string, Term>();
for (const x of GLOSSARY) for (const w of [x.term, ...(x.aliases ?? [])]) byWord.set(w, x);
const byId = new Map(GLOSSARY.map((x) => [x.id, x]));

/** A term by its id, or by the word as written (`Cover 3`, `カバー3`, `QB`). */
export function findTerm(key: string): Term | undefined {
  return byId.get(key) ?? byWord.get(key);
}

/** The terms whose name, aliases or text contain every word of `q` (all of them for an empty q). */
export function searchTerms(q: string, category?: string): Term[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return GLOSSARY.filter(
    (x) =>
      (!category || x.category === category) &&
      words.every((w) =>
        [x.term, ...(x.aliases ?? []), x.text].some((s) => s.toLowerCase().includes(w)),
      ),
  );
}

/** A screen's guide lines (three at most, docs/02 §15). */
export function guideLines(screen: string): readonly string[] {
  return (tutorial.screens as Record<string, readonly string[]>)[screen] ?? [];
}
