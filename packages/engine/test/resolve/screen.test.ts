/**
 * Screens: blockers against nearby defenders (docs/03 §6.10.2, T1-11).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DefSlot, OffSlot } from '@etoile/content';
import {
  FactorLog,
  createRng,
  defenseSlots,
  dmath,
  initialState,
  lineup,
  offenseSlots,
  passAnalysis,
  resolvePass,
  screenBlocks,
  standardTeam,
  zoneDefenders,
  type GameState,
  type PassInput,
  type ScreenInput,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { pack, balance, rules } = content();
const play = (id: string) => pack.offPlays.find((p) => p.id === id)!;
const call = (id: string) => pack.defCalls.find((c) => c.id === id)!;
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const OL: readonly OffSlot[] = ['LT', 'LG', 'C', 'RG', 'RT'];

function setup(playId: string, callId: string, seed = 1n, over: Partial<ScreenInput> = {}) {
  const p = play(playId);
  const c = call(callId);
  const formation = pack.formations.find((f) => f.id === p.formation)!;
  const front = pack.fronts.find((f) => f.id === c.front)!;
  return screenBlocks({
    balance,
    rng: createRng(seed, 'screen-test'),
    situation: { offenseHome: false, clutch: false, neutral: true },
    mods: [],
    offense: lineup(home, offenseSlots(formation, p.personnel)),
    defense: lineup(away, defenseSlots(front)),
    alignment: formation.variants[p.personnel]!,
    play: p,
    call: c,
    roles: pack.roles,
    routes: pack.routes,
    target: p.progression![0]!,
    ...over,
  });
}

const screens = ['SG_BUBBLE', 'TRIPS_BUBBLE', 'I_FORM_RB_SCREEN'];

describe('who blocks and who is near (docs/03 §6.10.2)', () => {
  it('a bubble is blocked by the receivers on its side; the RB screen by 3 linemen', () => {
    const trips = setup('TRIPS_BUBBLE', 'NICKEL_C3');
    assert.equal(trips.side, 'R');
    assert.deepEqual([...trips.blockers].sort(), ['Y', 'Z']);
    const sg = setup('SG_BUBBLE', 'NICKEL_C3');
    assert.equal(sg.side, 'L');
    assert.deepEqual(sg.blockers, ['X']);
    const rb = setup('I_FORM_RB_SCREEN', 'NICKEL_C3');
    assert.equal(rb.side, 'M');
    assert.equal(rb.blockers.length, 3);
    assert.ok(rb.blockers.every((b) => OL.includes(b)));
  });

  it('rushers and deep zone defenders are never near', () => {
    for (const playId of screens) {
      for (const c of pack.defCalls) {
        const s = setup(playId, c.id);
        const front = pack.fronts.find((f) => f.id === c.front)!;
        const deep = new Set(
          zoneDefenders(c, pack.roles, lineup(away, defenseSlots(front)))
            .filter((z) => z.kind === 'DEEP_ZONE')
            .map((z) => z.slot),
        );
        for (const d of s.near) {
          assert.notEqual(c.assignments[d]?.role, 'RUSH', `${playId} × ${c.id}: ${d} rushes`);
          assert.ok(!deep.has(d), `${playId} × ${c.id}: ${d} is deep`);
        }
      }
    }
  });

  it('a blitz leaves fewer defenders near the RB screen than a four-man zone', () => {
    assert.ok(
      setup('I_FORM_RB_SCREEN', 'NICKEL_C0_BLITZ').near.length <
        setup('I_FORM_RB_SCREEN', 'NICKEL_C3').near.length,
    );
  });

  it('each blocker takes one near defender; a lost block or a spare defender is free', () => {
    for (let i = 0; i < 200; i++) {
      const s = setup('TRIPS_BUBBLE', 'NICKEL_C3', BigInt(i));
      assert.equal(s.blocks.length, Math.min(s.blockers.length, s.near.length));
      const won = new Set(s.blocks.filter((b) => b.won).map((b) => b.defender));
      assert.deepEqual(
        s.unblocked,
        s.near.filter((d) => !won.has(d)),
      );
      for (const d of [...s.unblocked, ...s.pursuit] as DefSlot[]) assert.ok(!won.has(d));
      assert.ok(s.pursuit.length <= Math.max(0, balance.screen.maxTacklers - s.unblocked.length));
    }
  });

  it('the block check is a recorded probability: blockBase + blockK (IMB − BSH)', () => {
    const log = new FactorLog();
    setup('I_FORM_RB_SCREEN', 'NICKEL_C3', 3n, { flog: log });
    const checks = log.entries.filter((e) => e.check === 'screenBlock');
    assert.ok(checks.length > 0);
    for (const e of checks) {
      assert.ok(Math.abs(e.value - dmath.sigmoid(balance.screen.blockBase)) < 1e-12);
      assert.deepEqual(
        e.factors.map((f) => f.key),
        ['screenBlock.matchup'],
      );
    }
  });
});

describe('a screen pass play (docs/03 §6.10.2, §6.11)', () => {
  const state: GameState = {
    ...initialState(rules, 'AWAY'),
    phase: 'SCRIMMAGE',
    possession: 'HOME',
    ballOn10: 250,
    down: 1,
    distance10: 100,
  };
  const input = (playId: string, callId: string, seed: bigint): PassInput => ({
    offenseTeam: home,
    defenseTeam: away,
    play: play(playId),
    call: call(callId),
    content: pack,
    state,
    balance,
    rng: createRng(seed, 'screen-pass'),
    situation: { offenseHome: false, clutch: false, neutral: true },
  });
  const many = (playId: string, callId: string, n = 2000) =>
    Array.from({ length: n }, (_, i) => resolvePass(input(playId, callId, BigInt(i))));

  it('the quarterback throws the screen when it is ready, unless pressured first', () => {
    for (const playId of screens) {
      const p = play(playId);
      const route = pack.routes.find((r) => r.id === p.routes![p.progression![0]!]!.route)!;
      const rs = many(playId, 'NICKEL_C3', 400);
      const thrown = rs.filter((r) => r.detail.dropback.kind === 'SCREEN');
      assert.ok(thrown.length > rs.length * 0.8, `${playId}: ${thrown.length}`);
      for (const r of thrown) {
        const d = r.detail.dropback;
        assert.ok(d.kind === 'SCREEN' && d.target === p.progression![0]);
        if (d.kind === 'SCREEN' && !d.hurried)
          assert.equal(d.t, Math.max(r.detail.rush.dropTime, route.readyTime));
        else
          assert.ok(d.kind === 'SCREEN' && d.t < route.readyTime && d.t >= r.detail.rush.dropTime);
      }
    }
  });

  it('pressure before the screen is ready: thrown hurried right after the drop', () => {
    const rs = many('I_FORM_RB_SCREEN', 'NICKEL_C0_BLITZ', 600);
    const hurried = rs.filter(
      (r) => r.detail.dropback.kind === 'SCREEN' && r.detail.dropback.hurried,
    );
    assert.ok(hurried.length > rs.length * 0.4, `hurried ${hurried.length}`);
    for (const r of hurried) assert.ok(passAnalysis(r, balance).pressureResult === 'HURRIED_THROW');
  });

  it('screens are caught most of the time and never intercepted', () => {
    for (const playId of screens) {
      const thrown = many(playId, 'NICKEL_C3', 1000).filter(
        (r) => r.detail.dropback.kind === 'SCREEN',
      );
      assert.ok(thrown.every((r) => r.type !== 'INTERCEPTION'));
      const comp = thrown.filter((r) => r.type === 'COMPLETE').length / thrown.length;
      assert.ok(comp > 0.75, `${playId} completion ${comp}`);
    }
  });

  it('a free defender near the catch holds it to a short gain', () => {
    const rs = many('TRIPS_BUBBLE', 'NICKEL_C3').filter((r) => r.type === 'COMPLETE');
    const free = rs.filter((r) => r.detail.screen!.unblocked.length > 0);
    const clean = rs.filter((r) => r.detail.screen!.unblocked.length === 0);
    const avg = (xs: typeof rs) => xs.reduce((s, r) => s + r.yards, 0) / xs.length;
    assert.ok(free.length > 50 && clean.length > 50);
    assert.ok(avg(free) < 3, `free defender ${avg(free)}`);
    assert.ok(avg(clean) > avg(free) + 2, `${avg(clean)} vs ${avg(free)}`);
  });

  it('against an all-out blitz the RB screen still gets thrown and gains (§6.11, T1-11)', () => {
    const rs = many('I_FORM_RB_SCREEN', 'NICKEL_C0_BLITZ');
    const thrown = rs.filter((r) => r.detail.dropback.kind === 'SCREEN').length / rs.length;
    const yards = rs.reduce((s, r) => s + r.yards, 0) / rs.length;
    assert.ok(thrown > 0.6, `thrown ${thrown}`);
    assert.ok(yards > 1.5, `yards ${yards}`);
  });

  it('the analysis records the screen and no separation', () => {
    const r = many('TRIPS_BUBBLE', 'NICKEL_C3', 50).find(
      (x) => x.detail.dropback.kind === 'SCREEN',
    )!;
    const a = passAnalysis(r, balance);
    assert.equal(a.sepCatch, undefined);
    assert.deepEqual(a.screen, {
      blockers: r.detail.screen!.blockers.length,
      near: r.detail.screen!.near.length,
      unblocked: r.detail.screen!.unblocked.length,
    });
  });
});
