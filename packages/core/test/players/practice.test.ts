import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { flatAttrs } from '@etoile/engine';
import { ATTR_CODES, type Position } from '@etoile/engine';
import type { Menu } from '@etoile/content';
import {
  autoMenu,
  autoPlan,
  coachUnit,
  expectedPractice,
  injuryFactor,
  injWithFactor,
  levelDrop,
  levelGrowth,
  otherFactor,
  practiceEffect,
  practiceLevel,
  unitOf,
  type PracticePlan,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const dev = content().development;
const plan: PracticePlan = { intensity: 'NORMAL', unit: 'PASS_GAME', auto: false };

describe('practice (T4-04, docs/02 §9.6)', () => {
  it('intensity scales experience; LIGHT recovers, HARD tires', () => {
    const p = { position: 'WR' as const, fastLearner: false };
    const light = practiceEffect(p, { ...plan, intensity: 'LIGHT' }, 'ROUTE', dev);
    const hard = practiceEffect(p, { ...plan, intensity: 'HARD' }, 'ROUTE', dev);
    assert.ok(Math.abs(hard.exp.SRR / light.exp.SRR - 1.3 / 0.7) < 1e-9);
    assert.ok(light.fatigue < 0 && hard.fatigue > 0);
  });

  it('a menu puts experience on its attributes; REST stops practice and recovers', () => {
    const p = { position: 'QB' as const, fastLearner: false };
    const e = practiceEffect(p, plan, 'ACCURACY', dev);
    assert.ok(e.exp.SAC > e.exp.SPD);
    const rest = practiceEffect(p, plan, 'REST', dev);
    assert.equal(rest.exp.SAC, 0);
    assert.ok(rest.fatigue <= -dev.practice.restFatigue);
  });

  it('the focus unit, the others and the fast learner (T12-04)', () => {
    const cov: PracticePlan = { ...plan, unit: 'COVERAGE' };
    const cb = practiceEffect({ position: 'CB', fastLearner: false }, cov, 'READ', dev);
    const cbOut = practiceEffect({ position: 'CB', fastLearner: false }, plan, 'READ', dev, 0.9);
    assert.ok(Math.abs(cb.exp.PRC / cbOut.exp.PRC - (dev.practice.unitExp * dev.practice.unitAttr) / 0.9) < 1e-9);
    // The unit's attributes more than her others.
    assert.ok(cb.exp.MCV / cb.exp.SPD > dev.practice.menuOther / dev.practice.menuFocus);
    const fast = practiceEffect({ position: 'CB', fastLearner: true }, cov, 'READ', dev);
    assert.ok(Math.abs(fast.exp.PRC / cb.exp.PRC - dev.practice.fastLearner) < 1e-9);
    assert.ok(expectedPractice(fast, dev) > expectedPractice(cb, dev));
    // The level: Lv5 × the growth.
    const lv5 = practiceEffect({ position: 'CB', fastLearner: false }, cov, 'READ', dev, 1, 5);
    assert.ok(Math.abs(lv5.exp.PRC / cb.exp.PRC - dev.practice.level.growth[4]!) < 1e-9);
    // REST for the club: no experience, recovery.
    const rest = practiceEffect({ position: 'CB', fastLearner: false }, { ...plan, unit: 'REST' }, 'READ', dev);
    assert.equal(rest.exp.PRC, 0);
    assert.ok(rest.fatigue <= -dev.practice.restFatigue);
  });

  it('the club’s weekly total stays the same whatever the unit (T12-04)', () => {
    const positions: Position[] = ['QB', 'QB', 'RB', 'RB', 'FB', 'WR', 'WR', 'WR', 'WR', 'TE', 'TE', 'OT', 'OT', 'OT', 'OG', 'OG', 'OG', 'C', 'C',
      'DE', 'DE', 'DE', 'DT', 'DT', 'DT', 'OLB', 'OLB', 'OLB', 'ILB', 'ILB', 'CB', 'CB', 'CB', 'CB', 'S', 'S', 'S', 'K', 'P'];
    const menus: Menu[] = ['ACCURACY', 'ROUTE', 'CATCH', 'BLOCK', 'TACKLE', 'SPEED', 'STRENGTH', 'READ'];
    const team = positions.map((position, i) => ({ position, fastLearner: i % 7 === 0, menu: i === 3 ? ('REST' as Menu) : menus[i % menus.length]! }));
    const total = (pl: PracticePlan, level = 1) => {
      const other = otherFactor(team, pl, dev, level);
      return team.reduce((t, p) => t + ATTR_CODES.reduce((s, a) => s + practiceEffect(p, pl, p.menu, dev, other, level).exp[a], 0), 0);
    };
    // Without a unit = every player ×1: the unit's weights at 1.
    const flat = team.reduce((t, p) => {
      const e = practiceEffect({ position: 'K', fastLearner: p.fastLearner }, { ...plan, unit: 'KICKING' }, p.menu, dev);
      const k = dev.practice.unitExp * dev.practice.unitAttr;
      return t + ATTR_CODES.reduce((s, a) => s + e.exp[a] / (a === 'KPW' || a === 'KAC' ? k : dev.practice.unitExp), 0);
    }, 0);
    for (const unit of ['PASS_GAME', 'RUN_GAME', 'PASS_RUSH', 'COVERAGE', 'KICKING'] as const) {
      const pl = { ...plan, unit };
      assert.ok(Math.abs(total(pl) / flat - 1) < 1e-9, unit);
      assert.ok(otherFactor(team, pl, dev) < 1, unit);
      // The level moves more to the unit; the total still stays.
      assert.ok(Math.abs(total(pl, 5) / flat - 1) < 1e-9, unit);
      assert.ok(otherFactor(team, pl, dev, 5) < otherFactor(team, pl, dev, 1), unit);
    }
  });

  it('units, the coach’s pick and the levels (T12-04)', () => {
    assert.equal(unitOf('TE', dev), 'PASS_GAME');
    assert.equal(unitOf('FB', dev), 'RUN_GAME');
    assert.equal(unitOf('OLB', dev), 'PASS_RUSH');
    assert.equal(unitOf('ILB', dev), 'COVERAGE');
    assert.equal(unitOf('P', dev), 'KICKING');
    assert.equal(coachUnit([{ position: 'QB', ovr: 80 }, { position: 'CB', ovr: 60 }, { position: 'DE', ovr: 70 }], dev), 'COVERAGE');
    assert.equal(coachUnit([], dev), 'PASS_GAME');
    // Against the league: CB at 60 is the league's usual, QB at 80 is below a league of 85.
    const league = new Map([['PASS_GAME', 85], ['COVERAGE', 60], ['PASS_RUSH', 70]] as const);
    assert.equal(coachUnit([{ position: 'QB', ovr: 80 }, { position: 'CB', ovr: 60 }, { position: 'DE', ovr: 70 }], dev, league), 'PASS_GAME');
    const t = dev.practice.level.points;
    assert.equal(practiceLevel(0, dev), 1);
    assert.equal(practiceLevel(t[1]!, dev), 2);
    assert.equal(practiceLevel(t[4]! + 50, dev), 5);
    assert.equal(levelGrowth(1, dev), 1);
    assert.equal(levelGrowth(5, dev), dev.practice.level.growth[4]);
    assert.equal(levelDrop(t[4]! + 3, dev), t[3]);
    assert.equal(levelDrop(t[2]!, dev), t[1]);
    assert.equal(levelDrop(1, dev), 1);
  });

  it('the coach: LIGHT for a worn team, REST for a worn player, else the weakest menu', () => {
    assert.equal(autoPlan(dev.practice.autoLight, dev).intensity, 'LIGHT');
    assert.equal(autoPlan(0, dev).intensity, 'NORMAL');
    assert.equal(autoPlan(0, dev, 'KICKING').unit, 'KICKING');
    assert.equal(autoPlan(dev.practice.autoRestTeam, dev, 'KICKING').unit, 'REST');
    const attrs = { ...flatAttrs(70), SAC: 50, MAC: 50, DAC: 50 };
    assert.equal(autoMenu({ position: 'QB', fatigue: 0, attrs }, dev), 'ACCURACY');
    assert.equal(autoMenu({ position: 'QB', fatigue: 90, attrs }, dev), 'REST');
  });

  it('injury: the INJ that gives the factor (the engine’s chance is linear in INJ)', () => {
    const f = injuryFactor(dev.fatigue.high, 'HARD', dev);
    assert.ok(Math.abs(f - dev.fatigue.injury * 1.15) < 1e-9);
    assert.equal(injuryFactor(0, 'NORMAL', dev), 1);
    const inj = injWithFactor(70, 1.3, 1.6, 100);
    assert.ok(Math.abs((1.6 - inj / 100) / (1.6 - 0.7) - 1.3) < 1e-9);
  });
});
