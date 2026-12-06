/**
 * A main character's own ability (T7-12, ADR-011): never drawn for a generated player, never an
 * epiphany or a knack; the expansion gives it to her.
 * @see docs/04_players_abilities.md §8.19
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRng, type Position } from '@etoile/engine';
import { epiphanyCandidates, generatePlayer, takesKnack } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const sig = c.abilities.filter((a) => a.signature);

describe('signature abilities', () => {
  it('seven, one per new main character (T7-25: Spotlight), none drawn for 600 strong generated players', () => {
    assert.equal(sig.length, 7);
    const ids = new Set(sig.map((a) => a.id));
    const rng = createRng(11n, 'sig');
    for (const pos of ['S', 'WR', 'OLB', 'OT', 'DT', 'P'] as Position[])
      for (let i = 0; i < 100; i++) {
        const g = generatePlayer({ id: `${pos}${i}`, position: pos, ovr: 88, age: 27 }, c, rng);
        assert.ok(!g.player.abilities.some((a) => ids.has(a)), `${pos}${i}`);
      }
  });
  it('not an epiphany, not a knack', () => {
    for (const a of sig) assert.equal(takesKnack(a), false, a.id);
    const g = generatePlayer({ id: 'X', position: 'DT', ovr: 90, age: 26, abilities: false }, c, createRng(1n, 'x'));
    const cands = epiphanyCandidates({ ...g.player, age: 26 }, { snapShare: 1, practiced: new Set() }, c.abilities, c.abilityGrowth);
    assert.ok(cands.length > 0);
    assert.ok(!cands.some((x) => sig.some((a) => a.id === x.id)));
  });
});
