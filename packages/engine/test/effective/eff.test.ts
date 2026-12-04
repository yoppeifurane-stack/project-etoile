/**
 * Effective attributes (docs/03 §5.2, §12.1; docs/04 §2.0, §5.1).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BalanceSchema, RuleSetSchema, type BalanceConfig } from '@etoile/content';
import {
  eff,
  initialState,
  isClutch,
  standardTeam,
  type GameState,
  type PlayerSnapshot,
} from '../../src/index.ts';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${file}`, import.meta.url), 'utf8'));
const balance: BalanceConfig = BalanceSchema.parse(read('balance.json'));
const rules = RuleSetSchema.parse(read('rules.json'));

const qb = standardTeam('HOME').players.find((p) => p.id === 'HOME-QB1')!;
const with_ = (p: PlayerSnapshot, over: Partial<PlayerSnapshot>): PlayerSnapshot => ({
  ...p,
  ...over,
});
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

/** The arithmetic of the modifiers, without the talent spread (spread 1). */
const b1: BalanceConfig = { ...balance, eff: { ...balance.eff, spread: 1 } };

describe('eff (docs/03 §5.2)', () => {
  it('is the raw rating with nothing going on', () => {
    assert.equal(eff(qb, 'THP', {}, b1), 70);
    assert.equal(
      eff(qb, 'SPD', { energy: 100, homeField: false, clutch: false, playingAs: 'QB' }, b1),
      70,
    );
  });

  it('adds the condition modifier (+4 … -4)', () => {
    const expected = { GREAT: 74, GOOD: 72, NORMAL: 70, POOR: 68, AWFUL: 66 } as const;
    for (const [condition, value] of Object.entries(expected)) {
      assert.equal(
        eff(with_(qb, { condition: condition as PlayerSnapshot['condition'] }), 'THP', {}, b1),
        value,
      );
    }
  });

  it('fatigue: physical below 70 energy, mental below 60, technical never (§12.1)', () => {
    close(eff(qb, 'SPD', { energy: 50 }, b1), 70 - 0.35 * 20);
    close(eff(qb, 'AWR', { energy: 50 }, b1), 70 - 0.15 * 10);
    assert.equal(eff(qb, 'THP', { energy: 10 }, b1), 70);
    assert.equal(eff(qb, 'SPD', { energy: 70 }, b1), 70);
    assert.equal(eff(qb, 'AWR', { energy: 60 }, b1), 70);
  });

  it('home field: + homeMental to mental attributes only', () => {
    assert.equal(eff(qb, 'AWR', { homeField: true }, b1), 70 + b1.eff.homeMental);
    assert.equal(eff(qb, 'SPD', { homeField: true }, b1), 70);
  });

  it('clutch: 0.06 x (CMP - 70) on mental attributes only', () => {
    const cool = with_(qb, { attrs: { ...qb.attrs, CMP: 99 } });
    const nervous = with_(qb, { attrs: { ...qb.attrs, CMP: 50 } });
    close(eff(cool, 'DEC', { clutch: true }, b1), 70 + 0.06 * 29);
    close(eff(nervous, 'DEC', { clutch: true }, b1), 70 - 0.06 * 20);
    assert.equal(eff(cool, 'THP', { clutch: true }, b1), 70);
  });

  it('position fit: -0.12 x (100 - proficiency) on technical and mental, not physical (docs/04 §5.1)', () => {
    const lb = standardTeam('HOME').players.find((p) => p.position === 'OLB')!;
    const asIlb = with_(lb, { fit: { OLB: 100, ILB: 50 } });
    close(eff(asIlb, 'TAK', { playingAs: 'ILB' }, b1), 64);
    close(eff(asIlb, 'PRC', { playingAs: 'ILB' }, b1), 64);
    assert.equal(eff(asIlb, 'SPD', { playingAs: 'ILB' }, b1), 70);
    close(eff(asIlb, 'TAK', { playingAs: 'CB' }, b1), 70 - 12); // no fit listed = 0
    assert.equal(eff(asIlb, 'TAK', { playingAs: 'OLB' }, b1), 70);
  });

  it('keeps the result within 1 and 110', () => {
    const star = with_(qb, { condition: 'GREAT', attrs: { ...qb.attrs, DEC: 99 } });
    assert.equal(eff(star, 'DEC', {}, b1, { abilities: () => 30 }), 110);
    const poor = with_(qb, { condition: 'AWFUL', attrs: { ...qb.attrs, SAC: 1 } });
    assert.equal(eff(poor, 'SAC', {}, b1), 1);
  });

  it('has empty slots for scheme familiarity, chemistry and abilities', () => {
    assert.equal(eff(qb, 'MAC', {}, b1, {}), 70);
    const hooks = { scheme: () => 2, chemistry: () => 3, abilities: () => 4 };
    const partner = standardTeam('HOME').players.find((p) => p.position === 'WR')!;
    assert.equal(eff(qb, 'MAC', { partner }, b1, hooks), 79);
    assert.equal(eff(qb, 'MAC', {}, b1, hooks), 76, 'chemistry needs a partner');
  });

  it('reads its numbers from balance.json', () => {
    const custom: BalanceConfig = { ...balance, eff: { ...balance.eff, homeMental: 3 } };
    assert.equal(eff(qb, 'AWR', { homeField: true }, custom), 73);
  });
});

describe('talent spread (docs/03 §5.2, T1-24)', () => {
  const half: BalanceConfig = {
    ...balance,
    eff: { ...balance.eff, spread: 0.5, ratingCenter: 70 },
  };
  const rated = (v: number) => with_(qb, { attrs: { ...qb.attrs, THP: v, SPD: v, AWR: v } });

  it('moves the player part toward the center by the spread', () => {
    close(eff(rated(90), 'THP', {}, half), 80);
    close(eff(rated(50), 'THP', {}, half), 60);
    close(eff(rated(70), 'THP', {}, half), 70);
  });

  it('the condition and the position fit are part of the player', () => {
    close(eff(with_(rated(70), { condition: 'GREAT' }), 'THP', {}, half), 72);
    const wr = with_(rated(70), { fit: { QB: 100, WR: 50 } });
    close(eff(wr, 'THP', { playingAs: 'WR' }, half), 70 - 0.5 * balance.eff.positionFitK * 50);
  });

  it('the situation is not: home field, clutch and fatigue keep their full size', () => {
    close(eff(rated(90), 'AWR', { homeField: true }, half), 80 + balance.eff.homeMental);
    const tired = eff(rated(90), 'SPD', { energy: 40 }, half);
    close(80 - tired, balance.fatigue.physK * (balance.fatigue.physThreshold - 40));
  });

  it('a standard player (all 70, normal) is unchanged by any spread', () => {
    for (const spread of [0.1, 0.5, 1])
      assert.equal(eff(qb, 'THP', {}, { ...balance, eff: { ...balance.eff, spread } }), 70);
  });
});

describe('isClutch', () => {
  const late = (over: Partial<GameState>): GameState => ({
    ...initialState(rules, 'HOME'),
    phase: 'SCRIMMAGE',
    period: 4,
    clock: 200,
    score: { HOME: 17, AWAY: 10 },
    ...over,
  });

  it('is the last 5:00 of the 4th quarter within 8 points, or overtime', () => {
    assert.equal(isClutch(late({}), balance), true);
    assert.equal(isClutch(late({ clock: 300 }), balance), true);
    assert.equal(isClutch(late({ clock: 301 }), balance), false);
    assert.equal(isClutch(late({ score: { HOME: 18, AWAY: 10 } }), balance), true);
    assert.equal(isClutch(late({ score: { HOME: 19, AWAY: 10 } }), balance), false);
    assert.equal(isClutch(late({ period: 3 }), balance), false);
    assert.equal(
      isClutch(late({ period: 5, clock: 600, score: { HOME: 30, AWAY: 10 } }), balance),
      true,
    );
  });
});
