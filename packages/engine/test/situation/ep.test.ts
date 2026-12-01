/**
 * Simplified expected points and the worth of a state (docs/03 §11.6, §9.3; T1-15).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { expectedPoints, initialState, stateValue, type GameState } from '../../src/index.ts';
import { content } from '../support/content.ts';

const { balance, rules } = content();
const E = balance.ep;

describe('expected points (docs/03 §11.6)', () => {
  it('−1.5 + 0.075 × ball on − 0.35 × (down − 1) − 0.04 × (distance − 10)', () => {
    assert.ok(Math.abs(expectedPoints(25, 1, 10, balance) - (E.base + E.ballOnK * 25)) < 1e-12);
    assert.ok(expectedPoints(80, 1, 10, balance) > expectedPoints(20, 1, 10, balance));
    assert.ok(expectedPoints(50, 3, 10, balance) < expectedPoints(50, 1, 10, balance));
    assert.ok(expectedPoints(50, 1, 20, balance) < expectedPoints(50, 1, 10, balance));
  });

  it('a state is worth the margin plus EP for the team with the ball, minus it for the other', () => {
    const gs: GameState = {
      ...initialState(rules, 'AWAY'),
      phase: 'SCRIMMAGE',
      possession: 'HOME',
      ballOn10: 600,
      down: 1,
      distance10: 100,
      score: { HOME: 7, AWAY: 3 },
    };
    const ep = expectedPoints(60, 1, 10, balance);
    assert.ok(Math.abs(stateValue(gs, 'HOME', balance) - (4 + ep)) < 1e-12);
    assert.ok(Math.abs(stateValue(gs, 'AWAY', balance) - (-4 - ep)) < 1e-12);
    const pat = { ...gs, phase: 'PAT' as const };
    assert.ok(Math.abs(stateValue(pat, 'HOME', balance) - (4 + E.patValue)) < 1e-12);
    const ko = { ...gs, phase: 'KICKOFF' as const };
    const recv = expectedPoints(E.kickoffStart, 1, 10, balance);
    assert.ok(Math.abs(stateValue(ko, 'HOME', balance) - (4 - recv)) < 1e-12);
  });
});
