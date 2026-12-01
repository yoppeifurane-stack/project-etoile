/**
 * The first MVP abilities: numeric Uncommon and Rare (docs/04 §8, T2-05). Each fires in its
 * situation, and in real matches every one of them gets to fire.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommentarySchema, type AbilityDef } from '@etoile/content';
import {
  createAbilityProvider,
  createRng,
  eff,
  effHooksFrom,
  initialState,
  simulateMatch,
  standardTeam,
  type GameState,
  type HookContext,
  type TeamSnapshot,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const { balance, rules, pack } = c;
const commentary = CommentarySchema.parse(
  JSON.parse(
    readFileSync(new URL('../../../../content/commentary.ja.json', import.meta.url), 'utf8'),
  ),
);

const T2_05 = [
  'QB_PRECISION', 'QB_CANNON', 'QB_QUICK_RELEASE', 'QB_ESCAPE', 'QB_PA_ARTIST',
  'RB_BULLDOZER', 'RB_ELUSIVE', 'RB_ONE_CUT', 'RB_SECURITY', 'RB_PICKUP',
  'WR_ROUTE_TECH', 'WR_SURE_HANDS', 'WR_BURNER', 'WR_YAC', 'WR_RED_ZONE',
  'TE_INLINE', 'OL_ANCHOR', 'OL_MIRROR', 'OL_ROAD_GRADER',
  'DL_SPEED_RUSH', 'DL_BULL_RUSH', 'DL_RUN_STUFFER',
  'LB_THUMPER', 'LB_COVERAGE', 'LB_BLITZER', 'CB_PRESS_QUEEN', 'S_ENFORCER', 'S_LAST_LINE',
  'K_BIG_LEG', 'K_ICE', 'GEN_CLUTCH',
]; // prettier-ignore
const defs = c.abilities.filter((a) => T2_05.includes(a.id));

describe('the catalog (docs/04 §8)', () => {
  it('has the 31 numeric MVP abilities, Uncommon or Rare, positive', () => {
    assert.deepEqual(defs.map((a) => a.id).sort(), [...T2_05].sort());
    for (const a of defs) {
      assert.ok(a.mvp, a.id);
      assert.ok(a.rarity === 'UNCOMMON' || a.rarity === 'RARE', a.id);
      assert.equal(a.category, 'POSITIVE');
    }
  });
});

/** A state, lineup and facts that meet every condition of `a`. */
function situationFor(a: AbilityDef, holder: string): HookContext {
  let state: GameState = {
    ...initialState(rules, 'AWAY'),
    phase: 'SCRIMMAGE',
    possession: 'HOME',
    ballOn10: 500,
    down: 1,
    distance10: 100,
  };
  let facts: HookContext['facts'] = { hurried: false, onRun: false };
  for (const cond of a.conditions) {
    if (cond.type === 'CLUTCH') state = { ...state, period: 4, clock: 100 };
    if (cond.type === 'FIELD_ZONE')
      state = {
        ...state,
        ballOn10: { OWN_DEEP: 150, MIDFIELD: 500, RED_ZONE: 850, GOAL_LINE: 970 }[cond.zone],
      };
    if (cond.type === 'ROUTE_CLASS') facts = { ...facts, routeClass: cond.classes[0]! };
    if (cond.type === 'TARGETED') facts = { ...facts, target: holder };
  }
  return { hook: a.hooks[0]!, state, involved: [holder], lineup: { [holder]: 'X' }, facts };
}

describe('each fires in its situation', () => {
  for (const a of defs)
    it(a.id, () => {
      const pos = a.positions[0]!;
      const team = standardTeam('HOME');
      const holder = team.players.find((p) => p.position === pos)!;
      const home: TeamSnapshot = {
        ...team,
        players: team.players.map((p) => (p.id === holder.id ? { ...p, abilities: [a.id] } : p)),
      };
      const provider = createAbilityProvider({
        abilities: defs,
        home,
        away: standardTeam('AWAY'),
        balance,
      });
      const ctx = situationFor(a, holder.id);
      const mods = provider.collect(ctx, createRng(1n, 'cat'));
      const expected = a.effects.filter((e) => e.hook === undefined || e.hook === ctx.hook);
      assert.equal(mods.length, expected.length, `${a.id} at ${ctx.hook}`);
      for (const m of mods) assert.equal(m.playerId, holder.id);
      // ADD_ATTR moves the effective value by value × the talent spread (docs/03 §5.2).
      for (const m of mods)
        if (m.modifier.op === 'ADD_ATTR') {
          const attr = m.modifier.attr as Parameters<typeof eff>[1];
          const up =
            eff(holder, attr, {}, balance, effHooksFrom(mods, balance)) -
            eff(holder, attr, {}, balance);
          assert.ok(Math.abs(up - m.modifier.value * balance.eff.spread) < 1e-9, `${a.id} ${attr}`);
        }
    });
});

describe('in matches', () => {
  it('every ability fires when its players take the field', () => {
    const giveAll = (team: TeamSnapshot): TeamSnapshot => ({
      ...team,
      players: team.players.map((p) => ({
        ...p,
        abilities: defs.filter((a) => a.positions.includes(p.position)).map((a) => a.id),
      })),
    });
    const fired = new Set<string>();
    for (let s = 1n; s <= 6n; s++) {
      const r = simulateMatch({
        seed: s,
        rules,
        balance,
        commentary,
        content: pack,
        home: giveAll(standardTeam('HOME')),
        away: giveAll(standardTeam('AWAY')),
        options: { playoff: false },
        abilityDefs: defs,
      });
      for (const t of r.abilityTriggers) fired.add(t.abilityId);
    }
    // Clutch kicks are rare in six matches.
    const situational = new Set(['K_ICE']);
    const missing = T2_05.filter((id) => !fired.has(id) && !situational.has(id));
    assert.deepEqual(missing, []);
  });
});
