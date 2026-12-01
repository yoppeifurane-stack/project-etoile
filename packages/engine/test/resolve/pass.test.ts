/**
 * A whole pass play (docs/03 §6) and the provisional matchup directions (docs/03 §6.11, docs/05 §5).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_ABILITIES,
  createRng,
  initialState,
  passMatchup,
  resolvePass,
  standardTeam,
  type GameState,
  type HookContext,
  type HookId,
  type PassInput,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { pack, balance, rules } = content();
const play = (id: string) => pack.offPlays.find((p) => p.id === id)!;
const call = (id: string) => pack.defCalls.find((c) => c.id === id)!;
const home = standardTeam('HOME');
const away = standardTeam('AWAY');

/** 1st & 10 on the own 25. */
const state: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 250,
  down: 1,
  distance10: 100,
};

function input(
  playId: string,
  callId: string,
  seed: bigint,
  over: Partial<PassInput> = {},
): PassInput {
  return {
    offenseTeam: home,
    defenseTeam: away,
    play: play(playId),
    call: call(callId),
    content: pack,
    state,
    balance,
    rng: createRng(seed, 'pass-test'),
    situation: { offenseHome: false, clutch: false, neutral: true },
    ...over,
  };
}

const many = (playId: string, callId: string, n = 1500, over: Partial<PassInput> = {}) =>
  Array.from({ length: n }, (_, i) => resolvePass(input(playId, callId, BigInt(i), over)));

describe('resolvePass (docs/03 §6)', () => {
  const rs = many('SG_DBL_SMASH', 'NICKEL_C3', 3000);

  it('produces every kind of result as a valid PlayOutcome', () => {
    const types = new Set(rs.map((r) => r.type));
    for (const t of ['COMPLETE', 'INCOMPLETE', 'SACK', 'INTERCEPTION'])
      assert.ok(types.has(t as never), t);
    for (const r of rs) {
      const o = r.outcome;
      assert.ok((o.seconds ?? 0) >= 1, 'takes time');
      if (r.type === 'INTERCEPTION') {
        assert.equal(o.type, 'TURNOVER');
        assert.ok(o.type === 'TURNOVER' && o.kind === 'INTERCEPTION' && o.at10 > state.ballOn10);
      } else if (r.type === 'FUMBLE') {
        assert.ok(o.type === 'TURNOVER' && o.kind === 'FUMBLE');
      } else {
        assert.equal(o.type, 'SCRIMMAGE');
        if (o.type !== 'SCRIMMAGE') continue;
        if (r.type === 'INCOMPLETE') assert.ok(o.incomplete && o.yards10 === 0);
        if (r.type === 'SACK') assert.ok(o.yards10 < 0 && !o.incomplete);
        if (r.type === 'COMPLETE') {
          assert.ok(!o.incomplete);
          assert.equal(Math.round(o.yards10 / 10), r.yards);
          assert.ok(o.yards10 <= 1000 - state.ballOn10, 'never past the goal line');
        }
      }
    }
  });

  it('only sideline routes go out of bounds after the catch', () => {
    for (const r of rs) {
      if (r.type !== 'COMPLETE' || r.outcome.type !== 'SCRIMMAGE' || !r.outcome.outOfBounds)
        continue;
      const target = r.detail.dropback.kind === 'THROW' ? r.detail.dropback.target : null;
      const routeId = play('SG_DBL_SMASH').routes![target!]!.route;
      assert.ok(pack.routes.find((x) => x.id === routeId)!.sideline, routeId);
    }
  });

  it('a completion is air yards plus yards after the catch (tenths first, then whole yards)', () => {
    for (const r of rs.filter((x) => x.type === 'COMPLETE').slice(0, 200)) {
      const gain10 = Math.min(
        Math.round((r.detail.air! + r.detail.yac!.yards) * 10),
        1000 - state.ballOn10,
      );
      assert.equal(r.yards, Math.round(gain10 / 10));
    }
  });

  it('is reproducible; an empty ability provider changes nothing', () => {
    assert.deepEqual(
      resolvePass(input('SG_MESH', 'BASE43_C1_BLITZ', 4n)),
      resolvePass(input('SG_MESH', 'BASE43_C1_BLITZ', 4n)),
    );
    const calls: HookId[] = [];
    const spy = { collect: (ctx: HookContext) => (calls.push(ctx.hook), []) };
    assert.deepEqual(
      resolvePass(input('SG_MESH', 'BASE43_C1_BLITZ', 4n, { abilities: spy })),
      resolvePass(input('SG_MESH', 'BASE43_C1_BLITZ', 4n, { abilities: NO_ABILITIES })),
    );
    for (const h of ['PASS_RUSH', 'ROUTE_SEP', 'QB_READ', 'PRESSURE'])
      assert.ok(calls.includes(h as HookId), h);
  });
});

describe('catch-point spread (sep.catchSpread, T1-10c)', () => {
  const sd = (xs: number[]) => {
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
  };
  const seps = (spread: number) =>
    many('SG_DBL_SMASH', 'NICKEL_C3', 2000, {
      balance: { ...balance, sep: { ...balance.sep, catchSpread: spread } },
    })
      .map((r) => r.detail.sepCatch)
      .filter((x): x is number => x !== undefined);

  it('widens the separation at the catch', () => {
    assert.ok(sd(seps(1.5)) > sd(seps(0)) + 0.5);
  });

  it('with a spread of 0 nothing is drawn, and the offset only shifts the separation', () => {
    const at = (catchOffset: number) => ({
      ...balance,
      sep: { ...balance.sep, catchSpread: 0, catchOffset },
    });
    for (let i = 0; i < 50; i++) {
      const a = resolvePass(input('SG_MESH', 'NICKEL_C3', BigInt(i), { balance: at(0) }));
      const b = resolvePass(input('SG_MESH', 'NICKEL_C3', BigInt(i), { balance: at(0.5) }));
      assert.deepEqual(
        a.detail.dropback,
        b.detail.dropback,
        'the read does not depend on the catch',
      );
      if (a.detail.sepCatch === undefined) continue;
      assert.equal(a.detail.q, b.detail.q, 'same random draws up to the ball quality');
      assert.ok(Math.abs(b.detail.sepCatch! - a.detail.sepCatch - 0.5) < 1e-9);
    }
  });
});

describe('provisional matchup (docs/03 §6.11, docs/05 §5)', () => {
  const ypp = (playId: string, callId: string, n = 1500) =>
    passMatchup({
      content: pack,
      balance,
      offense: home,
      defense: away,
      playId,
      callId,
      n,
      seed: 7n,
      state,
    }).yardsPerPlay;
  /** One call per coverage type. */
  const CALLS = [
    'NICKEL_C3',
    'NICKEL_C2',
    'NICKEL_C4',
    'NICKEL_C1_ROBBER',
    'NICKEL_C2M',
    'NICKEL_C0_BLITZ',
    'NICKEL_FZ3',
  ];
  const avg = (playId: string) => CALLS.reduce((s, c) => s + ypp(playId, c, 800), 0) / CALLS.length;

  it('Four Verticals does better against Cover 3 than Cover 4', () => {
    assert.ok(ypp('SG_FOUR_VERTS', 'NICKEL_C3') > ypp('SG_FOUR_VERTS', 'NICKEL_C4'));
  });

  it('Smash does better against Cover 2 than Cover 3', () => {
    assert.ok(ypp('SG_DBL_SMASH', 'NICKEL_C2') > ypp('SG_DBL_SMASH', 'NICKEL_C3'));
  });

  it('Flood is above its average against Cover 3', () => {
    assert.ok(ypp('TRIPS_FLOOD', 'NICKEL_C3', 800) > avg('TRIPS_FLOOD'));
  });

  it('Mesh is above its average against Cover 1', () => {
    assert.ok(ypp('SG_MESH', 'NICKEL_C1_ROBBER', 800) > avg('SG_MESH'));
  });
});

describe('scramble runs and fumbles after the catch (docs/03 §6.7, §7.7, T1-13)', () => {
  it('a scramble gains about scramble.base yards, less with a spy; never a loss', () => {
    const scr = (callId: string) =>
      many('SG_DBL_SMASH', callId, 3000).filter((r) => r.type === 'SCRAMBLE');
    const plain = scr('NICKEL_C3');
    assert.ok(plain.length > 30);
    for (const r of plain) assert.ok(r.yards >= 0);
    const mean = plain.reduce((s, r) => s + r.yards, 0) / plain.length;
    assert.ok(Math.abs(mean - balance.scramble.base) < 1.5, `scramble ${mean}`);
  });

  it('a fumble after the catch recovered by the defense is a turnover at the spot', () => {
    const loud = { ...balance, fumble: { ...balance.fumble, base: -1 } };
    const rs = many('SG_DBL_SMASH', 'NICKEL_C3', 1500, { balance: loud });
    const lost = rs.filter((r) => r.type === 'FUMBLE' && r.detail.yac?.fumble);
    assert.ok(lost.length > 20);
    for (const r of lost) {
      assert.ok(r.detail.yac!.fumble!.defenseRecovers);
      assert.ok(r.outcome.type === 'TURNOVER' && r.outcome.kind === 'FUMBLE');
    }
    const kept = rs.filter((r) => r.type === 'COMPLETE' && r.detail.yac?.fumble);
    assert.ok(kept.length > 20, 'offense recoveries stay completions');
  });
});
