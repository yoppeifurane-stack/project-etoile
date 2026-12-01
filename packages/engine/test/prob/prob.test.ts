/**
 * Probabilities built from a base logit plus named contributions (docs/03 §5.3).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FactorLabelsSchema } from '@etoile/content';
import {
  FactorLog,
  Prob,
  createRng,
  dmath,
  factorLabel,
  missingFactorLabels,
} from '../../src/index.ts';

const labels = FactorLabelsSchema.parse(
  JSON.parse(readFileSync(new URL('../../../../content/factors.ja.json', import.meta.url), 'utf8')),
);
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} ≈ ${b}`);

describe('Prob', () => {
  it('a logit of 0 is 50%', () => {
    assert.equal(Prob.logit('test', 0).value, 0.5);
  });

  it('starts at the base and adds each contribution to the logit', () => {
    const p = Prob.logit('catch', 1.7).add('catch.receiver', 0.5).add('catch.contested', -0.6);
    close(p.logit, 1.6);
    close(p.value, dmath.sigmoid(1.6));
    assert.equal(p.check, 'catch');
    assert.equal(p.base, 1.7);
    assert.deepEqual(
      p.factors.map((f) => f.key),
      ['catch.receiver', 'catch.contested'],
    );
  });

  it('is immutable: add returns a new Prob', () => {
    const base = Prob.logit('catch', 1.0);
    const more = base.add('catch.receiver', 1);
    assert.equal(base.logit, 1.0);
    assert.equal(more.logit, 2.0);
  });

  it('stays strictly between 0 and 1 for extreme logits', () => {
    assert.ok(Prob.logit('x', 50).value <= 1 && Prob.logit('x', 50).value > 0.999);
    assert.ok(Prob.logit('x', -50).value >= 0 && Prob.logit('x', -50).value < 0.001);
  });

  it('rejects non-finite contributions', () => {
    assert.throws(() => Prob.logit('x', 0).add('x.bad', Number.NaN), /x\.bad/);
    assert.throws(() => Prob.logit('x', Infinity), /finite/);
  });
});

describe('FactorLog', () => {
  it('records each check and gives the biggest contributions first', () => {
    const log = new FactorLog();
    Prob.logit('catch', 1.7)
      .add('catch.receiver', 0.4)
      .add('catch.contested', -0.6)
      .add('catch.ballQuality', 0.9)
      .add('catch.zero', 0)
      .record(log);
    assert.equal(log.entries.length, 1);
    assert.deepEqual(
      log.top(3).map((f) => [f.key, f.logit]),
      [
        ['catch.ballQuality', 0.9],
        ['catch.contested', -0.6],
        ['catch.receiver', 0.4],
      ],
    );
    assert.ok(!log.top(10).some((f) => f.key === 'catch.zero'), 'zero contributions are left out');
  });

  it('orders equal contributions by key, so the order never depends on insertion', () => {
    const a = new FactorLog();
    Prob.logit('c', 0).add('c.b', 0.5).add('c.a', -0.5).record(a);
    const b = new FactorLog();
    Prob.logit('c', 0).add('c.a', -0.5).add('c.b', 0.5).record(b);
    assert.deepEqual(a.top(2), b.top(2));
    assert.deepEqual(
      a.top(2).map((f) => f.key),
      ['c.a', 'c.b'],
    );
  });

  it('can pick the factors of one check', () => {
    const log = new FactorLog();
    Prob.logit('sack', 0).add('sack.rush', 1).record(log);
    Prob.logit('catch', 0).add('catch.receiver', 2).record(log);
    assert.deepEqual(
      log.top(5, 'sack').map((f) => f.key),
      ['sack.rush'],
    );
  });

  it('recording uses no randomness: the rng gives the same numbers with or without it', () => {
    const run = (withLog: boolean) => {
      const rng = createRng(123n, 'prob-test');
      const log = new FactorLog();
      const draws: boolean[] = [];
      for (let i = 0; i < 200; i++) {
        const p = Prob.logit('t', -0.5).add('t.k', (i % 7) / 10);
        if (withLog) p.record(log);
        draws.push(rng.next() < p.value);
      }
      return { draws, next: rng.next() };
    };
    assert.deepEqual(run(true), run(false));
  });
});

describe('factor labels (content/factors.ja.json)', () => {
  it('looks up the Japanese label for a key, falling back to the key', () => {
    assert.equal(typeof factorLabel('eff.fatigue', labels), 'string');
    assert.notEqual(factorLabel('eff.fatigue', labels), 'eff.fatigue');
    assert.equal(factorLabel('no.such.key', labels), 'no.such.key');
  });

  it('reports keys without a label', () => {
    const log = new FactorLog();
    Prob.logit('catch', 0).add('catch.receiver', 1).add('catch.unknownThing', 1).record(log);
    assert.deepEqual(missingFactorLabels(log, labels), ['catch.unknownThing']);
  });
});
