/**
 * Chemistry over a season (docs/04 §11.2, T2-09).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pairKey, standardTeam } from '@etoile/engine';
import { chemistryDecay, chemistryPairs, runSeason, startingChemistry } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const K = c.balance.chemistry;
const team = standardTeam('T');

describe('pairs and growth (docs/04 §11)', () => {
  it('quarterback–receivers, linemen, linebackers, corners–safeties; all start at initial', () => {
    const keys = chemistryPairs(team);
    assert.ok(keys.includes(pairKey('T-QB1', 'T-WR1')));
    assert.ok(keys.includes(pairKey('T-OT1', 'T-OG1')));
    assert.ok(keys.includes(pairKey('T-ILB1', 'T-OLB1')));
    assert.ok(keys.includes(pairKey('T-CB1', 'T-S1')));
    assert.ok(!keys.includes(pairKey('T-QB1', 'T-CB1')));
    assert.ok(Object.values(startingChemistry(team, c.balance)).every((v) => v === K.initial));
  });

  it('pairs apart lose decay a week, not below 0', () => {
    const v = { a: 10, b: 1, c: 30 };
    assert.deepEqual(chemistryDecay(v, new Set(['c']), c.balance), {
      a: 10 - K.decay,
      b: 0,
      c: 30,
    });
  });

  it('over a season the starters grow together; the bench drifts down', () => {
    const s = runSeason({ content: c, seed: 11n });
    const nyv = s.chemistry.get('NYR')!;
    // The best QB–receiver pair (who starts and who gets hurt depends on the roster).
    const qbWr = Math.max(
      ...['QB1', 'QB2'].flatMap((q) =>
        ['WR1', 'WR2', 'WR3', 'TE1'].map((r) => nyv[pairKey(`NYR-${q}`, `NYR-${r}`)] ?? 0),
      ),
    );
    const benchPair = nyv[pairKey('NYR-QB2', 'NYR-WR5')]!;
    assert.ok(qbWr > 50, `best QB–receiver pair ${qbWr}`); // from 20 at the start
    assert.ok(benchPair < K.initial, `QB2–WR5 ${benchPair}`);
    assert.ok(Object.values(nyv).every((x) => x >= 0 && x <= K.gainCap));
  });
});
