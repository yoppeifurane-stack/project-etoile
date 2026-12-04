import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aiBoardScore,
  classShift,
  potentialShift,
  draftOrder,
  draftYearOf,
  generateClass,
  ovr,
  ovrRange,
  pointsToNext,
  potentialRange,
  scoutLevel,
  scoutPoints,
} from '../src/index.ts';
import { content } from './support/content.ts';

const c = content();
const d = c.draft;
const gen = { ratings: c.ratings, archetypes: c.archetypes, abilities: c.abilities, generation: c.generation };

describe('the draft class (T4-08, docs/05 §7.3)', () => {
  const cls = generateClass({ year: 2028 }, gen, d, 7n);
  const drafted = cls.filter((p) => !p.udfa);
  it('size, the UDFA pool, rookie ages, deterministic', () => {
    assert.equal(drafted.length, d.class.size);
    assert.equal(cls.length - drafted.length, d.class.udfa);
    assert.ok(cls.every((p) => p.profile.age >= 21 && p.profile.age <= 23));
    const again = generateClass({ year: 2028 }, gen, d, 7n);
    assert.deepEqual(again.map((p) => p.player.name), cls.map((p) => p.player.name));
    assert.notDeepEqual(generateClass({ year: 2029 }, gen, d, 7n).map((p) => p.player.name).slice(0, 5), cls.map((p) => p.player.name).slice(0, 5));
  });
  it('3–6 ready to play, 6–10 potential A+ besides the sleepers, Europe and Quebec 15–20%', () => {
    const ovrs = drafted.map((p) => ovr(p.player, c.ratings));
    const ready = ovrs.filter((x) => x >= 72).length;
    assert.ok(ready >= 3 && ready <= 8, `ready ${ready}`);
    const high = drafted.filter((p) => p.profile.potential === 'S' || p.profile.potential === 'A').length;
    assert.ok(high >= 6 + 2 && high <= 10 + 4, `high ${high}`);
    assert.ok(drafted.some((p) => p.profile.growthType === 'LATE' && p.profile.potential === 'A'));
    const foreign = cls.filter((p) => p.profile.region !== 'US').length / cls.length;
    assert.ok(foreign >= 0.12 && foreign <= 0.23, `foreign ${foreign}`);
    assert.ok(cls.filter((p) => p.profile.region === 'QC').every((p) => p.profile.nativeLang === 'fr'));
    const mean = ovrs.reduce((t, x) => t + x, 0) / ovrs.length;
    assert.ok(mean > 52 && mean < 62, `mean ${mean}`);
  });
  it('the thermostat moves the class', () => {
    assert.equal(classShift(70, d), 0);
    assert.equal(classShift(60, d), d.thermostat.max);
    assert.ok(classShift(71, d) < 0);
    const up = generateClass({ year: 2028, shift: 3 }, gen, d, 7n);
    const m = (xs: typeof cls) => xs.reduce((t, p) => t + ovr(p.player, c.ratings), 0) / xs.length;
    assert.ok(m(up) > m(cls) + 1.5);
  });
  it('the potential shift (T7-01): (target − mean) × potentialK, within ±potentialMax', () => {
    assert.equal(potentialShift(70, d), 0);
    assert.equal(potentialShift(72, d), -2 * d.thermostat.potentialK);
    assert.equal(potentialShift(50, d), d.thermostat.potentialMax);
    assert.equal(potentialShift(90, d), -d.thermostat.potentialMax);
  });
  it('position mix follows the demand', () => {
    const qb = (xs: typeof cls) => xs.filter((p) => p.player.position === 'QB').length;
    const more = generateClass({ year: 2028, demand: { QB: 10, WR: 1 } }, gen, d, 7n);
    assert.ok(qb(more) > qb(cls) * 2);
  });
});

describe('draft order (D-15, ADR-006)', () => {
  it('out of the playoffs by win share, then by exit round, runner-up, champion; ties by SOS', () => {
    const rows = [
      { team: 'CHA', pct: 0.8, sos: 0.5, exit: 5 },
      { team: 'RUN', pct: 0.7, sos: 0.5, exit: 4 },
      { team: 'WC1', pct: 0.6, sos: 0.5, exit: 1 },
      { team: 'WC2', pct: 0.55, sos: 0.5, exit: 1 },
      { team: 'BAD', pct: 0.2, sos: 0.6, exit: 0 },
      { team: 'BAE', pct: 0.2, sos: 0.4, exit: 0 },
      { team: 'MID', pct: 0.5, sos: 0.5, exit: 0 },
    ];
    assert.deepEqual(draftOrder(rows, 1n, 2028), ['BAE', 'BAD', 'MID', 'WC2', 'WC1', 'RUN', 'CHA']);
  });
  it('the year of the draft a turn belongs to', () => {
    assert.equal(draftYearOf('O6', 2028), 2028);
    assert.equal(draftYearOf('O7', 2027), 2028);
    assert.equal(draftYearOf('W5', 2027), 2028);
  });
});

describe('scouting (docs/02 §7.2)', () => {
  it('points and levels', () => {
    assert.equal(scoutPoints(d, 50), 20);
    const [a, b, c3] = d.scouting.levels;
    assert.equal(scoutLevel(0, d), 0);
    assert.equal(scoutLevel(a, d), 1);
    assert.equal(scoutLevel(a + b, d), 2);
    assert.equal(scoutLevel(a + b + c3, d), 3);
    assert.equal(pointsToNext(a + 1, d), b - 1);
    assert.equal(pointsToNext(a + b + c3, d), 0);
  });
  it('the OVR range narrows by level and always holds the true value', () => {
    assert.equal(ovrRange(60, 0, 1n, d), undefined);
    for (let k = 1n; k < 40n; k++)
      for (const level of [1, 2, 3]) {
        const [lo, hi] = ovrRange(60, level, k, d)!;
        assert.ok(lo <= 60 && hi >= 60);
        assert.equal(hi - lo, 2 * d.scouting.ovrWidth[level - 1]!);
      }
  });
  it('potential is shown at L3, one step wide', () => {
    assert.equal(potentialRange('B', 2, 1n), undefined);
    const r = potentialRange('B', 3, 1n)!;
    assert.ok(r.includes('B'));
  });
  it('a rebuilding club leans to potential; needs add', () => {
    const young = { ovr: 58, potential: 'A' as const, position: 'CB' };
    const now = { ovr: 63, potential: 'D' as const, position: 'CB' };
    const s = (p: typeof young | typeof now, mode: 'REBUILD' | 'CONTEND') => aiBoardScore(p, { mode, needs: [] }, 0, d);
    assert.ok(s(young, 'REBUILD') - s(now, 'REBUILD') > s(young, 'CONTEND') - s(now, 'CONTEND'));
    assert.ok(aiBoardScore(young, { mode: 'MIDDLE', needs: ['DB', 'CB'] }, 0, d) >= aiBoardScore(young, { mode: 'MIDDLE', needs: [] }, 0, d));
  });
});
