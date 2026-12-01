/**
 * The compressed field near the goal line (docs/03 §6.12, T1-14b).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommentarySchema } from '@etoile/content';
import {
  endLineAir,
  fieldCompression,
  initialState,
  passMatchup,
  runMatchup,
  simulateMatch,
  standardTeam,
  type GameState,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { pack, balance, rules } = content();
const G = balance.goalLine;
const off = (ballOn: number): GameState => ({
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: ballOn * 10,
  down: 1,
  distance10: Math.min(100, (100 - ballOn) * 10),
});
const flat = { ...balance, goalLine: { ...G, sepPen: 0, lanePen: 0 } };

describe('compression of the field (docs/03 §6.12)', () => {
  it('is 0 while the room to the end line is at least goalLine.roomFull', () => {
    assert.equal(fieldCompression(250, balance), 0);
    assert.equal(fieldCompression((110 - G.roomFull) * 10, balance), 0);
  });

  it('= 1 − room / roomFull nearer the goal, growing toward it', () => {
    assert.ok(Math.abs(fieldCompression(990, balance) - (1 - 11 / G.roomFull)) < 1e-12);
    let prev = 0;
    for (let b = 800; b <= 990; b += 10) {
      const c = fieldCompression(b, balance);
      assert.ok(c >= prev);
      prev = c;
    }
  });

  it('a throw reaches at most the end line less a margin', () => {
    assert.equal(endLineAir(950, balance), 15 - G.endLineMargin);
    assert.ok(endLineAir(250, balance) > 80);
  });
});

describe('in the plays', () => {
  const home = standardTeam('HOME');
  const away = standardTeam('AWAY');
  const m = (b: typeof balance, ballOn: number, playId: string, callId: string) =>
    passMatchup({
      content: pack,
      balance: b,
      offense: home,
      defense: away,
      playId,
      callId,
      n: 600,
      seed: 3n,
      state: off(ballOn),
    });

  it('separation at the catch shrinks inside the 20; the open field is not touched', () => {
    const sep = (s: ReturnType<typeof m>) => s.diagnostics.sepSum / s.diagnostics.throwsArrived;
    const near = m(balance, 95, 'SG_MESH', 'NICKEL_C3');
    const nearFlat = m(flat, 95, 'SG_MESH', 'NICKEL_C3');
    assert.ok(sep(near) < sep(nearFlat) - 0.3, `${sep(near)} vs ${sep(nearFlat)}`);
    assert.ok(near.completionRate < nearFlat.completionRate);
    const open = m(balance, 25, 'SG_MESH', 'NICKEL_C3');
    const openFlat = m(flat, 25, 'SG_MESH', 'NICKEL_C3');
    assert.equal(open.yardsPerPlay, openFlat.yardsPerPlay);
  });

  it('runs near the goal line score less often', () => {
    const r = (b: typeof balance) =>
      runMatchup({
        content: pack,
        balance: b,
        offense: home,
        defense: away,
        playId: 'SG_IZ',
        callId: 'NICKEL_C3',
        n: 600,
        seed: 3n,
        state: off(97),
      });
    assert.ok(r(balance).successRate < r(flat).successRate);
  });

  it('no completed or thrown ball goes past the end line', () => {
    const commentary = CommentarySchema.parse(
      JSON.parse(
        readFileSync(new URL('../../../../content/commentary.ja.json', import.meta.url), 'utf8'),
      ),
    );
    for (const seed of [1n, 2n, 3n]) {
      const r = simulateMatch({
        seed,
        rules,
        balance,
        commentary,
        content: pack,
        home,
        away,
        options: { playoff: false },
      });
      for (const p of r.plays) {
        const air = p.result.pass?.air;
        if (air !== undefined && p.kind === 'PASS')
          assert.ok(
            air <= 100 - p.ballOn + 10 - G.endLineMargin + 0.5,
            `${p.no}: ${air} from ${p.ballOn}`,
          );
      }
    }
  });
});
