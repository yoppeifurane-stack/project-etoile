/**
 * Building a question for a card (docs/02 §10.2, docs/06 §4.15): what is shown or played, and
 * the choices or the expected typed answer. Choices come from other words of the same part of
 * speech (falling back to any word), seeded by the card so a question is the same each time it is
 * built for the same review.
 * @see docs/02_gdd.md §10.2
 */
import { hasContext, hasGender, withArticle } from './cards.ts';
import { hashSeed, seededRandom, shuffled, type Random } from './random.ts';
import type { Mode, VocabItem } from './types.ts';

/** What the learner sees or hears first. */
export type Prompt =
  | { readonly kind: 'WORD'; readonly text: string }
  | { readonly kind: 'MEANING'; readonly text: string; readonly pos: VocabItem['pos'] }
  | { readonly kind: 'AUDIO'; readonly speak: string }
  | { readonly kind: 'SENTENCE'; readonly text: string; readonly translation: string };

/** A choice: its label, or a sound to play (the sound question). */
export interface Choice {
  readonly label: string;
  /** Text for the voice (the sound question's choices are played, not read). */
  readonly speak?: string;
  readonly itemId?: string;
}

export type Answer =
  | { readonly kind: 'CHOICE'; readonly choices: readonly Choice[]; readonly correct: number }
  | { readonly kind: 'TYPED'; readonly expected: string; readonly accept: readonly string[]; readonly noun: boolean };

export interface Question {
  readonly itemId: string;
  readonly mode: Mode;
  readonly prompt: Prompt;
  readonly answer: Answer;
}

/** The blank in a context sentence. */
export const BLANK = '＿＿＿';

const CHOICES = 4;
const SOUND_CHOICES = 3;

const main = (x: VocabItem) => x.meanings[0] ?? '';

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
/** Whether two words' levels are at most one apart (a word without a level is near every word). */
function nearLevel(a: VocabItem, b: VocabItem): boolean {
  const i = LEVELS.indexOf(a.cefr ?? '');
  const j = LEVELS.indexOf(b.cefr ?? '');
  return i < 0 || j < 0 || Math.abs(i - j) <= 1;
}

/**
 * `n` other words with distinct `key`s (not the answer's): the same part of speech and a near level
 * first (an A1 word is not asked among C1 words), then the same part of speech, then any word.
 */
function distractors(
  item: VocabItem,
  pool: readonly VocabItem[],
  n: number,
  r: Random,
  key: (x: VocabItem) => string,
  usable: (x: VocabItem) => boolean = () => true,
): VocabItem[] {
  const seen = new Set([key(item).toLowerCase()]);
  const out: VocabItem[] = [];
  const others = pool.filter((x) => x.id !== item.id && usable(x));
  const same = others.filter((x) => x.pos === item.pos);
  const groups = [
    same.filter((x) => nearLevel(item, x)),
    same.filter((x) => !nearLevel(item, x)),
    others.filter((x) => x.pos !== item.pos),
  ];
  for (const group of groups)
    for (const x of shuffled(group, r)) {
      if (out.length >= n) return out;
      const k = key(x).toLowerCase();
      if (k === '' || seen.has(k)) continue;
      seen.add(k);
      out.push(x);
    }
  return out;
}

/** Choices with the answer at a random place. */
function choiceAnswer(right: Choice, wrong: readonly Choice[], r: Random): Answer {
  const all = shuffled([right, ...wrong], r);
  return { kind: 'CHOICE', choices: all, correct: all.indexOf(right) };
}

const meaningChoice = (x: VocabItem): Choice => ({ label: main(x), itemId: x.id });

/**
 * The question of a word in a form. `pool` is the deck (or decks) the choices are drawn from;
 * `seed` varies the choices between reviews (e.g. the review count).
 * @see docs/02 §10.2
 */
export function buildQuestion(item: VocabItem, mode: Mode, pool: readonly VocabItem[], seed = 0): Question {
  const r = seededRandom(hashSeed(`${item.id}:${mode}:${seed}`));
  const base = { itemId: item.id, mode };
  switch (mode) {
    case 'RECOG':
    case 'LISTEN': {
      const wrong = distractors(item, pool, CHOICES - 1, r, main).map(meaningChoice);
      return {
        ...base,
        prompt: mode === 'RECOG' ? { kind: 'WORD', text: withArticle(item) } : { kind: 'AUDIO', speak: withArticle(item) },
        answer: choiceAnswer(meaningChoice(item), wrong, r),
      };
    }
    case 'RECALL':
    case 'DICTATION': {
      const accept = [item.lemma, ...(item.feminine && item.feminine !== item.lemma ? [item.feminine] : [])];
      return {
        ...base,
        prompt: mode === 'RECALL' ? { kind: 'MEANING', text: item.meanings.join('、'), pos: item.pos } : { kind: 'AUDIO', speak: withArticle(item) },
        answer: { kind: 'TYPED', expected: item.lemma, accept, noun: item.pos === 'n' },
      };
    }
    case 'SOUND': {
      const wrong = distractors(item, pool, SOUND_CHOICES - 1, r, (x) => x.lemma).map((x) => ({ label: x.lemma, speak: x.lemma, itemId: x.id }));
      return {
        ...base,
        prompt: { kind: 'WORD', text: item.lemma },
        answer: choiceAnswer({ label: item.lemma, speak: item.lemma, itemId: item.id }, wrong, r),
      };
    }
    case 'GENDER': {
      if (!hasGender(item)) throw new Error(`${item.id}: no le/la question`);
      // The noun alone (the article would give it away); two choices.
      const choices: Choice[] = [{ label: 'le' }, { label: 'la' }];
      return { ...base, prompt: { kind: 'WORD', text: item.lemma }, answer: { kind: 'CHOICE', choices, correct: item.gender === 'm' ? 0 : 1 } };
    }
    case 'CONTEXT': {
      if (!hasContext(item)) throw new Error(`${item.id}: no context question`);
      const form = item.exampleForm!;
      // The choices take the blank's capital (a sentence-initial "Bonjour" would give itself away).
      const upper = form[0] !== form[0]!.toLowerCase();
      const cased = (t: string) => (upper ? t[0]!.toUpperCase() : t[0]!.toLowerCase()) + t.slice(1);
      const wrong = distractors(item, pool, CHOICES - 1, r, (x) => cased(x.exampleForm ?? ''), hasContext).map((x) => ({ label: cased(x.exampleForm!), itemId: x.id }));
      return {
        ...base,
        prompt: { kind: 'SENTENCE', text: item.exampleFr!.replace(form, BLANK), translation: item.exampleJa ?? '' },
        answer: choiceAnswer({ label: form, itemId: item.id }, wrong, r),
      };
    }
  }
}
