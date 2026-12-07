/** The Paris map (T15-06, docs/02 §10.12 の4): a district opens at half its words learned. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openSpots, parisDistricts, type ParisWord } from '../src/index.ts';

const words: ParisWord[] = [
  ...Array.from({ length: 10 }, (_, i) => ({ itemId: `m${i}`, district: 'museum' })),
  ...Array.from({ length: 9 }, (_, i) => ({ itemId: `c${i}`, district: 'cruise' })),
  { itemId: 'f0', district: 'cafe' },
];
const cfg = { share: 0.5, initialOpen: ['cafe'] };

describe('the Paris districts (T15-06)', () => {
  it('half the words learned open a district; the first ones are open; the words left', () => {
    const none = parisDistricts(['cafe', 'museum', 'cruise', 'gym'], words, new Set(), cfg);
    assert.deepEqual(
      none.map((d) => [d.id, d.words.length, d.need, d.open, d.left]),
      [['cafe', 1, 1, true, 0], ['museum', 10, 5, false, 5], ['cruise', 9, 5, false, 5], ['gym', 0, 0, false, 0]],
    );
    assert.equal(none[0]!.initial, true);
    const some = parisDistricts(['museum', 'cruise'], words, new Set(['m0', 'm1', 'm2', 'm3', 'm4', 'c0', 'c1', 'c2', 'c3', 'f0']), cfg);
    assert.deepEqual(some.map((d) => [d.id, d.learned, d.open, d.left]), [['museum', 5, true, 0], ['cruise', 4, false, 1]]);
    assert.deepEqual([...openSpots(some)], ['museum']);
  });
});
