/**
 * In-game energy, substitutions and injuries (docs/03 §11.8, §12; T1-20).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommentarySchema } from '@etoile/content';
import {
  availableTeam,
  createRng,
  fatigueGroup,
  injuryChance,
  injuryWeeks,
  playCost,
  recoveryPerPlay,
  simulateMatch,
  standardTeam,
  type PlayerSnapshot,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { pack, balance, rules } = content();
const F = balance.fatigue;
const I = balance.injury;
const home = standardTeam('HOME');
const p = (id: string) => home.players.find((x) => x.id === id)!;
const withAttr = (pl: PlayerSnapshot, a: Record<string, number>): PlayerSnapshot => ({
  ...pl,
  attrs: { ...pl.attrs, ...a },
});

describe('energy (docs/03 §12.1)', () => {
  it('groups by position; kickers and returners have none', () => {
    assert.equal(fatigueGroup(p('HOME-DE1')), 'DL');
    assert.equal(fatigueGroup(p('HOME-ILB1')), 'LB');
    assert.equal(fatigueGroup(p('HOME-FB1')), 'RB');
    assert.equal(fatigueGroup(p('HOME-OG1')), 'OL');
    assert.equal(fatigueGroup(p('HOME-K1')), null);
  });

  it('cost = BASE_COST (or the heavy case) × (costBase − STA / costStaDiv)', () => {
    const de = p('HOME-DE1');
    const k = F.costBase - 70 / F.costStaDiv;
    assert.ok(Math.abs(playCost(de, null, balance) - F.baseCost.DL * k) < 1e-12);
    assert.ok(Math.abs(playCost(de, 'passRush', balance) - F.special.passRush * k) < 1e-12);
    const fit = withAttr(de, { STA: 99 });
    assert.ok(playCost(fit, null, balance) < playCost(de, null, balance));
  });

  it('recovery on the sideline = sidelineRecovery × (recoveryBase + STA / recoveryStaDiv)', () => {
    const de = p('HOME-DE1');
    assert.ok(
      Math.abs(
        recoveryPerPlay(de, balance) -
          F.sidelineRecovery * (F.recoveryBase + 70 / F.recoveryStaDiv),
      ) < 1e-12,
    );
  });
});

describe('substitutions (docs/03 §11.8)', () => {
  it('a starter under the threshold goes behind a fresh backup; he returns at threshold + returnMargin', () => {
    const energy = new Map([['HOME-DE1', F.subThreshold.DL - 1]]);
    const resting = new Set<string>();
    const t = availableTeam(home, { energy, injured: new Set(), resting, balance });
    assert.notEqual(t.depth.DE_L![0], 'HOME-DE1');
    assert.ok(resting.has('HOME-DE1'));
    energy.set('HOME-DE1', F.subThreshold.DL + 1);
    const still = availableTeam(home, { energy, injured: new Set(), resting, balance });
    assert.notEqual(still.depth.DE_L![0], 'HOME-DE1', 'not yet back');
    energy.set('HOME-DE1', F.subThreshold.DL + F.returnMargin);
    const back = availableTeam(home, { energy, injured: new Set(), resting, balance });
    assert.equal(back.depth.DE_L![0], 'HOME-DE1');
  });

  it('OL and QB rarely come out (threshold 40); the rotation policy shifts the thresholds', () => {
    const energy = new Map([['HOME-QB1', 50]]);
    assert.equal(
      availableTeam(home, { energy, injured: new Set(), resting: new Set(), balance }).depth.QB![0],
      'HOME-QB1',
    );
    const rotate = {
      ...home,
      rotation: { offense: 'ROTATE' as const, defense: 'STANDARD' as const },
    };
    const e2 = new Map([['HOME-QB1', F.subThreshold.QB + F.rotationShift.ROTATE - 1]]);
    assert.notEqual(
      availableTeam(rotate, { energy: e2, injured: new Set(), resting: new Set(), balance }).depth
        .QB![0],
      'HOME-QB1',
    );
  });

  it('injured players are out; an empty depth chart is filled by the best position fit', () => {
    const injured = new Set(['HOME-QB1', 'HOME-QB2']);
    const t = availableTeam(home, { energy: new Map(), injured, resting: new Set(), balance });
    const qb = t.depth.QB!;
    assert.ok(!qb.includes('HOME-QB1') && !qb.includes('HOME-QB2'));
    assert.ok(qb.length > 0, 'somebody plays quarterback');
  });
});

describe('injuries (docs/03 §12.3)', () => {
  it('base × (injBase − INJ / injDiv) × fatigue × settings', () => {
    const rb = p('HOME-RB1');
    const k = I.injBase - 70 / I.injDiv;
    assert.ok(Math.abs(injuryChance(rb, 100, balance, 1) - I.base * k) < 1e-12);
    assert.ok(
      Math.abs(injuryChance(rb, 50, balance, 1) - I.base * k * (1 + 20 / I.fatigueDiv)) < 1e-12,
    );
    assert.equal(injuryChance(rb, 100, balance, 0), 0);
    assert.ok(
      injuryChance(withAttr(rb, { INJ: 99 }), 100, balance, 1) < injuryChance(rb, 100, balance, 1),
    );
  });

  it('severities follow the shares', () => {
    const n = 20000;
    const ws = Array.from({ length: n }, (_, i) =>
      injuryWeeks(createRng(BigInt(i), 'inj'), balance),
    );
    assert.ok(Math.abs(ws.filter((w) => w === 0).length / n - I.severity[0]!.share) < 0.015);
    assert.ok(Math.abs(ws.filter((w) => w === 99).length / n - I.severity.at(-1)!.share) < 0.005);
  });
});

describe('in a match (docs/03 §12)', () => {
  const commentary = CommentarySchema.parse(
    JSON.parse(
      readFileSync(new URL('../../../../content/commentary.ja.json', import.meta.url), 'utf8'),
    ),
  );
  const run = (seed: bigint, over = {}) =>
    simulateMatch({
      seed,
      rules,
      balance,
      commentary,
      content: pack,
      home: standardTeam('HOME'),
      away: standardTeam('AWAY'),
      options: { playoff: false, ...over },
    });

  it('players end the game tired; injured players do not play again', () => {
    let injuries = 0;
    let lowest = 100;
    for (let s = 1n; s <= 20n; s++) {
      const r = run(s);
      lowest = Math.min(lowest, ...Object.values(r.endEnergy));
      for (const inj of r.injuries) {
        injuries++;
        const later = r.plays.filter((pl) => pl.no > inj.playNo);
        assert.ok(
          !later.some((pl) => pl.participants?.includes(inj.playerId)),
          `${inj.playerId} played on`,
        );
      }
    }
    assert.ok(injuries > 0);
    assert.ok(lowest < 95, `lowest end energy ${lowest}`);
  });

  it('the settings can switch injuries off', () => {
    assert.equal(run(3n, { injuryRate: 0 }).injuries.length, 0);
  });
});
