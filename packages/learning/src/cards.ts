/**
 * Which question forms a word has (one card each, docs/02 §10.3) and how a noun is shown with
 * its article. @see docs/02 §10.2, §10.3
 */
import { MODES, type Mode, type VocabItem } from './types.ts';

const VOWEL_START = /^[aeiouyàâäéèêëîïôöûùüœæh]/i;

/** Nouns starting with an aspirated h take le/la, not l' (none in Core A1 yet). */
const ASPIRATED_H = new Set(['haricot', 'hasard', 'haut', 'héros', 'hibou', 'hockey', 'homard', 'honte', 'huit']);

/** Does the word elide le/la to l' (une voyelle ou un h muet)? */
export function elides(word: string): boolean {
  const w = word.toLowerCase();
  return VOWEL_START.test(w) && !ASPIRATED_H.has(w.split(/[\s-]/)[0]!);
}

/** Has a le/la question: a noun of one gender, not used only in the plural. */
export function hasGender(item: VocabItem): boolean {
  return item.pos === 'n' && (item.gender === 'm' || item.gender === 'f') && !item.pluralOnly;
}

/** A noun with its definite article (la gare, l'heure, les gens); other words as they are. */
export function withArticle(item: VocabItem): string {
  if (item.pos !== 'n' || !item.gender) return item.lemma;
  if (item.pluralOnly) return `les ${item.lemma}`;
  if (elides(item.lemma)) return `l'${item.lemma}`;
  return `${item.gender === 'm' ? 'le' : 'la'} ${item.lemma}`;
}

/** The context question needs the word's own text in the example. */
export function hasContext(item: VocabItem): boolean {
  return !!item.exampleFr && !!item.exampleForm && item.exampleFr.includes(item.exampleForm);
}

/**
 * The forms a word gets. Every word: recognition, recall, listening, dictation and sound; nouns
 * of one gender: le/la; words with an example that holds them: context.
 * @see docs/02 §10.2
 */
export function cardModes(item: VocabItem): Mode[] {
  return MODES.filter((m) => (m === 'GENDER' ? hasGender(item) : m === 'CONTEXT' ? hasContext(item) : true));
}
