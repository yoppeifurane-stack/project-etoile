import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { answersToGo, topicCredit, topicGenre, topicWords } from '../src/index.ts';

const cfg = { perTopic: 10, cap: 6, words: 3 };

describe('topics (T15-01, docs/02 §10.12)', () => {
  it('a topic for every ten graded right answers', () => {
    let s = { progress: 0, held: 0 };
    let earned = 0;
    for (let i = 0; i < 25; i++) {
      const r = topicCredit(s, true, cfg);
      if (r.earned) earned++;
      s = { progress: r.progress, held: s.held + (r.earned ? 1 : 0) };
    }
    assert.equal(earned, 2);
    assert.equal(s.progress, 5);
  });
  it('a wrong or early answer does not count; at the cap the count stops', () => {
    assert.deepEqual(topicCredit({ progress: 4, held: 0 }, false, cfg), { progress: 4, earned: false });
    assert.deepEqual(topicCredit({ progress: 4, held: 6 }, true, cfg), { progress: 4, earned: false });
    assert.deepEqual(topicCredit({ progress: 9, held: 5 }, true, cfg), { progress: 0, earned: true });
  });
  it('keeps the latest distinct words, at most three', () => {
    assert.deepEqual(topicWords(['chat', 'chien', 'chat', 'pain', 'eau'], 3), ['chat', 'chien', 'pain']);
    assert.deepEqual(topicWords(['chat'], 3), ['chat']);
  });
  it('answers to go for a number of topics', () => {
    assert.equal(answersToGo({ progress: 3, held: 1 }, 2, cfg), 7);
    assert.equal(answersToGo({ progress: 3, held: 0 }, 2, cfg), 17);
    assert.equal(answersToGo({ progress: 3, held: 2 }, 2, cfg), 0);
  });
});

describe("a topic's genre (T15-08, docs/02 §10.12 の6)", () => {
  it('the genre most of its words have; a tie to the latest among the tied; none counts nothing', () => {
    assert.equal(topicGenre(['food', 'art', 'art', 'food', 'art']), 'art');
    assert.equal(topicGenre(['food', 'art', 'art', 'food']), 'food', 'a tie: the latest word (first) wins');
    assert.equal(topicGenre(['life', 'art', 'art', 'life', null, null, null]), 'life');
    assert.equal(topicGenre([null, 'nature']), 'nature');
    assert.equal(topicGenre([null, undefined]), null);
    assert.equal(topicGenre([]), null);
  });
});
