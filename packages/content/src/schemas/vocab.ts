/**
 * `content/vocab/*.json` — a built-in vocabulary deck (T5-05): put into learning.db on first start.
 * One word a line of the deck; the cards and questions are made from it by `@etoile/learning`.
 * @see docs/02_gdd.md §10.1, docs/08_data_model.md §11
 */
import { z } from 'zod';

/** The genres of words and topics (T15-08; the same as `TOPIC_GENRES` of @etoile/learning). */
export const VOCAB_GENRES = ['food', 'city', 'sport', 'feeling', 'season', 'art', 'nature', 'life', 'work', 'fashion'] as const;
import { VersionSchema } from './common.ts';

/** The same list as `@etoile/learning` PARTS_OF_SPEECH. */
export const VOCAB_POS = [
  'n',
  'v',
  'adj',
  'adv',
  'prep',
  'conj',
  'pron',
  'det',
  'num',
  'interj',
  'expr',
] as const;

const Text = z.string().min(1);

export const VocabItemSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9]+-\d{4}$/, 'id like a1-0001'),
    lemma: Text,
    pos: z.enum(VOCAB_POS),
    /** Nouns only. */
    gender: z.enum(['m', 'f']).optional(),
    plural: Text.optional(),
    /** Nouns used only in the plural (les gens): no le/la question. */
    pluralOnly: z.literal(true).optional(),
    feminine: Text.optional(),
    /** Broad IPA without slashes; ɡ (U+0261), not g. */
    ipa: z
      .string()
      .regex(/^[^/[\]g]+$/, 'IPA without slashes, with ɡ (U+0261)')
      .optional(),
    meanings: z.array(Text).min(1),
    exampleFr: Text,
    /** The exact text of exampleFr that is the word (once). */
    exampleForm: Text,
    exampleJa: Text,
    notes: Text.optional(),
    freqRank: z.number().int().positive().optional(),
    tags: z.array(Text).optional(),
    /** The Paris deck (T15-06): the outing spot (`dates.json`) whose district the word opens. */
    district: z.string().regex(/^[a-z_]+$/).optional(),
    /** Its genre (T15-08, docs/02 §10.12 の6): what a topic of it is about; unsure words are `life`. */
    genre: z.enum(VOCAB_GENRES),
  })
  .superRefine((x, ctx) => {
    if (x.gender !== undefined && x.pos !== 'n')
      ctx.addIssue({ code: 'custom', path: ['gender'], message: 'gender is for nouns only' });
    if (x.pos === 'n' && x.gender === undefined)
      ctx.addIssue({ code: 'custom', path: ['gender'], message: 'a noun needs a gender' });
    if (x.exampleFr.split(x.exampleForm).length !== 2)
      ctx.addIssue({
        code: 'custom',
        path: ['exampleForm'],
        message: 'must occur exactly once in exampleFr',
      });
  });
export type VocabItemContent = z.infer<typeof VocabItemSchema>;

export const VocabDeckSchema = z
  .strictObject({
    version: VersionSchema,
    id: z.string().regex(/^[a-z][a-z0-9_]*$/),
    name: Text,
    cefr: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
    /** Where the words come from, and the licence of the data. */
    source: Text,
    license: Text,
    items: z.array(VocabItemSchema).min(1),
  })
  .superRefine((d, ctx) => {
    const seen = new Set<string>();
    d.items.forEach((x, i) => {
      for (const key of [x.id, `${x.lemma}|${x.pos}`]) {
        if (seen.has(key))
          ctx.addIssue({ code: 'custom', path: ['items', i], message: `duplicate ${key}` });
        seen.add(key);
      }
    });
  });
export type VocabDeck = z.infer<typeof VocabDeckSchema>;
