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

describe('eff (docs/03 §5.2)', () => {
  it('is the raw rating with nothing going on', () => {
    assert.equal(eff(qb, 'THP', {}, balance), 70);
    assert.equal(
      eff(qb, 'SPD', { energy: 100, homeField: false, clutch: false, playingAs: 'QB' }, balance),
      70,
    );
  });

  it('adds the condition modifier (+4 … -4)', () => {
    const expected = { GREAT: 74, GOOD: 72, NORMAL: 70, POOR: 68, AWFUL: 66 } as const;
    for (const [condition, value] of Object.entries(expected)) {
      assert.equal(
        eff(with_(qb, { condition: condition as PlayerSnapshot['condition'] }), 'THP', {}, balance),
        value,
      );
    }
  });

  it('fatigue: physical below 70 energy, mental below 60, technical never (§12.1)', () => {
    close(eff(qb, 'SPD', { energy: 50 }, balance), 70 - 0.35 * 20);
    close(eff(qb, 'AWR', { energy: 50 }, balance), 70 - 0.15 * 10);
    assert.equal(eff(qb, 'THP', { energy: 10 }, balance), 70);
    assert.equal(eff(qb, 'SPD', { energy: 70 }, balance), 70);
    assert.equal(eff(qb, 'AWR', { energy: 60 }, balance), 70);
  });

  it('home field: +1 to mental attributes only', () => {
    assert.equal(eff(qb, 'AWR', { homeField: true }, balance), 71);
    assert.equal(eff(qb, 'SPD', { homeField: true }, balance), 70);
  });

  it('clutch: 0.06 x (CMP - 70) on mental attributes only', () => {
    const cool = with_(qb, { attrs: { ...qb.attrs, CMP: 99 } });
    const nervous = with_(qb, { attrs: { ...qb.attrs, CMP: 50 } });
    close(eff(cool, 'DEC', { clutch: true }, balance), 70 + 0.06 * 29);
    close(eff(nervous, 'DEC', { clutch: true }, balance), 70 - 0.06 * 20);
    assert.equal(eff(cool, 'THP', { clutch: true }, balance), 70);
  });

  it('position fit: -0.12 x (100 - proficiency) on technical and mental, not physical (docs/04 §5.1)', () => {
    const lb = standardTeam('HOME').players.find((p) => p.position === 'OLB')!;
    const asIlb = with_(lb, { fit: { OLB: 100, ILB: 50 } });
    close(eff(asIlb, 'TAK', { playingAs: 'ILB' }, balance), 64);
    close(eff(asIlb, 'PRC', { playingAs: 'ILB' }, balance), 64);
    assert.equal(eff(asIlb, 'SPD', { playingAs: 'ILB' }, balance), 70);
    close(eff(asIlb, 'TAK', { playingAs: 'CB' }, balance), 70 - 12); // no fit listed = 0
    assert.equal(eff(asIlb, 'TAK', { playingAs: 'OLB' }, balance), 70);
  });

  it('keeps the result within 1 and 110', () => {
    const star = with_(qb, { condition: 'GREAT', attrs: { ...qb.attrs, DEC: 99 } });
    assert.equal(eff(star, 'DEC', {}, balance, { abilities: () => 30 }), 110);
    const poor = with_(qb, { condition: 'AWFUL', attrs: { ...qb.attrs, SAC: 1 } });
    assert.equal(eff(poor, 'SAC', {}, balance), 1);
  });

  it('has empty slots for scheme familiarity, chemistry and abilities', () => {
    assert.equal(eff(qb, 'MAC', {}, balance, {}), 70);
    const hooks = { scheme: () => 2, chemistry: () => 3, abilities: () => 4 };
    const partner = standardTeam('HOME').players.find((p) => p.position === 'WR')!;
    assert.equal(eff(qb, 'MAC', { partner }, balance, hooks), 79);
    assert.equal(eff(qb, 'MAC', {}, balance, hooks), 76, 'chemistry needs a partner');
  });

  it('reads its numbers from balance.json', () => {
    const custom: BalanceConfig = { ...balance, eff: { ...balance.eff, homeMental: 3 } };
    assert.equal(eff(qb, 'AWR', { homeField: true }, custom), 73);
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
