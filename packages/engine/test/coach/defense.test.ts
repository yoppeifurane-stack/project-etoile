/**
 * Defensive play calling and the defense's read of the offense's tendencies
 * (docs/03 §11.3–11.4; T1-18).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  callDefense,
  chooseFront,
  createRng,
  emptyDefenseMemory,
  estimatePassProb,
  initialState,
  pickAlternateFront,
  rememberOffense,
  standardTeam,
  type CallDefenseInput,
  type DefenseMemory,
  type GameState,
  type TeamSnapshot,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { pack, balance, rules } = content();
const A = balance.ai;
const away = standardTeam('AWAY');
const base: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 250,
  down: 1,
  distance10: 100,
};
const at = (over: Partial<GameState>): GameState => ({ ...base, ...over });
const input = (
  state: GameState,
  seed: bigint,
  over: Partial<CallDefenseInput> = {},
): CallDefenseInput => ({
  state,
  team: away,
  visible: { personnel: '11', formation: 'SHOTGUN' },
  content: pack,
  balance,
  rng: createRng(seed, 'def-test'),
  memory: emptyDefenseMemory(),
  ...over,
});
const share = (
  pred: (r: ReturnType<typeof callDefense>) => boolean,
  state: GameState,
  over: Partial<CallDefenseInput> = {},
  n = 2000,
) => {
  let k = 0;
  for (let i = 0; i < n; i++) if (pred(callDefense(input(state, BigInt(i), over)))) k++;
  return k / n;
};
const coverage = (r: ReturnType<typeof callDefense>) => r.call.coverage;
const shellOf = (r: ReturnType<typeof callDefense>) =>
  pack.coverages.find((c) => c.id === r.call.coverage)!.shell;
/** The front chosen by personnel, or one of its alternates (fronts.json `alternateOf`). */
const frontsFor = (front: string) => [
  front,
  ...pack.fronts.filter((f) => f.alternateOf?.includes(front)).map((f) => f.id),
];

describe('fronts by personnel (docs/03 §11.3)', () => {
  it('11 → Nickel, 10/00 → Dime, 21/12 → the plan’s base front, heavy sets at the goal → Goal Line', () => {
    const sit = (s: GameState) => s;
    assert.equal(chooseFront('11', sit(base), away), 'NICKEL');
    assert.equal(chooseFront('10', sit(base), away), 'DIME');
    assert.equal(chooseFront('00', sit(base), away), 'DIME');
    assert.equal(chooseFront('21', sit(base), away), 'BASE_43');
    assert.equal(chooseFront('12', sit(base), away), 'BASE_43');
    const t34: TeamSnapshot = {
      ...away,
      defensePlan: {
        blitzRate: 0.22,
        coverageLean: 'BALANCED',
        shellLean: 'BALANCED',
        baseFront: 'BASE_34',
      },
    };
    assert.equal(chooseFront('21', sit(base), t34), 'BASE_34');
    assert.equal(chooseFront('22', at({ ballOn10: 970, distance10: 30 }), away), 'GOAL_LINE_D');
    assert.equal(chooseFront('13', at({ distance10: 10 }), away), 'GOAL_LINE_D');
    assert.equal(chooseFront('22', base, away), 'BASE_43');
  });

  it('the call always belongs to the chosen front', () => {
    for (const p of ['11', '10', '21', '12'] as const) {
      for (let i = 0; i < 100; i++) {
        const r = callDefense(
          input(base, BigInt(i), { visible: { personnel: p, formation: 'X' } }),
        );
        assert.ok(frontsFor(chooseFront(p, base, away)).includes(r.call.front), r.call.front);
      }
    }
  });

  it('lines up in an alternate front at about balance.ai.altFrontShare (3-3-5, Bear; T7-06)', () => {
    const n = 4000;
    const count = (front: string, alt: string, team = away) => {
      let k = 0;
      for (let i = 0; i < n; i++)
        if (pickAlternateFront(front, team, pack, balance, createRng(BigInt(i), 'alt')) === alt)
          k++;
      return k / n;
    };
    assert.ok(Math.abs(count('NICKEL', 'NICKEL_335') - A.altFrontShare.NICKEL_335!) < 0.03);
    assert.ok(Math.abs(count('BASE_43', 'BEAR') - A.altFrontShare.BEAR!) < 0.03);
    assert.ok(Math.abs(count('BASE_34', 'BEAR') - A.altFrontShare.BEAR!) < 0.03);
    assert.equal(count('DIME', 'NICKEL_335'), 0);
    // A playbook that turns off every 3-3-5 call keeps the Nickel.
    const off: TeamSnapshot = {
      ...away,
      playbook: {
        defense: Object.fromEntries(
          pack.defCalls
            .filter((c) => c.front === 'NICKEL_335')
            .map((c) => [c.id, { enabled: false, weight: c.baseWeight }]),
        ),
      },
    };
    assert.equal(count('NICKEL', 'NICKEL_335', off), 0);
  });
});

describe('coverage and blitz (docs/03 §11.3)', () => {
  it('3rd & very long favours two-high zones and Drop 8, and rarely sends Cover 0', () => {
    const xlong = at({ down: 3, distance10: 150 });
    const deep = (r: ReturnType<typeof callDefense>) =>
      shellOf(r) === 'TWO_HIGH' || r.call.coverage === 'C3D';
    const twoHigh = share(deep, xlong);
    const firstDown = share(deep, base);
    assert.ok(twoHigh > firstDown + 0.1, `${twoHigh} vs ${firstDown}`);
    assert.ok(share((r) => coverage(r) === 'C0', xlong) < 0.05);
  });

  it('blitzes follow the plan rate × BLITZ_SIT: more on 3rd & medium than 1st & 10', () => {
    const blitz = (r: ReturnType<typeof callDefense>) => r.call.blitz !== undefined;
    const third = share(blitz, at({ down: 3, distance10: 50 }));
    const first = share(blitz, base);
    assert.ok(third > first + 0.05, `${third} vs ${first}`);
    const heavy: TeamSnapshot = {
      ...away,
      defensePlan: {
        blitzRate: 0.5,
        coverageLean: 'BALANCED',
        shellLean: 'BALANCED',
        baseFront: 'BASE_43',
      },
    };
    assert.ok(share(blitz, base, { team: heavy }) > first + 0.1);
  });

  it('expecting a run, the defense leans single-high (a safety in the box)', () => {
    const m: DefenseMemory = emptyDefenseMemory();
    for (let i = 0; i < 40; i++) rememberOffense(m, base, '11', 'RUN');
    const single = (r: ReturnType<typeof callDefense>) => shellOf(r) !== 'TWO_HIGH';
    assert.ok(share(single, base, { memory: m }) > share(single, base) + 0.05);
  });

  it('disguise chance = disguiseBase + disguiseK × defPlaycalling', () => {
    const r = share((x) => x.disguised, base, {}, 4000);
    assert.ok(Math.abs(r - (A.disguiseBase + A.disguiseK * 50)) < 0.03, `${r}`);
  });
});

describe('the pass estimate (docs/03 §11.4)', () => {
  it('starts at the league prior and learns this opponent’s habit', () => {
    const quiet: TeamSnapshot = {
      ...away,
      coach: {
        offPlaycalling: 50,
        defPlaycalling: 100,
        adaptability: 50,
        gameManagement: 50,
        discipline: 50,
      },
    };
    const m = emptyDefenseMemory();
    const p0 = estimatePassProb(m, base, '11', quiet, balance, createRng(1n, 'x'));
    assert.ok(Math.abs(p0 - A.passPrior['1_10']) < 1e-9);
    for (let i = 0; i < 20; i++) rememberOffense(m, base, '11', 'PASS');
    const p1 = estimatePassProb(m, base, '11', quiet, balance, createRng(1n, 'x'));
    assert.ok(p1 > 0.8, `${p1}`);
    // Another personnel group keeps the prior.
    assert.ok(
      Math.abs(
        estimatePassProb(m, base, '21', quiet, balance, createRng(1n, 'x')) - A.passPrior['1_10'],
      ) < 1e-9,
    );
  });
});
