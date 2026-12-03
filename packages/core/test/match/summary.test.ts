/** The match result's analysis: EPA, drives, reasons (docs/06 §4.9; T3-10). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { simulateMatch, standardTeam } from '@etoile/engine';
import { MAX_REASONS, driveChart, playEpa, reasons, successful } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const r = simulateMatch({
  seed: 21n,
  rules: c.rules,
  balance: c.balance,
  commentary: c.commentary,
  content: c.pack,
  epTable: c.epTable,
  abilityDefs: c.abilities,
  home: standardTeam('HOME'),
  away: standardTeam('AWAY'),
  options: { playoff: false },
});
const epa = playEpa(r.plays, { balance: c.balance, epTable: c.epTable });
const SNAPS = new Set(['RUN', 'PASS', 'PUNT', 'FIELD_GOAL', 'KNEEL', 'SPIKE']);
const familyOf = new Map(c.pack.offPlays.map((p) => [p.id, p.family]));

describe('match result analysis (T3-10)', () => {
  it('EPA: touchdowns are good, interceptions bad, kicks zero', () => {
    assert.equal(epa.length, r.plays.length);
    r.plays.forEach((p, i) => {
      if (!SNAPS.has(p.kind)) assert.equal(epa[i], 0);
      if (p.result.score === 'TOUCHDOWN' && p.result.scoringTeam === p.offense)
        assert.ok(epa[i]! > 0, `TD play ${p.no}: ${epa[i]}`);
      if (p.result.turnover === 'INTERCEPTION') assert.ok(epa[i]! < 0, `INT ${p.no}`);
    });
  });

  it('drives: every snap in one drive, results match the scoring', () => {
    const d = driveChart(r.plays, c.rules);
    const snaps = r.plays.filter((p) => SNAPS.has(p.kind)).length;
    assert.equal(
      d.reduce((a, x) => a + x.plays, 0),
      snaps,
    );
    const tds = r.plays.filter(
      (p) =>
        SNAPS.has(p.kind) && p.result.score === 'TOUCHDOWN' && p.result.scoringTeam === p.offense,
    ).length;
    assert.equal(d.filter((x) => x.result === 'TD').length, tds);
    const fgs = r.plays.filter((p) => p.result.type === 'FG_GOOD').length;
    assert.equal(d.filter((x) => x.result === 'FG').length, fgs);
    assert.ok(d.every((x) => x.timeSec >= 0 && x.plays > 0));
    assert.deepEqual(
      d.map((x) => x.no),
      d.map((_, i) => i + 1),
    );
  });

  it('reasons: at most 3, biggest EPA first, from the side asked', () => {
    const home = reasons(r.plays, epa, 'HOME', (id) => familyOf.get(id), successful);
    const away = reasons(r.plays, epa, 'AWAY', (id) => familyOf.get(id), successful);
    assert.ok(home.length > 0 && home.length <= MAX_REASONS);
    for (let i = 1; i < home.length; i++)
      assert.ok(Math.abs(home[i - 1]!.epa) >= Math.abs(home[i]!.epa));
    assert.ok(home.every((x) => x.kind === 'TURNOVERS' || x.plays >= 2));
    // The same groups seen from the other side change sign.
    const first = home[0]!;
    const mirror = away.find(
      (x) =>
        x.kind === first.kind &&
        x.offense === first.offense &&
        x.family === first.family &&
        x.coverage === first.coverage,
    );
    if (mirror) assert.equal(mirror.epa, -first.epa);
  });
});
