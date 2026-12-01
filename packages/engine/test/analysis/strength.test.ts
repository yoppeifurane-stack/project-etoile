/**
 * Team Strength Index (docs/05 §3) and the shifted rosters of the strength curve (T1-23).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  provisionalOvr,
  shiftedTeam,
  standardTeam,
  STRENGTH_TARGETS,
  teamStrength,
  TSI_WEIGHTS,
} from '../../src/index.ts';

const std = standardTeam('HOME');

describe('team strength index (docs/05 §3)', () => {
  it('weights add up to 1', () => {
    const sum = Object.values(TSI_WEIGHTS).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-12);
  });

  it('the standard roster (all 70, coaches 50) is 0.96 × 70 + 0.04 × 50', () => {
    assert.equal(provisionalOvr(std.players[0]!), 70);
    assert.ok(Math.abs(teamStrength(std) - (0.96 * 70 + 0.04 * 50)) < 1e-9);
  });

  it('a roster shifted by d (players and coaches) is exactly d stronger', () => {
    for (const d of [3, 6, 10, 15, -5]) {
      const t = shiftedTeam(std, d);
      assert.ok(Math.abs(teamStrength(t) - teamStrength(std) - d) < 1e-9, `d = ${d}`);
      assert.ok(t.players.every((p) => Object.values(p.attrs).every((a) => a === 70 + d)));
    }
  });

  it('a better backup does not count, a better starter does', () => {
    const better = (id: string) => ({
      ...std,
      players: std.players.map((p) =>
        p.id === id
          ? {
              ...p,
              attrs: Object.fromEntries(Object.keys(p.attrs).map((k) => [k, 90])) as typeof p.attrs,
            }
          : p,
      ),
    });
    assert.equal(teamStrength(better('HOME-QB2')), teamStrength(std));
    assert.ok(Math.abs(teamStrength(better('HOME-QB1')) - teamStrength(std) - 0.18 * 20) < 1e-9);
  });

  it('attributes stay within 1–99', () => {
    const t = shiftedTeam(std, 40);
    assert.ok(t.players.every((p) => Object.values(p.attrs).every((a) => a === 99)));
  });

  it('the win-rate targets of docs/03 §14.2', () => {
    assert.deepEqual(
      STRENGTH_TARGETS.map((t) => t.diff),
      [0, 3, 6, 10, 15],
    );
    assert.deepEqual(
      STRENGTH_TARGETS.find((t) => t.diff === 10),
      { diff: 10, min: 73, max: 78 },
    );
  });
});
