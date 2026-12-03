/**
 * Objective scoring (docs/02 §10.2, §10.4): typed answers ignore case, spacing, the curly
 * apostrophe and, for nouns, the article; an answer that is right but for accents (é/e, œ/oe) or
 * a hyphen is told apart as "accents only" — a partial answer (FSRS Hard, docs/02 §10.3).
 * @see docs/02_gdd.md §10.2
 */
import type { Answer } from './questions.ts';

export type Verdict = 'CORRECT' | 'ACCENT' | 'WRONG';

const ARTICLE = /^(?:le|la|les|un|une|des|l')\s*/;

/** Case, spaces, apostrophes and closing punctuation do not count. */
export function normalize(s: string): string {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’‘ʼ`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*[.!?。！？]+$/, '')
    .replace(/\s*'\s*/g, "'");
}

/** Accents, ligatures and hyphens folded: what is left when only those are wrong. */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[-\s]+/g, ' ')
    .trim();
}

/** A typed answer against the expected word and its accepted forms. @see docs/02 §10.2 */
export function scoreTyped(input: string, answer: Extract<Answer, { kind: 'TYPED' }>): Verdict {
  const strip = (s: string) => (answer.noun ? normalize(s).replace(ARTICLE, '') : normalize(s));
  const given = strip(input);
  if (given === '') return 'WRONG';
  const targets = answer.accept.map(strip);
  if (targets.includes(given)) return 'CORRECT';
  return targets.some((t) => fold(t) === fold(given)) ? 'ACCENT' : 'WRONG';
}

/** A choice against the answer. */
export function scoreChoice(index: number, answer: Extract<Answer, { kind: 'CHOICE' }>): Verdict {
  return index === answer.correct ? 'CORRECT' : 'WRONG';
}
