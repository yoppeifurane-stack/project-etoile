/** The GM's playbook in play calling (docs/06 §4.5, T3-07). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  callDefense,
  callOffense,
  createRng,
  emptyDefenseMemory,
  emptyOffenseMemory,
  initialState,
  offenseCandidates,
  playWeights,
  standardTeam,
  type GameState,
  type TeamSnapshot,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { pack, balance, rules } = content();
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const state: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 250,
  down: 1,
  distance10: 100,
};
const qb = home.players.find((p) => p.id === home.depth.QB![0])!;
const offIn = (team: TeamSnapshot, seed: bigint) => ({
  state,
  team,
  content: pack,
  balance,
  rng: createRng(seed, 'pb'),
  memory: emptyOffenseMemory(),
});

describe('playbook (T3-07)', () => {
  it('a play turned off is never a candidate; its weight replaces the base weight', () => {
    const all = offenseCandidates(offIn(home, 1n), qb);
    const off = all[0]!.id;
    const pick = all[1]!;
    const team: TeamSnapshot = {
      ...home,
      playbook: {
        offense: { [off]: { enabled: false, weight: 3 }, [pick.id]: { enabled: true, weight: 5 } },
      },
    };
    const some = offenseCandidates(offIn(team, 1n), qb);
    assert.ok(!some.some((p) => p.id === off));
    assert.equal(some.length, all.length - 1);
    const w = playWeights(offIn(team, 1n), some).find((x) => x.play.id === pick.id)!;
    assert.equal(w.parts['base'], 5);
    for (let i = 0; i < 300; i++) assert.notEqual(callOffense(offIn(team, BigInt(i))).id, off);
  });

  it('with every play turned off the coach still calls (the playbook is ignored then)', () => {
    const offense = Object.fromEntries(
      pack.offPlays.map((p) => [p.id, { enabled: false, weight: 3 }]),
    );
    const team: TeamSnapshot = { ...home, playbook: { offense } };
    assert.deepEqual(
      offenseCandidates(offIn(team, 1n), qb).map((p) => p.id),
      offenseCandidates(offIn(home, 1n), qb).map((p) => p.id),
    );
  });

  it('no playbook and an empty one call exactly the same plays', () => {
    for (let i = 0; i < 50; i++)
      assert.equal(
        callOffense(offIn({ ...home, playbook: {} }, BigInt(i))).id,
        callOffense(offIn(home, BigInt(i))).id,
      );
  });

  it('a defensive call turned off is never called', () => {
    const nickel = pack.defCalls.filter((c) => c.front === 'NICKEL');
    const off = nickel.find((c) => c.blitz === undefined)!.id;
    const team: TeamSnapshot = {
      ...away,
      playbook: { defense: { [off]: { enabled: false, weight: 3 } } },
    };
    for (let i = 0; i < 500; i++) {
      const r = callDefense({
        state,
        team,
        visible: { personnel: '11', formation: 'SHOTGUN' },
        content: pack,
        balance,
        rng: createRng(BigInt(i), 'pb-def'),
        memory: emptyDefenseMemory(),
      });
      assert.notEqual(r.call.id, off);
    }
  });
});
