/** The halftime report (docs/06 §5.5; T3-09c). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, standardTeam, type PlayRecord } from '@etoile/engine';
import {
  familySuccess,
  halftimeReport,
  observedDefense,
  observedOffense,
  successful,
  tiredPlayers,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const sim = createMatch({
  seed: 11n,
  rules: c.rules,
  balance: c.balance,
  commentary: c.commentary,
  content: c.pack,
  epTable: c.epTable,
  abilityDefs: c.abilities,
  home,
  away,
  options: { playoff: false },
});
const half = sim.playFirstHalf();
const sum = (xs: readonly { pct: number }[]) => xs.reduce((a, x) => a + x.pct, 0);
/** A play with just what `successful` reads. */
const play = (over: {
  down?: number;
  distance?: number;
  offense?: 'HOME' | 'AWAY';
  result: {
    yards: number;
    firstDown?: boolean;
    score?: 'TOUCHDOWN';
    scoringTeam?: 'HOME';
    turnover?: 'FUMBLE';
  };
}) =>
  ({
    down: 1,
    distance: 10,
    ...over,
    result: { firstDown: false, ...over.result },
  }) as unknown as PlayRecord;

describe('halftime report (T3-09c)', () => {
  it('success: 40% on 1st, 60% on 2nd, a first down on 3rd; a TD always, a turnover never', () => {
    assert.equal(successful(play({ result: { yards: 4 } })), true);
    assert.equal(successful(play({ result: { yards: 3 } })), false);
    assert.equal(successful(play({ down: 2, distance: 5, result: { yards: 3 } })), true);
    assert.equal(successful(play({ down: 3, distance: 2, result: { yards: 1 } })), false);
    assert.equal(
      successful(
        play({
          down: 3,
          offense: 'HOME',
          result: { yards: 2, score: 'TOUCHDOWN', scoringTeam: 'HOME' },
        }),
      ),
      true,
    );
    assert.equal(successful(play({ result: { yards: 12, turnover: 'FUMBLE' } })), false);
  });

  it('the opponent tendencies come from the first half only, and add up', () => {
    const o = observedOffense(half, 'AWAY', c.pack);
    const ran = half.filter(
      (p) => p.offense === 'AWAY' && (p.kind === 'RUN' || p.kind === 'PASS') && p.offCall,
    );
    assert.ok(ran.length > 10);
    const runs = ran.filter((p) => p.kind === 'RUN').length;
    assert.equal(o.runPct, Math.round((1000 * runs) / ran.length) / 10);
    assert.ok(Math.abs(sum(o.families) - 100) < 0.5);
    const d = observedDefense(half, 'AWAY');
    assert.ok(Math.abs(sum(d.coverages) - 100) < 0.5);
    assert.ok(half.every((p) => p.period <= 2));
  });

  it('our families: enough plays each, least successful first', () => {
    const f = familySuccess(half, 'HOME', c.pack);
    assert.ok(f.length > 0);
    assert.ok(f.every((x) => x.plays >= 3));
    for (let i = 1; i < f.length; i++) assert.ok(f[i - 1]!.successPct <= f[i]!.successPct);
  });

  it('tired players: under the fatigue line, most tired first, at most 5', () => {
    const [a, b, d] = home.players;
    const t = tiredPlayers(home, { [a!.id]: 50, [b!.id]: 69.6, [d!.id]: 40 }, c.balance);
    assert.deepEqual(t, [
      { id: d!.id, energy: 40 },
      { id: a!.id, energy: 50 },
    ]);
  });

  it('the whole report runs on a real first half', () => {
    const r = halftimeReport({
      plays: half,
      side: 'HOME',
      own: home,
      opponent: away,
      energy: sim.result().endEnergy,
      pack: c.pack,
      balance: c.balance,
      ovr: () => 70,
    });
    assert.ok(r.oppOffense.families.length > 0);
    assert.ok(r.oppDefense.coverages.length > 0);
    assert.ok(Array.isArray(r.advice));
  });
});
