/**
 * The built-in decks (content/vocab/core_*.json: A1 T5-05, A2–C1 T7-10) against every question form,
 * the choices drawn from all of them (as in the app, where every built-in deck is on).
 * @see docs/02 §10.1, §10.2
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildQuestion, cardModes, scoreTyped, type VocabItem } from '../src/index.ts';

const SIZES = { a1: 600, a2: 900, b1: 1200, b2: 1500, c1: 1800 } as const;
const decks = Object.keys(SIZES).map(
  (k) =>
    JSON.parse(readFileSync(new URL(`../../../content/vocab/core_${k}.json`, import.meta.url), 'utf8')) as {
      id: string;
      cefr: string;
      items: Omit<VocabItem, 'deckId'>[];
    },
);
const items: VocabItem[] = decks.flatMap((d) => d.items.map((x) => ({ ...x, deckId: d.id, cefr: d.cefr })));

describe('Core A1–C1 decks', () => {
  it('have 600, 900, 1,200, 1,500 and 1,800 words', () =>
    assert.deepEqual(
      decks.map((d) => d.items.length),
      Object.values(SIZES),
    ));

  it('makes every question of every word, with distinct choices and one right answer', () => {
    let n = 0;
    for (const item of items)
      for (const mode of cardModes(item))
        for (const seed of item.deckId === 'core_a1' ? [0, 1] : [0]) {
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
    assert.ok(n > 35000, `${n} questions`);
  });

  it('asks le/la for most nouns and a context question for every word', () => {
    const nouns = items.filter((x) => x.pos === 'n');
    const gender = nouns.filter((x) => cardModes(x).includes('GENDER'));
    assert.ok(gender.length >= nouns.length * 0.97, `${gender.length} of ${nouns.length}`);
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
