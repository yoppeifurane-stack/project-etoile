import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLANK,
  buildQuestion,
  cardModes,
  elides,
  hasGender,
  scoreChoice,
  scoreTyped,
  withArticle,
  type Answer,
  type VocabItem,
} from '../src/index.ts';

const item = (x: Partial<VocabItem> & Pick<VocabItem, 'id' | 'lemma' | 'pos'>): VocabItem => ({
  deckId: 't',
  meanings: [x.lemma.toUpperCase()],
  ...x,
});

const gare = item({ id: 'gare', lemma: 'gare', pos: 'n', gender: 'f', meanings: ['駅'], exampleFr: 'Où est la gare ?', exampleJa: '駅はどこですか。', exampleForm: 'gare' });
const heure = item({ id: 'heure', lemma: 'heure', pos: 'n', gender: 'f', meanings: ['時間'] });
const hotel = item({ id: 'hotel', lemma: 'hôtel', pos: 'n', gender: 'm', meanings: ['ホテル'] });
const gens = item({ id: 'gens', lemma: 'gens', pos: 'n', gender: 'm', pluralOnly: true, meanings: ['人々'] });
const etre = item({ id: 'etre', lemma: 'être', pos: 'v', meanings: ['である'], exampleFr: 'Je suis étudiante.', exampleJa: '私は学生です。', exampleForm: 'suis' });
const petit = item({ id: 'petit', lemma: 'petit', pos: 'adj', feminine: 'petite', meanings: ['小さい'] });
const pool: VocabItem[] = [
  gare,
  heure,
  hotel,
  gens,
  etre,
  petit,
  item({ id: 'pain', lemma: 'pain', pos: 'n', gender: 'm', meanings: ['パン'], exampleFr: 'Le pain est chaud.', exampleForm: 'pain' }),
  item({ id: 'eau', lemma: 'eau', pos: 'n', gender: 'f', meanings: ['水'], exampleFr: "L'eau est froide.", exampleForm: 'eau' }),
  item({ id: 'avoir', lemma: 'avoir', pos: 'v', meanings: ['持つ'], exampleFr: "J'ai un chien.", exampleForm: 'ai' }),
  item({ id: 'aller', lemma: 'aller', pos: 'v', meanings: ['行く'], exampleFr: 'Je vais à Paris.', exampleForm: 'vais' }),
  item({ id: 'faire', lemma: 'faire', pos: 'v', meanings: ['する'], exampleFr: 'Je fais du sport.', exampleForm: 'fais' }),
  item({ id: 'sport', lemma: 'sport', pos: 'n', gender: 'm', meanings: ['スポーツ'] }),
];

describe('cards and articles (docs/02 §10.2)', () => {
  it('nouns show their article; l’ before a vowel or a mute h; les for plural-only nouns', () => {
    assert.equal(withArticle(gare), 'la gare');
    assert.equal(withArticle(heure), "l'heure");
    assert.equal(withArticle(hotel), "l'hôtel");
    assert.equal(withArticle(gens), 'les gens');
    assert.equal(withArticle(etre), 'être');
    assert.equal(elides('haricot'), false);
  });

  it('le/la only for nouns of one gender; context only when the example holds the word', () => {
    assert.equal(hasGender(gare), true);
    assert.equal(hasGender(gens), false);
    assert.deepEqual(cardModes(gare), ['RECOG', 'RECALL', 'LISTEN', 'DICTATION', 'SOUND', 'GENDER', 'CONTEXT']);
    assert.deepEqual(cardModes(petit), ['RECOG', 'RECALL', 'LISTEN', 'DICTATION', 'SOUND']);
    assert.ok(!cardModes({ ...etre, exampleForm: 'est' }).includes('CONTEXT'));
  });
});

describe('questions (docs/02 §10.2)', () => {
  it('recognition: the word with its article, four meanings, distinct, the answer among them', () => {
    const q = buildQuestion(gare, 'RECOG', pool, 1);
    assert.deepEqual(q.prompt, { kind: 'WORD', text: 'la gare' });
    assert.equal(q.answer.kind, 'CHOICE');
    const a = q.answer as Extract<Answer, { kind: 'CHOICE' }>;
    assert.equal(a.choices.length, 4);
    assert.equal(new Set(a.choices.map((c) => c.label)).size, 4);
    assert.equal(a.choices[a.correct]!.label, '駅');
    // Same pos first: the three others are nouns.
    for (const c of a.choices) assert.equal(pool.find((x) => x.id === c.itemId)!.pos, 'n');
  });

  it('the wrong choices are of a near level first (an A1 word is not asked among C1 words)', () => {
    const lv = (id: string, cefr: string) => item({ id, lemma: id, pos: 'n', gender: 'm', meanings: [`意味${id}`], cefr });
    const a1 = lv('a', 'A1');
    const levelled = [a1, lv('b', 'A1'), lv('c', 'A2'), lv('d', 'B1'), lv('e', 'C1'), lv('f', 'C1'), lv('g', 'C1')];
    for (const seed of [1, 2, 3, 4, 5]) {
      const q = buildQuestion(a1, 'RECOG', levelled, seed).answer as Extract<Answer, { kind: 'CHOICE' }>;
      const ids = q.choices.map((c) => c.itemId).sort();
      // b and c are near (A1, A2); one of the far ones fills the fourth place.
      assert.ok(ids.includes('b') && ids.includes('c'), ids.join());
      assert.equal(ids.filter((x) => x === 'e' || x === 'f' || x === 'g' || x === 'd').length, 1);
    }
  });

  it('is the same for the same seed and may differ for another', () => {
    assert.deepEqual(buildQuestion(gare, 'RECOG', pool, 3), buildQuestion(gare, 'RECOG', pool, 3));
    const orders = new Set([1, 2, 3, 4, 5, 6].map((s) => JSON.stringify(buildQuestion(gare, 'RECOG', pool, s).answer)));
    assert.ok(orders.size > 1);
  });

  it('recall and dictation are typed; listening plays the word; sound offers three voices', () => {
    const r = buildQuestion(petit, 'RECALL', pool);
    assert.deepEqual(r.prompt, { kind: 'MEANING', text: '小さい', pos: 'adj' });
    assert.deepEqual(r.answer, { kind: 'TYPED', expected: 'petit', accept: ['petit', 'petite'], noun: false });
    assert.deepEqual(buildQuestion(gare, 'DICTATION', pool).prompt, { kind: 'AUDIO', speak: 'la gare' });
    assert.deepEqual(buildQuestion(gare, 'LISTEN', pool).prompt, { kind: 'AUDIO', speak: 'la gare' });
    const s = buildQuestion(gare, 'SOUND', pool).answer as Extract<Answer, { kind: 'CHOICE' }>;
    assert.equal(s.choices.length, 3);
    assert.equal(s.choices[s.correct]!.speak, 'gare');
  });

  it('le/la shows the noun alone; context blanks the word in its example', () => {
    const g = buildQuestion(hotel, 'GENDER', pool);
    assert.deepEqual(g.prompt, { kind: 'WORD', text: 'hôtel' });
    assert.equal((g.answer as Extract<Answer, { kind: 'CHOICE' }>).correct, 0);
    const c = buildQuestion(etre, 'CONTEXT', pool);
    assert.deepEqual(c.prompt, { kind: 'SENTENCE', text: `Je ${BLANK} étudiante.`, translation: '私は学生です。' });
    const a = c.answer as Extract<Answer, { kind: 'CHOICE' }>;
    assert.equal(a.choices[a.correct]!.label, 'suis');
    assert.deepEqual(new Set(a.choices.map((x) => x.label)).size, 4);
    assert.throws(() => buildQuestion(petit, 'CONTEXT', pool));
    assert.throws(() => buildQuestion(gens, 'GENDER', pool));
  });
});

describe('scoring (docs/02 §10.2)', () => {
  const typed = (expected: string, accept = [expected], noun = false) =>
    ({ kind: 'TYPED', expected, accept, noun }) as const;

  it('case, spaces, the curly apostrophe and final punctuation do not count', () => {
    assert.equal(scoreTyped('  Être ', typed('être')), 'CORRECT');
    assert.equal(scoreTyped('aujourd’hui.', typed("aujourd'hui")), 'CORRECT');
    assert.equal(scoreTyped('s il vous plaît', typed("s'il vous plaît")), 'WRONG');
  });

  it('nouns may be typed with or without an article', () => {
    assert.equal(scoreTyped('la gare', typed('gare', ['gare'], true)), 'CORRECT');
    assert.equal(scoreTyped("l'heure", typed('heure', ['heure'], true)), 'CORRECT');
    assert.equal(scoreTyped('gare', typed('gare', ['gare'], true)), 'CORRECT');
    // Not for other words: "la" is not stripped from a verb answer.
    assert.equal(scoreTyped('la être', typed('être')), 'WRONG');
  });

  it('accents, œ and hyphens only: a partial answer; anything else is wrong', () => {
    assert.equal(scoreTyped('etre', typed('être')), 'ACCENT');
    assert.equal(scoreTyped('soeur', typed('sœur', ['sœur'], true)), 'ACCENT');
    assert.equal(scoreTyped('peut etre', typed('peut-être')), 'ACCENT');
    assert.equal(scoreTyped('ètre', typed('être')), 'ACCENT');
    assert.equal(scoreTyped('etres', typed('être')), 'WRONG');
    assert.equal(scoreTyped('', typed('être')), 'WRONG');
  });

  it('the feminine form of an adjective is accepted', () => {
    assert.equal(scoreTyped('petite', typed('petit', ['petit', 'petite'])), 'CORRECT');
  });

  it('choices', () => {
    const a = { kind: 'CHOICE', choices: [{ label: 'a' }, { label: 'b' }], correct: 1 } as const;
    assert.equal(scoreChoice(1, a), 'CORRECT');
    assert.equal(scoreChoice(0, a), 'WRONG');
  });
});
