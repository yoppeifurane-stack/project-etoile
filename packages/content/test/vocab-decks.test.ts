/**
 * The built-in decks taken together (T7-10): ids, words and ranks once across them, and the ranks
 * rising from deck to deck.
 * @see docs/02_gdd.md §10.1
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkVocabDecks, type VocabDeck } from '../src/index.ts';
import { checkParisDeck, MIN_DISTRICT } from '../src/lint.ts';

const item = (id: string, lemma: string, freqRank?: number) => ({
  id,
  lemma,
  pos: 'v' as const,
  genre: 'life' as const,
  meanings: ['する'],
  exampleFr: `Je ${lemma}.`,
  exampleForm: lemma,
  exampleJa: 'する。',
  ...(freqRank === undefined ? {} : { freqRank }),
});
const deck = (cefr: 'A1' | 'A2', items: VocabDeck['items']): VocabDeck => ({
  version: '1.0.0',
  id: `core_${cefr.toLowerCase()}`,
  name: `Core ${cefr}`,
  cefr,
  source: 'test',
  license: 'CC BY 4.0',
  items,
});
const run = (a1: VocabDeck, a2: VocabDeck) =>
  checkVocabDecks([
    { file: 'vocab/core_a1.json', deck: a1 },
    { file: 'vocab/core_a2.json', deck: a2 },
  ]).map((x) => x.message);

describe('the built-in decks together', () => {
  it('pass when ids, words and ranks are distinct and rise by deck', () => {
    assert.deepEqual(run(deck('A1', [item('a1-0001', 'aller', 1)]), deck('A2', [item('a2-0001', 'venir', 2)])), []);
  });

  it('a word, an id prefix, a rank or the order between decks is caught', () => {
    const msgs = run(
      deck('A1', [item('a1-0001', 'aller', 5), item('a1-0002', 'faire')]),
      deck('A2', [item('a2-0001', 'aller', 3), item('b1-0001', 'venir', 5)]),
    );
    assert.ok(msgs.some((m) => /word aller\|v is also in vocab\/core_a1/.test(m)), msgs.join('\n'));
    assert.ok(msgs.some((m) => /needs a frequency rank/.test(m)));
    assert.ok(msgs.some((m) => /should start with a2-/.test(m)));
    assert.ok(msgs.some((m) => /rank 5 is also used/.test(m)));
    assert.ok(msgs.some((m) => /not after the previous deck's 5/.test(m)));
  });
});

describe('the Paris deck (T15-06)', () => {
  const paris = (items: VocabDeck['items']): VocabDeck => ({ ...deck('A2', items), id: 'paris', name: 'Paris' });
  const spot = (id: string, lemma: string, freqRank: number, district?: string) => ({ ...item(id, lemma, freqRank), ...(district ? { district } : {}) });

  it('its ranks fall among the core ones; unique in it; a word of the core is still caught', () => {
    const core = deck('A1', [item('a1-0001', 'aller', 1), item('a1-0002', 'faire', 2)]);
    const ok = checkVocabDecks([
      { file: 'vocab/core_a1.json', deck: core },
      { file: 'vocab/paris.json', deck: paris([spot('pa-0001', 'flâner', 1, 'cafe'), spot('pa-0002', 'monter', 2, 'cafe')]) },
    ]);
    assert.deepEqual(ok, []);
    const bad = checkVocabDecks([
      { file: 'vocab/core_a1.json', deck: core },
      { file: 'vocab/paris.json', deck: paris([spot('pa-0001', 'aller', 1, 'cafe'), spot('pa-0002', 'monter', 1, 'cafe')]) },
    ]).map((x) => x.message);
    assert.ok(bad.some((m) => /word aller\|v is also in vocab\/core_a1/.test(m)), bad.join('\n'));
    assert.ok(bad.some((m) => /rank 1 is used twice/.test(m)), bad.join('\n'));
  });

  it('every word in a district that is a spot; every spot with enough words; the open ones are spots', () => {
    const words = Array.from({ length: MIN_DISTRICT }, (_, i) => spot(`pa-${String(i + 1).padStart(4, '0')}`, `mot${i}`, i + 1, 'cafe'));
    assert.deepEqual(checkParisDeck(paris(words), ['cafe'], ['cafe']), []);
    const msgs = checkParisDeck(paris([...words, spot('pa-0100', 'x', 100), spot('pa-0101', 'y', 101, 'moon')]), ['cafe', 'gym'], ['cafe', 'mars']).map((x) => x.message);
    assert.ok(msgs.some((m) => /needs its district/.test(m)));
    assert.ok(msgs.some((m) => /no outing spot moon/.test(m)));
    assert.ok(msgs.some((m) => /has 0 words, fewer than/.test(m)));
    assert.ok(msgs.some((m) => /no outing spot mars/.test(m)));
  });
});
