import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateHistory } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const run = (seed: bigint) =>
  generateHistory({ league: c.league, firstYear: 2027, masterSeed: seed, history: c.history, generation: c.generation });

describe('generated history (T4-13, D-18)', () => {
  it('ten years of full seasons with a champion, the main awards and records; deterministic', () => {
    const h = run(7n);
    assert.deepEqual(run(7n), h);
    assert.equal(h.years.length, c.history.years);
    assert.deepEqual(h.years.map((y) => y.year), Array.from({ length: 10 }, (_, i) => 2017 + i));
    for (const y of h.years) {
      assert.equal(y.standings.length, 32);
      // 17 games each.
      for (const r of y.standings) assert.equal(r.wins + r.losses + r.ties, 17, `${y.year} ${r.team}`);
      assert.equal(y.standings.filter((r) => r.seed !== undefined).length, 14);
      assert.equal(y.standings.filter((r) => r.playoff === 'CHAMPION').length, 1);
      assert.notEqual(y.champion, y.runnerUp);
      assert.deepEqual(y.awards.map((a) => a.type).sort(), ['BOWL_MVP', 'DPOY', 'MVP', 'OPOY', 'ROY'].filter((t) => y.awards.some((a) => a.type === t)).sort());
      assert.ok(y.awards.some((a) => a.type === 'MVP'));
      assert.equal(y.awards.find((a) => a.type === 'BOWL_MVP')?.team ?? y.champion, y.champion);
    }
    // Several champions over a decade; records by scope; a few legends, at most 3 a year.
    assert.ok(new Set(h.years.map((y) => y.champion)).size >= 4);
    for (const scope of ['SEASON', 'GAME', 'CAREER'])
      assert.ok(h.records.some((r) => r.scope === scope), scope);
    const py = h.records.find((r) => r.scope === 'SEASON' && r.stat === 'pass_yds')!;
    assert.ok(py.value > 4000 && py.value < 6500, `${py.value}`);
    for (let y = 2017; y < 2027; y++) assert.ok(h.hallOfFame.filter((x) => x.inducted === y).length <= 3);
    assert.ok(h.hallOfFame.length > 0 && h.hallOfFame.length <= 30);
    assert.notDeepEqual(run(8n).years.map((y) => y.champion), h.years.map((y) => y.champion));
  });

  it('stronger clubs win more over the decade', () => {
    const h = run(11n);
    const lvl = new Map(c.league.teams.map((t) => [t.id, t.roster.level]));
    const wins = new Map<string, number>();
    for (const y of h.years) for (const r of y.standings) wins.set(r.team, (wins.get(r.team) ?? 0) + r.wins);
    const sorted = [...lvl].sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 8).reduce((s, [t]) => s + wins.get(t)!, 0) / 8;
    const bottom = sorted.slice(-8).reduce((s, [t]) => s + wins.get(t)!, 0) / 8;
    assert.ok(top > bottom + 10, `${top} vs ${bottom}`);
  });
});
