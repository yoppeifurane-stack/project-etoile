import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { flatAttrs } from '@etoile/engine';
import {
  autoMenu,
  autoPlan,
  expectedPractice,
  injuryFactor,
  injWithFactor,
  practiceEffect,
  type PracticePlan,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const dev = content().development;
const plan: PracticePlan = { intensity: 'NORMAL', focus: 'BALANCED', drills: [], auto: false };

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

  it('focus, drills and the fast learner', () => {
    const off = practiceEffect({ position: 'CB', fastLearner: false }, { ...plan, focus: 'OFFENSE' }, 'READ', dev);
    const def = practiceEffect({ position: 'CB', fastLearner: false }, { ...plan, focus: 'DEFENSE' }, 'READ', dev);
    assert.ok(def.exp.PRC > off.exp.PRC);
    const drill = practiceEffect({ position: 'CB', fastLearner: false }, { ...plan, drills: ['COVERAGE'] }, 'READ', dev);
    const base = practiceEffect({ position: 'CB', fastLearner: false }, plan, 'READ', dev);
    assert.ok(drill.exp.MCV > base.exp.MCV);
    const fast = practiceEffect({ position: 'CB', fastLearner: true }, plan, 'READ', dev);
    assert.ok(Math.abs(fast.exp.PRC / base.exp.PRC - dev.practice.fastLearner) < 1e-9);
    assert.ok(expectedPractice(fast, dev) > expectedPractice(base, dev));
  });

  it('the coach: LIGHT for a worn team, REST for a worn player, else the weakest menu', () => {
    assert.equal(autoPlan(dev.practice.autoLight, dev).intensity, 'LIGHT');
    assert.equal(autoPlan(0, dev).intensity, 'NORMAL');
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
