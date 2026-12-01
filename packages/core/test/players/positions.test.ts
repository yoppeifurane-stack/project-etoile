/**
 * Position proficiency and conversion (docs/04 §5, T2-03).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { POSITIONS } from '@etoile/content';
import { createRng, positionFitPenalty } from '@etoile/engine';
import { convertStep, initialProficiency, leagueRoster } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const P = c.positions;
const rng = () => createRng(1n, 'prof');

describe('starting proficiency (docs/04 §5.2)', () => {
  it('the table: natural 100, OT → OG 80, OG → C 70, OLB ↔ ILB 90, RB → FB 70', () => {
    const ot = initialProficiency('OT', P, rng());
    assert.equal(ot.OT, 100);
    assert.equal(ot.OG, 80);
    assert.equal(initialProficiency('OG', P, rng()).C, 70);
    assert.equal(initialProficiency('OLB', P, rng()).ILB, 90);
    assert.equal(initialProficiency('ILB', P, rng()).OLB, 90);
    assert.equal(initialProficiency('RB', P, rng()).FB, 70);
  });

  it('every position gets a value; blanks are 0–15; QB elsewhere 10, others at QB 0', () => {
    for (const pos of POSITIONS) {
      const f = initialProficiency(pos, P, rng());
      assert.deepEqual(Object.keys(f).sort(), [...POSITIONS].sort());
      for (const other of POSITIONS) {
        if (other === pos) continue;
        if (pos === 'QB') assert.equal(f[other], 10);
        else if (other === 'QB') assert.equal(f[other], 0);
        else if (P.proficiency[pos]![other] === undefined)
          assert.ok(f[other] >= 0 && f[other] <= 15, `${pos}→${other}`);
      }
    }
  });

  it('the same draws give the same blanks; without a generator, the middle of the range', () => {
    assert.deepEqual(initialProficiency('CB', P, rng()), initialProficiency('CB', P, rng()));
    assert.equal(initialProficiency('CB', P).DT, Math.floor((P.blank.min + P.blank.max) / 2));
  });
});

describe('conversion drill (docs/04 §5.3)', () => {
  it('+5 a week (± the bonus), up to the starting value + 50, never above 100', () => {
    assert.equal(convertStep(30, 30, P), 35);
    assert.equal(convertStep(30, 30, P, 2), 37);
    assert.equal(convertStep(30, 30, P, 5), 37, 'the bonus is capped at bonusMax');
    assert.equal(convertStep(78, 30, P), 80, 'stops at the starting value + 50');
    assert.equal(convertStep(80, 30, P), 80);
    assert.equal(convertStep(98, 80, P), 100);
  });
});

describe('the penalty (docs/04 §5.1)', () => {
  it('−0.12 × (100 − proficiency): 50 → −6, 0 → −12, natural 0', () => {
    assert.equal(positionFitPenalty(100, c.balance), 0);
    assert.ok(Math.abs(positionFitPenalty(50, c.balance) + 6) < 1e-9);
    assert.ok(Math.abs(positionFitPenalty(0, c.balance) + 12) < 1e-9);
  });
});

describe('league rosters', () => {
  it('players carry a proficiency for every position', () => {
    const t = leagueRoster(c.league.teams[0]!, 4n, P);
    for (const p of t.players) {
      assert.equal(Object.keys(p.fit).length, POSITIONS.length);
      assert.equal(p.fit[p.position], 100);
    }
    const og = t.players.find((p) => p.position === 'OG')!;
    assert.equal(og.fit.C, 70);
  });
});
