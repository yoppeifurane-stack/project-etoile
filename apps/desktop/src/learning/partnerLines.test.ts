/** The learning partner's lines (T6-14). */
import { describe, expect, it } from 'vitest';
import type { VocabItem } from '@etoile/learning';
import { partnerLine, pickBy } from './partnerLines.ts';

const word = { id: 'w1', deckId: 'd', lemma: 'ballon', pos: 'noun', meanings: ['ボール'], exampleFr: 'Le ballon est rond.', exampleJa: 'ボールは丸い。' } as unknown as VocabItem;

describe('partner lines (T6-14)', () => {
  it('fills a word and its example; a line that needs what is missing is skipped', () => {
    expect(partnerLine('『{word}』は「{meaning}」', word)).toBe('『ballon』は「ボール」');
    expect(partnerLine('「{example}」——{exampleJa}', word)).toBe('「Le ballon est rond.」——ボールは丸い。');
    expect(partnerLine('「{example}」', { ...word, exampleFr: null } as VocabItem)).toBeUndefined();
    expect(partnerLine('『{word}』')).toBeUndefined();
    expect(partnerLine('がんばろう')).toBe('がんばろう');
  });
  it('picks the same item for the same key', () => {
    expect(pickBy(['a', 'b', 'c'], 'k1')).toBe(pickBy(['a', 'b', 'c'], 'k1'));
    expect(pickBy([], 'k')).toBeUndefined();
  });
});
