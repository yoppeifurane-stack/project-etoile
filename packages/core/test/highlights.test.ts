/** T20-02: 見どころ — a score, a turnover, a main character's big play, a rare ability, a late close down. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { MatchHighlights } from '@etoile/content';
import { highlightOf, highlightsOf, isHighlight, type HighlightPlay } from '../src/match/highlights.ts';

const h: MatchHighlights = { version: '1', description: '', bigYards: 20, abilityRarities: ['ELITE', 'LEGENDARY'], late: { period: 4, clock: 180, margin: 8, downs: [3, 4] } };
const plain: HighlightPlay = { kind: 'RUN', result: 'RUN', yards: 4, period: 2, clock: 400, down: 1, before: { home: 7, away: 3 }, abilities: [], main: false };

describe('見どころ (T20-02)', () => {
  it('an ordinary play is not one', () => {
    assert.equal(isHighlight(plain, h), false);
    assert.equal(isHighlight({ ...plain, yards: 35 }, h), false);
  });
  it('a score, but not the try after a touchdown', () => {
    assert.equal(highlightOf({ ...plain, scoreType: 'TOUCHDOWN' }, h), 'SCORE');
    assert.equal(highlightOf({ ...plain, kind: 'FIELD_GOAL', scoreType: 'FIELD_GOAL' }, h), 'SCORE');
    assert.equal(highlightOf({ ...plain, kind: 'PAT', scoreType: 'PAT' }, h), undefined);
  });
  it('a turnover, but not on downs', () => {
    assert.equal(highlightOf({ ...plain, kind: 'PASS', result: 'INTERCEPTION', turnover: 'INTERCEPTION' }, h), 'TURNOVER');
    assert.equal(highlightOf({ ...plain, turnover: 'FUMBLE' }, h), 'TURNOVER');
    assert.equal(highlightOf({ ...plain, down: 4, turnover: 'DOWNS' }, h), undefined);
  });
  it('a main character’s big play: 20 yards or more, a sack', () => {
    assert.equal(highlightOf({ ...plain, yards: 20, main: true }, h), 'MAIN');
    assert.equal(highlightOf({ ...plain, yards: 19, main: true }, h), undefined);
    assert.equal(highlightOf({ ...plain, kind: 'PASS', result: 'SACK', yards: -7, main: true }, h), 'MAIN');
    assert.equal(highlightOf({ ...plain, kind: 'PUNT', yards: 45, main: true }, h), undefined);
  });
  it('an ability of the rarities in content', () => {
    assert.equal(highlightOf({ ...plain, abilities: [{ key: 'P1:a', rarity: 'RARE' }] }, h), undefined);
    assert.equal(highlightOf({ ...plain, abilities: [{ key: 'P1:a', rarity: 'RARE' }, { key: 'P2:b', rarity: 'ELITE' }] }, h), 'ABILITY');
  });
  it('a player’s ability once a game; the game in order', () => {
    const ab = { ...plain, abilities: [{ key: 'P2:b', rarity: 'ELITE' }] };
    assert.equal(highlightOf(ab, h, new Set(['P2:b'])), undefined);
    assert.deepEqual(highlightsOf([ab, plain, ab, { ...ab, abilities: [{ key: 'P3:b', rarity: 'ELITE' }] }, { ...ab, scoreType: 'TOUCHDOWN' }], h), ['ABILITY', undefined, undefined, 'ABILITY', 'SCORE']);
  });
  it('a late, close 3rd or 4th down', () => {
    const late = { ...plain, period: 4, clock: 120, down: 3, before: { home: 17, away: 10 } };
    assert.equal(highlightOf(late, h), 'LATE');
    assert.equal(highlightOf({ ...late, period: 5 }, h), 'LATE');
    assert.equal(highlightOf({ ...late, down: 2 }, h), undefined);
    assert.equal(highlightOf({ ...late, clock: 200 }, h), undefined);
    assert.equal(highlightOf({ ...late, before: { home: 20, away: 10 } }, h), undefined);
    assert.equal(highlightOf({ ...late, period: 3 }, h), undefined);
  });
});
