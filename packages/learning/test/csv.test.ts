/** T5-07: a user's CSV into words (docs/02 §10.1). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cardModes, parseCsvRows, vocabFromCsv } from '../src/index.ts';

describe('CSV import', () => {
  it('reads quotes, commas inside quotes, CRLF and a BOM', () => {
    assert.deepEqual(parseCsvRows('﻿a,"b, c","d ""e"""\r\nx,y\n'), [['a', 'b, c', 'd "e"'], ['x', 'y']]);
  });

  it('skips the header; articles give nouns and gender; other words are expressions', () => {
    const csv = 'fr,ja,example,example_ja,tags\nla défense,守備、防御,Notre défense est forte.,私たちの守備は強い。,football;sport\nun blitz,ブリッツ\nfaire une passe,パスをする\n';
    const { items, issues } = vocabFromCsv(csv, 'user_1');
    assert.deepEqual(issues, []);
    assert.equal(items.length, 3);
    assert.deepEqual(
      items.map((x) => [x.id, x.lemma, x.pos, x.gender]),
      [
        ['user_1-0001', 'défense', 'n', 'f'],
        ['user_1-0002', 'blitz', 'n', 'm'],
        ['user_1-0003', 'faire une passe', 'expr', null],
      ],
    );
    assert.deepEqual(items[0]!.meanings, ['守備', '防御']);
    assert.deepEqual(items[0]!.tags, ['football', 'sport']);
    assert.equal(items[0]!.exampleForm, 'défense');
    assert.ok(cardModes({ ...items[0]!, deckId: 'user_1' }).includes('GENDER'));
    assert.ok(cardModes({ ...items[0]!, deckId: 'user_1' }).includes('CONTEXT'));
    assert.ok(!cardModes({ ...items[1]!, deckId: 'user_1' }).includes('CONTEXT'));
  });

  it('reports rows without French or Japanese, and repeats', () => {
    const { items, issues } = vocabFromCsv('chat,猫\n,犬\nchien,\nchat,猫\n', 'user_2');
    assert.equal(items.length, 1);
    assert.deepEqual(issues, [
      { line: 2, problem: 'NO_FRENCH' },
      { line: 3, problem: 'NO_JAPANESE' },
      { line: 4, problem: 'DUPLICATE' },
    ]);
  });
});
