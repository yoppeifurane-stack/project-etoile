/**
 * Situation classes and offensive play calling (docs/03 §11.1–11.2, §11.4; T1-17).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DefCall } from '@etoile/content';
import {
  callOffense,
  classifySituation,
  createRng,
  emptyOffenseMemory,
  fieldZone,
  initialState,
  offenseCandidates,
  playWeights,
  rememberDefense,
  rememberResult,
  standardTeam,
  timeSituation,
  type CallOffenseInput,
  type GameState,
  type OffenseMemory,
  type TeamSnapshot,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { pack, balance, rules } = content();
const home = standardTeam('HOME');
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
  over: Partial<CallOffenseInput> = {},
): CallOffenseInput => ({
  state,
  team: home,
  content: pack,
  balance,
  rng: createRng(seed, 'coach-test'),
  memory: emptyOffenseMemory(),
  ...over,
});
const passShare = (state: GameState, over: Partial<CallOffenseInput> = {}, n = 1500) => {
  let p = 0;
  for (let i = 0; i < n; i++) if (callOffense(input(state, BigInt(i), over)).kind === 'PASS') p++;
  return p / n;
};

describe('situation classes (docs/03 §11.1)', () => {
  it('field zones by the yard line', () => {
    for (const [y, z] of [
      [5, 'BACKED_UP'],
      [25, 'OWN'],
      [50, 'MID'],
      [70, 'FRINGE'],
      [85, 'RED'],
      [97, 'GOAL'],
    ] as const)
      assert.equal(fieldZone(y), z);
  });

  it('time and score for the team with the ball', () => {
    assert.equal(timeSituation(at({ period: 1, clock: 100 })), 'NORMAL');
    assert.equal(timeSituation(at({ period: 2, clock: 100 })), 'TWO_MIN');
    assert.equal(
      timeSituation(at({ period: 2, clock: 100, score: { HOME: 7, AWAY: 0 } })),
      'NORMAL',
    );
    assert.equal(
      timeSituation(at({ period: 4, clock: 250, score: { HOME: 10, AWAY: 3 } })),
      'FOUR_MIN',
    );
    assert.equal(
      timeSituation(at({ period: 4, clock: 170, score: { HOME: 0, AWAY: 14 } })),
      'DESPERATION',
    );
    assert.equal(
      timeSituation(at({ period: 4, clock: 100, score: { HOME: 0, AWAY: 3 } })),
      'TWO_MIN',
    );
    const s = classifySituation(at({ down: 3, distance10: 80, ballOn10: 850 }));
    assert.deepEqual(s, { downDist: '3_LONG', field: 'RED', time: 'NORMAL' });
  });
});

describe('candidates (docs/03 §11.2)', () => {
  const qb = home.players.find((p) => p.id === home.depth.QB![0])!;
  it('Goal Line plays only inside the 5 or with a yard to go; the sneak only with a yard to go', () => {
    const own = offenseCandidates(input(base, 1n), qb).map((p) => p.id);
    assert.ok(!own.some((id) => id.startsWith('GL_')));
    const goal = offenseCandidates(input(at({ ballOn10: 970, distance10: 30 }), 1n), qb).map(
      (p) => p.id,
    );
    assert.ok(goal.includes('GL_POWER') && !goal.includes('GL_SNEAK'));
    const inch = offenseCandidates(input(at({ distance10: 10 }), 1n), qb).map((p) => p.id);
    assert.ok(inch.includes('GL_SNEAK'));
  });

  it('no play deeper than the quarterback can throw', () => {
    // With today's air.maxAirBase every QB reaches 35 yards; a short range shows the filter.
    const short = { ...balance, air: { ...balance.air, maxAirBase: 10, maxAirK: 0.1 } };
    const ids = offenseCandidates(input(base, 1n, { balance: short }), qb).map((p) => p.id);
    assert.ok(!ids.includes('SG_FOUR_VERTS'), 'a GO route needs 25+ air yards');
    assert.ok(ids.includes('SG_QUICK_SLANT'));
    assert.ok(ids.includes('SG_IZ'), 'runs are always in range');
  });
});

describe('the call (docs/03 §11.2)', () => {
  it('3rd & long is mostly passes; 3rd & 1 and the goal line lean on runs', () => {
    const long = passShare(at({ down: 3, distance10: 120 }));
    const short = passShare(at({ down: 3, distance10: 10 }));
    const goal = passShare(at({ ballOn10: 980, distance10: 20, down: 1 }));
    assert.ok(long > 0.75, `3rd & 12: ${long}`);
    assert.ok(short < 0.5, `3rd & 1: ${short}`);
    assert.ok(goal < long);
  });

  it('protecting a lead late runs more; desperation throws deep', () => {
    const lead = passShare(at({ period: 4, clock: 200, score: { HOME: 10, AWAY: 3 } }));
    const normal = passShare(base);
    assert.ok(lead < normal - 0.1, `four-minute ${lead} vs ${normal}`);
    let deep = 0;
    const late = at({ period: 4, clock: 120, score: { HOME: 0, AWAY: 17 } });
    for (let i = 0; i < 1000; i++)
      if (callOffense(input(late, BigInt(i))).family === 'DEEP_SHOT') deep++;
    let deepNormal = 0;
    for (let i = 0; i < 1000; i++)
      if (callOffense(input(base, BigInt(i))).family === 'DEEP_SHOT') deepNormal++;
    assert.ok(deep > deepNormal * 1.3);
  });

  it('the plan’s run/pass slider moves the mix', () => {
    const passy = {
      ...home,
      plan: {
        passRatio: 70,
        deepShots: 'STANDARD',
        aggression: 'STANDARD',
        featured: [],
        qbDiscretion: 'STANDARD',
        tempo: 'NORMAL',
      },
    } as TeamSnapshot;
    const runny = { ...home, plan: { ...passy.plan!, passRatio: 30 } } as TeamSnapshot;
    assert.ok(passShare(base, { team: passy }) > passShare(base, { team: runny }) + 0.2);
  });

  it('a family called in the last three plays is penalised', () => {
    const m = emptyOffenseMemory();
    m.recent.push('QUICK', 'QUICK');
    const w = playWeights(
      input(base, 1n, { memory: m }),
      pack.offPlays.filter((p) => p.family === 'QUICK').slice(0, 1),
    );
    assert.ok(Math.abs(w[0]!.parts.repeat! - balance.ai.repeatPenalty ** 2) < 1e-12);
  });

  it('what worked this match is called more (adaptability)', () => {
    const m: OffenseMemory = emptyOffenseMemory();
    for (let i = 0; i < 10; i++) rememberResult(m, 'SCREEN', 2);
    const screens = (memory: OffenseMemory) => {
      let k = 0;
      for (let i = 0; i < 1500; i++)
        if (
          callOffense(input(base, BigInt(i), { memory: { ...memory, recent: [] } })).family ===
          'SCREEN'
        )
          k++;
      return k;
    };
    assert.ok(screens(m) > screens(emptyOffenseMemory()) * 1.3);
  });

  it('the estimated matchup follows the opponent’s tendency (vs / badVs tags)', () => {
    const m = emptyOffenseMemory();
    const c2 = pack.defCalls.find((c) => c.id === 'NICKEL_C2')! as DefCall;
    for (let i = 0; i < 30; i++) rememberDefense(m, c2);
    const quiet = {
      ...home,
      coach: {
        offPlaycalling: 100,
        defPlaycalling: 50,
        adaptability: 50,
        gameManagement: 50,
        discipline: 50,
      },
    };
    const w = playWeights(
      input(base, 1n, { memory: m, team: quiet }),
      pack.offPlays.filter((p) => ['SG_DBL_SMASH', 'I_FORM_TOSS', 'SG_DIG'].includes(p.id)),
    );
    const by = Object.fromEntries(w.map((x) => [x.play.id, x.parts.matchup!]));
    assert.ok(by.SG_DBL_SMASH! > by.SG_DIG!, 'Smash is tagged vsCover2');
    assert.ok(by.I_FORM_TOSS! < 1, 'Toss is tagged badVsCover2');
  });

  it('a better play-caller is more decisive (lower temperature)', () => {
    const third = at({ down: 3, distance10: 120 });
    const share = (opc: number) =>
      passShare(third, {
        team: {
          ...home,
          coach: {
            offPlaycalling: opc,
            defPlaycalling: 50,
            adaptability: 50,
            gameManagement: 50,
            discipline: 50,
          },
        },
      });
    assert.ok(share(100) > share(0));
  });

  it('the same seed gives the same call', () => {
    assert.equal(callOffense(input(base, 7n)).id, callOffense(input(base, 7n)).id);
  });
});
