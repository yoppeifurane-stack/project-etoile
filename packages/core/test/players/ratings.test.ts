/**
 * Display stats, OVR, rank letters and ★ ranks (docs/04 §1, §3, §4; T2-01).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { POSITIONS } from '@etoile/content';
import { ATTR_CODES, flatAttrs, standardTeam, type PlayerSnapshot } from '@etoile/engine';
import { displayStats, ovr, rankOf, starsOf } from '../../src/index.ts';
import { content } from '../support/content.ts';

const { ratings } = content();
const std = standardTeam('T');
const player = (
  position: PlayerSnapshot['position'],
  over: Record<string, number> = {},
): PlayerSnapshot => ({
  ...std.players.find((p) => p.position === position)!,
  attrs: { ...flatAttrs(70), ...over },
});

describe('ratings data (docs/04 §3–4)', () => {
  it('uses only the engine attribute codes', () => {
    const codes = new Set<string>(ATTR_CODES);
    const used = [
      ...Object.values(ratings.ovrWeights).flatMap((w) => Object.keys(w)),
      ...Object.values(ratings.displayStats).flatMap((g) =>
        g.flatMap((s) => Object.keys(s.weights)),
      ),
    ];
    for (const c of used) assert.ok(codes.has(c), c);
  });

  it('six display stats per position, three for kickers and punters', () => {
    for (const p of POSITIONS) {
      const n = displayStats(player(p), ratings).length;
      assert.equal(n, p === 'K' || p === 'P' ? 3 : 6, p);
    }
  });
});

describe('OVR (docs/04 §4.1)', () => {
  it('an all-70 player is OVR 70 at every position', () => {
    for (const p of POSITIONS) assert.equal(ovr(player(p), ratings), 70, p);
  });

  it('round(Σ weight × attribute) with the position weights', () => {
    // QB: SAC weighs 0.12 → 70 + 0.12 × 29 = 73.48 → 73.
    assert.equal(ovr(player('QB', { SAC: 99 }), ratings), 73);
    // A QB's SAC does nothing for a cornerback's OVR.
    assert.equal(ovr(player('QB', { SAC: 99 }), ratings, 'CB'), 70);
  });

  it('FB uses the RB weights, OLB and ILB the LB weights', () => {
    const fast = { SPD: 99, BCV: 99, TAK: 99 };
    assert.equal(ovr(player('FB', fast), ratings), ovr(player('RB', fast), ratings));
    assert.equal(ovr(player('OLB', fast), ratings), ovr(player('ILB', fast), ratings));
  });

  it('stays within 1–99', () => {
    const all = (v: number) => Object.fromEntries(ATTR_CODES.map((c) => [c, v]));
    assert.equal(ovr(player('QB', all(1)), ratings), 1);
    assert.equal(ovr(player('QB', all(99)), ratings), 99);
  });
});

describe('display stats (docs/04 §3)', () => {
  it('weighted averages, rounded, with their rank letter', () => {
    const qb = displayStats(player('QB', { SAC: 90, MAC: 80, DAC: 60 }), ratings);
    const acc = qb.find((s) => s.key === 'ACCURACY')!;
    assert.equal(acc.value, Math.round(0.4 * 90 + 0.35 * 80 + 0.25 * 60));
    assert.equal(acc.rank, 'B');
    assert.equal(acc.ja, '精度');
    assert.equal(qb.find((s) => s.key === 'ARM')!.value, 70);
  });

  it('OT, OG and C share the OL stats; DE and DT the DL stats', () => {
    const keys = (p: PlayerSnapshot['position']) =>
      displayStats(player(p), ratings).map((s) => s.key);
    assert.deepEqual(keys('OT'), keys('C'));
    assert.deepEqual(keys('DE'), keys('DT'));
  });
});

describe('ranks and ★ (docs/04 §1, §4.3)', () => {
  it('S 90–99, A 80–89 … G 1–29', () => {
    const cases: [number, string][] = [
      [99, 'S'],
      [90, 'S'],
      [89, 'A'],
      [70, 'B'],
      [69, 'C'],
      [50, 'D'],
      [40, 'E'],
      [39, 'F'],
      [30, 'F'],
      [29, 'G'],
      [1, 'G'],
    ];
    for (const [v, r] of cases) assert.equal(rankOf(v, ratings), r, `${v}`);
  });

  it('★1 up to 54, ★2 55–64, ★3 65–74, ★4 75–84, ★5 85+', () => {
    const cases: [number, number][] = [
      [54, 1],
      [55, 2],
      [64, 2],
      [65, 3],
      [74, 3],
      [75, 4],
      [84, 4],
      [85, 5],
      [99, 5],
    ];
    for (const [v, s] of cases) assert.equal(starsOf(v, ratings), s, `${v}`);
  });
});
