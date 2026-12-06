/** The home's team ranks (ADR-016, T12-03, docs/06 §4.0). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { standardTeam, type PlayerSnapshot } from '@etoile/engine';
import { homeTeamRatings, moraleFace } from '../../src/index.ts';

describe('homeTeamRatings (T12-03)', () => {
  const team = standardTeam('T');
  it('reads the starters by side, the kickers, the backups and the familiarity', () => {
    // OVR by role: offense 70, defense 60, kickers 80; the backups 40.
    const first = (slots: readonly string[]) => new Set(slots.map((s) => (team.depth as Record<string, readonly string[] | undefined>)[s]?.[0]));
    const starters = new Set(Object.values(team.depth).map((ids) => ids?.[0]));
    const offense = first(['QB', 'LT', 'LG', 'C', 'RG', 'RT', 'X', 'Z', 'SL', 'RB', 'Y']);
    const kickers = first(['K', 'P']);
    const ovr = (p: PlayerSnapshot) => (!starters.has(p.id) ? 40 : kickers.has(p.id) ? 80 : offense.has(p.id) ? 70 : 60);
    const r = homeTeamRatings(team, ovr, { OFF: 50, DEF: 70 });
    assert.deepEqual(r, { OFF: 70, DEF: 60, KICK: 80, DEPTH: 40, TACTICS: 60 });
  });
  it('is within 1–99', () => {
    const r = homeTeamRatings(team, () => 120, { OFF: 0, DEF: 0 });
    assert.equal(r.OFF, 99);
    assert.equal(r.TACTICS, 1);
  });
  it('the morale has five faces', () => {
    assert.deepEqual([0, 20, 40, 60, 80, 100].map(moraleFace), [1, 2, 3, 4, 5, 5]);
  });
});
