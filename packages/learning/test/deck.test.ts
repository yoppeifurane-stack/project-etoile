/**
 * The built-in deck (content/vocab/core_a1.json, T5-05) against every question form.
 * @see docs/02 §10.1, §10.2
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildQuestion, cardModes, scoreTyped, type VocabItem } from '../src/index.ts';

const deck = JSON.parse(readFileSync(new URL('../../../content/vocab/core_a1.json', import.meta.url), 'utf8')) as {
  id: string;
  items: Omit<VocabItem, 'deckId'>[];
};
const items: VocabItem[] = deck.items.map((x) => ({ ...x, deckId: deck.id }));

describe('Core A1 deck', () => {
  it('has 500 words', () => assert.equal(items.length, 500));

  it('makes every question of every word, with distinct choices and one right answer', () => {
    let n = 0;
    for (const item of items)
      for (const mode of cardModes(item))
        for (const seed of [0, 1]) {
          const q = buildQuestion(item, mode, items, seed);
          n++;
          if (q.answer.kind === 'CHOICE') {
            const labels = q.answer.choices.map((c) => c.label.toLowerCase());
            assert.equal(new Set(labels).size, labels.length, `${item.id} ${mode}: ${labels.join(' / ')}`);
            assert.ok(q.answer.choices.length >= 2, `${item.id} ${mode}`);
            if (mode === 'CONTEXT') {
              const caps = q.answer.choices.map((c) => c.label[0] !== c.label[0]!.toLowerCase());
              assert.ok(caps.every((x) => x === caps[0]), `${item.id}: choices give the answer away by case`);
            }
          } else {
            assert.equal(scoreTyped(item.lemma, q.answer), 'CORRECT', `${item.id} ${mode}`);
          }
        }
    assert.ok(n > 5000);
  });

  it('asks le/la for most nouns and a context question for every word', () => {
    const nouns = items.filter((x) => x.pos === 'n');
    const gender = nouns.filter((x) => cardModes(x).includes('GENDER'));
    assert.ok(gender.length >= nouns.length - 10);
    assert.ok(items.every((x) => cardModes(x).includes('CONTEXT')));
  });
});

describe('speech of the deck (T5-06)', () => {
  it('every text has its own audio file name', async () => {
    const { speechTexts, audioFileName } = await import('../src/index.ts');
    const texts = [...new Set(items.flatMap(speechTexts))];
    assert.ok(texts.length > 1000);
    assert.equal(new Set(texts.map(audioFileName)).size, texts.length);
    assert.match(audioFileName('la gare'), /^fr-[0-9a-f]{16}$/);
  });
});
