/**
 * Chemistry in the engine (docs/04 §11, T2-09).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  chemistryBoosts,
  chemistryOf,
  createAbilityProvider,
  createRng,
  defenseSlots,
  initialState,
  lineup,
  offenseSlots,
  pairKey,
  passMatchup,
  standardTeam,
  type GameState,
  type TeamSnapshot,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const { pack, balance, rules } = c;
const K = balance.chemistry;
const withChem = (
  team: TeamSnapshot,
  value: number,
  pred: (a: string, b: string) => boolean = () => true,
): TeamSnapshot => {
  const ids = team.players.map((p) => p.id);
  const pairs: Record<string, number> = {};
  for (const a of ids) for (const b of ids) if (a < b && pred(a, b)) pairs[pairKey(a, b)] = value;
  return { ...team, chemistry: pairs };
};
const home = standardTeam('HOME');
const away = standardTeam('AWAY');

describe('pairs', () => {
  it('order-free; 0 without team chemistry', () => {
    const t = { ...home, chemistry: { [pairKey('HOME-QB1', 'HOME-WR1')]: 55 } };
    assert.equal(chemistryOf(t, 'HOME-WR1', 'HOME-QB1'), 55);
    assert.equal(chemistryOf(t, 'HOME-QB1', 'HOME-WR2'), 0);
    assert.equal(chemistryOf(home, 'HOME-QB1', 'HOME-WR1'), 0);
  });
});

describe('boosts on a snap (docs/04 §11.1)', () => {
  const fm = pack.formations.find((f) => f.id === pack.offPlays[0]!.formation)!;
  const personnel = pack.offPlays[0]!.personnel;
  const front = pack.fronts.find((f) => f.id === 'NICKEL')!;
  const scene = (o: TeamSnapshot, d: TeamSnapshot) =>
    chemistryBoosts(
      { team: o, lineup: lineup(o, offenseSlots(fm, personnel)) },
      { team: d, lineup: lineup(d, defenseSlots(front)) },
      balance,
    );

  it('linemen: blockK × (chem − center) with the neighbours, within ± blockMax (T2-15)', () => {
    const lt = lineup(home, offenseSlots(fm, personnel)).LT!;
    for (const v of [100, 50, 0]) {
      const b = scene(withChem(home, v), withChem(away, v));
      const want = Math.max(-K.blockMax, Math.min(K.blockMax, K.blockK * (v - K.center)));
      assert.ok(Math.abs(b.block.get(lt.id)! - want) < 1e-12, `${v}`);
    }
    assert.equal(scene(home, away).block.size, 0);
  });

  it('linebackers: fitK × (chem − center); the secondary: patternK × (chem − center), within ± patternMax', () => {
    for (const v of [90, 50, 10]) {
      const b = scene(withChem(home, v), withChem(away, v));
      for (const x of b.fit.values()) assert.ok(Math.abs(x - K.fitK * (v - K.center)) < 1e-12);
      const want = Math.max(-K.patternMax, Math.min(K.patternMax, K.patternK * (v - K.center)));
      for (const x of b.pattern.values()) assert.ok(Math.abs(x - want) < 1e-12);
      assert.ok(b.pattern.size > 0);
    }
  });
});

describe('effects on passes', () => {
  const state: GameState = {
    ...initialState(rules, 'AWAY'),
    phase: 'SCRIMMAGE',
    possession: 'HOME',
    ballOn10: 250,
    down: 1,
    distance10: 100,
  };
  const m = (offense: TeamSnapshot) =>
    passMatchup({
      content: pack,
      balance,
      offense,
      defense: away,
      playId: 'SG_DBL_SMASH',
      callId: 'NICKEL_C3',
      n: 3000,
      seed: 2n,
      state,
    });

  it('a quarterback in tune with his receivers completes more and gains more', () => {
    const plain = m(home);
    const tuned = m(withChem(home, 100, (a, b) => a.includes('QB') || b.includes('QB')));
    assert.ok(
      tuned.completionRate > plain.completionRate + 0.01,
      `${tuned.completionRate} vs ${plain.completionRate}`,
    );
  });
});

describe('CHEM_GTE and the chemistry combos', () => {
  const holders: TeamSnapshot = {
    ...home,
    players: home.players.map((p) =>
      p.id === 'HOME-QB1'
        ? { ...p, abilities: ['QB_CANNON'] }
        : p.id === 'HOME-WR1'
          ? { ...p, abilities: ['WR_DEEP_THREAT'] }
          : p,
    ),
  };
  const state = {
    ...initialState(rules, 'AWAY'),
    phase: 'SCRIMMAGE' as const,
    possession: 'HOME' as const,
  };
  const fires = (value: number) =>
    createAbilityProvider({ abilities: c.abilities, home: withChem(holders, value), away, balance })
      .collect(
        { hook: 'ROUTE_SEP', state, lineup: { 'HOME-QB1': 'QB', 'HOME-WR1': 'X' } },
        createRng(1n, 'c'),
      )
      .some((x) => x.abilityId === 'CMB_MOONSHOT');

  it('Moonshot needs chemistry 60 between the two', () => {
    assert.ok(fires(60));
    assert.ok(!fires(59));
  });
});
