/** CB shadow and QB spy from the defensive game plan (docs/02 §9.4, docs/03 §11.3; T3-08a). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDefensePlan,
  defenseSlots,
  lineup,
  matchMan,
  offenseSlots,
  simulateMatch,
  standardTeam,
  type TeamSnapshot,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const { pack } = c;
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const play = (id: string) => pack.offPlays.find((p) => p.id === id)!;
const call = (id: string) => pack.defCalls.find((x) => x.id === id)!;
const withPlan = (team: TeamSnapshot, plan: Partial<NonNullable<TeamSnapshot['defensePlan']>>) => ({
  ...team,
  defensePlan: {
    blitzRate: 0.22,
    coverageLean: 'BALANCED' as const,
    shellLean: 'BALANCED' as const,
    baseFront: 'BASE_43' as const,
    ...plan,
  },
});
/** The offensive player at a slot of a play. */
const at = (playId: string, slot: string) => {
  const p = play(playId);
  const f = pack.formations.find((x) => x.id === p.formation)!;
  return lineup(home, offenseSlots(f, p.personnel))[slot as 'Z']!.id;
};
const alignmentOf = (playId: string) => {
  const p = play(playId);
  return pack.formations.find((x) => x.id === p.formation)!.variants[p.personnel]!;
};
const passPlay = pack.offPlays.find(
  (p) => p.kind === 'PASS' && p.formation === 'SHOTGUN' && p.routes?.['Z'] && p.routes?.['X'],
)!;

describe('defensive game plan: CB shadow and QB spy (T3-08a)', () => {
  it('no shadow or spy: the call is the same object', () => {
    const x = call('NICKEL_C1_ROBBER');
    assert.equal(
      applyDefensePlan({ call: x, offense: home, defense: away, play: passPlay, content: pack }),
      x,
    );
  });

  it('shadow: CB1 follows the named receiver to the other side in man coverage', () => {
    const z = at(passPlay.id, 'Z');
    const def = withPlan(away, { cbShadow: z });
    const adj = applyDefensePlan({
      call: call('NICKEL_C1_ROBBER'),
      offense: home,
      defense: def,
      play: passPlay,
      content: pack,
    });
    assert.equal(adj.assignments.CB1!.manTarget!.receiver, 'Z');
    const m = matchMan({ alignment: alignmentOf(passPlay.id), play: passPlay, call: adj });
    assert.ok(m.pairs.some((p) => p.defender === 'CB1' && p.receiver === 'Z'));
    // CB2 (outside right) takes the receiver left over: X.
    assert.ok(m.pairs.some((p) => p.defender === 'CB2' && p.receiver === 'X'));
  });

  it('shadow does nothing in zone, or when the receiver is not running a route', () => {
    const def = withPlan(away, { cbShadow: at(passPlay.id, 'Z') });
    const zone = call('NICKEL_C3');
    assert.equal(
      applyDefensePlan({ call: zone, offense: home, defense: def, play: passPlay, content: pack }),
      zone,
    );
    const other = withPlan(away, { cbShadow: 'NOBODY' });
    const man = call('NICKEL_C1_ROBBER');
    assert.equal(
      applyDefensePlan({ call: man, offense: home, defense: other, play: passPlay, content: pack }),
      man,
    );
  });

  it('spy: the named defender becomes the spy in man coverage, not in zone', () => {
    const man = call('NICKEL_C1_ROBBER');
    const front = pack.fronts.find((f) => f.id === man.front)!;
    const robSlot = Object.entries(man.assignments).find(([, a]) => a?.role === 'ROB')![0];
    const spyId = lineup(away, defenseSlots(front))[robSlot as 'MLB']!.id;
    const def = withPlan(away, { qbSpy: spyId });
    const adj = applyDefensePlan({
      call: man,
      offense: home,
      defense: def,
      play: passPlay,
      content: pack,
    });
    assert.equal(adj.assignments[robSlot as 'MLB']!.role, 'SPY');
    const zone = call('NICKEL_C3');
    assert.equal(
      applyDefensePlan({ call: zone, offense: home, defense: def, play: passPlay, content: pack }),
      zone,
    );
  });

  it('a match with a spy and a shadow runs and is deterministic', () => {
    const wr1 = home.depth.Z![0]!;
    const mlb = away.depth.MLB![0]!;
    const def = withPlan(away, { cbShadow: wr1, qbSpy: mlb });
    const run = () =>
      simulateMatch({
        seed: 3n,
        rules: c.rules,
        balance: c.balance,
        commentary: c.commentary,
        content: pack,
        epTable: c.epTable,
        abilityDefs: c.abilities,
        home,
        away: def,
        options: { playoff: false },
      });
    const a = run();
    assert.equal(a.checksum, run().checksum);
    const plain = simulateMatch({
      seed: 3n, rules: c.rules, balance: c.balance, commentary: c.commentary, content: pack,
      epTable: c.epTable, abilityDefs: c.abilities, home, away, options: { playoff: false },
    }); // prettier-ignore
    assert.notEqual(a.checksum, plain.checksum);
  });
});
