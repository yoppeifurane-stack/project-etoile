/**
 * The learning data (docs/02 §10.1, docs/08 §11): a vocabulary item and the question forms.
 * @see docs/02_gdd.md §10.1–10.2, docs/08_data_model.md §11
 */

/** Parts of speech of the decks. */
export const PARTS_OF_SPEECH = ['n', 'v', 'adj', 'adv', 'prep', 'conj', 'pron', 'det', 'num', 'interj', 'expr'] as const;
export type PartOfSpeech = (typeof PARTS_OF_SPEECH)[number];

/** A word of a deck (a built-in deck's JSON, or a user's CSV). */
export interface VocabItem {
  readonly id: string;
  readonly deckId: string;
  readonly lemma: string;
  readonly pos: PartOfSpeech;
  /** Nouns: m / f. */
  readonly gender?: 'm' | 'f' | null;
  readonly plural?: string | null;
  /** Nouns used only in the plural (les gens, les vacances): no le/la question. */
  readonly pluralOnly?: boolean;
  /** Adjectives and person nouns: the feminine form. */
  readonly feminine?: string | null;
  /** Broad IPA without slashes. */
  readonly ipa?: string | null;
  /** Japanese meanings, the main one first. */
  readonly meanings: readonly string[];
  readonly exampleFr?: string | null;
  readonly exampleJa?: string | null;
  /** The exact text of exampleFr that is this word (the blank of the context question). */
  readonly exampleForm?: string | null;
  readonly cefr?: string | null;
  readonly freqRank?: number | null;
  readonly notes?: string | null;
  readonly tags?: readonly string[];
  /** Its genre (T15-08): food, city, sport, feeling, season, art, nature, life, work, fashion. */
  readonly genre?: string | null;
}

/** The question forms (docs/02 §10.2); one card per word and form (docs/02 §10.3). */
export const MODES = ['RECOG', 'RECALL', 'LISTEN', 'DICTATION', 'SOUND', 'GENDER', 'CONTEXT'] as const;
export type Mode = (typeof MODES)[number];

/**
 * The one kind of learning points (T12-19, ADR-019; IT/TD/MP before): its key in the wallet and in
 * learning.db (`wallet.point_type`, `wallet_ledger.point_type`).
 * @see docs/02 §10.4
 */
export const POINT = 'PT' as const;
export type PointType = typeof POINT;

/** Forms answered by typing (productive: × the production factor, docs/02 §10.4). */
export const TYPED_MODES: ReadonlySet<Mode> = new Set<Mode>(['RECALL', 'DICTATION']);

/** Forms that need sound (TTS audio or the OS voice, docs/02 §10.9). */
export const AUDIO_MODES: ReadonlySet<Mode> = new Set<Mode>(['LISTEN', 'DICTATION', 'SOUND']);
