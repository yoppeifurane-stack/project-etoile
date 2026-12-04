import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isMainVariant, matchArtFiles, stageDress, stageVariant, variantAllowed, variantOutfit } from '../../src/index.ts';

describe('the stage picture (T6-07, docs/11 §3.2)', () => {
  it('MAIN takes outfits, expressions and their pairs', () => {
    for (const v of ['CASUAL', 'PRACTICE', 'UNIFORM_AWAY', 'FREE_2', 'SEASON_XMAS', 'EVENT_1', 'SMILE', 'CASUAL.SMILE', 'FREE_1.SHY'])
      assert.equal(isMainVariant(v), true, v);
    for (const v of ['NORMAL', 'CASUAL.NORMAL', 'SMILE.CASUAL', 'FREE_0', 'CASUAL.SMILE.SHY', 'HAT'])
      assert.equal(isMainVariant(v), false, v);
    assert.equal(variantAllowed('MAIN', 'CASUAL.SMILE'), true);
    assert.equal(variantAllowed('CARD', 'CASUAL.SMILE'), false);
    const rows = matchArtFiles(['12_main_casual_smile.png', '12_main_free_3.png', '12_main_uniform_home.png', '12_main_hat.png'], [{ id: 'P1', name: 'Sophie Martin', jersey: 12 }]);
    assert.deepEqual(
      rows.map((r) => [r.variant, r.status]),
      [
        ['CASUAL.SMILE', 'OK'],
        ['FREE_3', 'OK'],
        ['UNIFORM_HOME', 'OK'],
        ['HAT', 'BAD_VARIANT'],
      ],
    );
  });
  it('the dress of the day and the variant shown, falling back to the base picture', () => {
    assert.equal(stageDress('PRACTICE', 'DAY', true), 'PRACTICE');
    assert.equal(stageDress('PRACTICE', 'NIGHT', true), 'CASUAL');
    assert.equal(stageDress('GAME', 'DAY', false), 'GAME_AWAY');
    assert.equal(stageDress('OFF', 'DAY', true), 'CASUAL');
    const all = new Set(['PRACTICE', 'UNIFORM_HOME', 'FREE_3', 'FREE_1', 'SMILE', 'FREE_1.SHY', 'SEASON_XMAS']);
    assert.equal(stageVariant(all, 'PRACTICE'), 'PRACTICE');
    assert.equal(stageVariant(all, 'GAME_HOME'), 'UNIFORM_HOME');
    assert.equal(stageVariant(all, 'GAME_AWAY'), '');
    assert.equal(stageVariant(all, 'CASUAL'), 'FREE_1');
    assert.equal(stageVariant(new Set([...all, 'CASUAL']), 'CASUAL'), 'CASUAL');
    assert.equal(stageVariant(all, { season: 'XMAS' }), 'SEASON_XMAS');
    assert.equal(stageVariant(new Set(['CASUAL']), { season: 'XMAS' }), 'CASUAL');
    // The expression: the outfit's, then the base picture's, else the outfit as it is.
    assert.equal(stageVariant(all, 'CASUAL', 'SHY'), 'FREE_1.SHY');
    assert.equal(stageVariant(all, 'CASUAL', 'SMILE'), 'SMILE');
    assert.equal(stageVariant(all, 'PRACTICE', 'SURPRISED'), 'PRACTICE');
    assert.equal(stageVariant(new Set(), 'CASUAL', 'SMILE'), '');
  });
  it('the outfit the GM chose comes first off duty, never over a uniform (T6-15)', () => {
    const all = new Set(['PRACTICE', 'CASUAL', 'FREE_2', 'FREE_2.SHY', 'SEASON_SUMMER']);
    assert.equal(stageVariant(all, 'CASUAL', undefined, 'FREE_2'), 'FREE_2');
    assert.equal(stageVariant(all, 'CASUAL', 'SHY', 'FREE_2'), 'FREE_2.SHY');
    assert.equal(stageVariant(all, { season: 'SUMMER' }, undefined, 'FREE_2'), 'FREE_2');
    assert.equal(stageVariant(all, 'PRACTICE', undefined, 'FREE_2'), 'PRACTICE');
    assert.equal(stageVariant(all, 'CASUAL', undefined, 'FREE_9'), 'CASUAL');
    assert.equal(variantOutfit('FREE_2.SHY'), 'FREE_2');
    assert.equal(variantOutfit('SMILE'), '');
  });
});
