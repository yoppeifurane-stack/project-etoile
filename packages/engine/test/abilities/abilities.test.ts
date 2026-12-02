/**
 * Ability hook points and the modifier pipeline framework (docs/03 §5.4, docs/04 §7.3).
 * The abilities themselves come in Phase 2; here a fake provider stands in for them.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BalanceSchema, RuleSetSchema, type BalanceConfig } from '@etoile/content';
import { noSpread } from '../support/content.ts';
import {
  HOOK_IDS,
  MODIFIER_OPS,
  NO_ABILITIES,
  Prob,
  FactorLog,
  addAbilityLogits,
  attrBonus,
  collectModifiers,
  createRng,
  eff,
  effHooksFrom,
  grantedOptions,
  initialState,
  activePolicies,
  separationBonus,
  standardTeam,
  timeBonus,
  triggersOf,
  type ActiveModifier,
  type ModifierProvider,
} from '../../src/index.ts';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${file}`, import.meta.url), 'utf8'));
const balance: BalanceConfig = noSpread(BalanceSchema.parse(read('balance.json')));
const rules = RuleSetSchema.parse(read('rules.json'));
const gs = initialState(rules, 'HOME');
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} ≈ ${b}`);

const mod = (
  playerId: string,
  abilityId: string,
  modifier: ActiveModifier['modifier'],
): ActiveModifier => ({
  playerId,
  abilityId,
  hook: 'CATCH',
  modifier,
});

/** A provider that returns a fixed list for one hook (in the given order). */
const fixed = (list: ActiveModifier[], hook = 'CATCH'): ModifierProvider => ({
  collect: (ctx) => (ctx.hook === hook ? list : []),
});

describe('vocabulary (docs/03 §5.4)', () => {
  it('has every hook point, including PLAY_START', () => {
    for (const h of [
      'GAME_START',
      'HALF_START',
      'DRIVE_START',
      'PLAY_START',
      'PLAY_CALL',
      'PRE_SNAP_READ',
      'PASS_RUSH',
      'RELEASE',
      'ROUTE_SEP',
      'QB_READ',
      'PRESSURE',
      'THROW',
      'CATCH',
      'YAC',
      'CONTACT',
      'RUN_BLOCK',
      'RUN_LANE',
      'FUMBLE',
      'KICK',
      'RETURN',
      'PENALTY',
      'FATIGUE',
      'INJURY',
    ]) {
      assert.ok((HOOK_IDS as readonly string[]).includes(h), h);
    }
    assert.equal(new Set(HOOK_IDS).size, HOOK_IDS.length);
  });

  it('has the 11 modifier operations (ADD_YARDS from T2-10d)', () => {
    assert.deepEqual([...MODIFIER_OPS].sort(), [
      'ADD_ATTR',
      'ADD_LOGIT',
      'ADD_SEP',
      'ADD_TIME',
      'ADD_YARDS',
      'FORCE_ASSIGNMENT',
      'GRANT_OPTION',
      'REROLL',
      'SET_POLICY',
      'SHIFT_ATTENTION',
      'TRIGGER_EVENT',
    ]);
  });
});

describe('no abilities', () => {
  it('returns nothing and uses no randomness', () => {
    const rng = createRng(5n, 'abilities-test');
    const before = rng.snapshot();
    assert.deepEqual(collectModifiers(NO_ABILITIES, { hook: 'THROW', state: gs }, rng), []);
    assert.deepEqual(rng.snapshot(), before);
  });

  it('leaves probabilities and attributes unchanged', () => {
    const p = addAbilityLogits(Prob.logit('catch', 1.2), [], 'catch', balance);
    assert.equal(p.logit, 1.2);
    assert.deepEqual(p.factors, []);
    const wr = standardTeam('HOME').players.find((x) => x.position === 'WR')!;
    assert.equal(eff(wr, 'CTH', {}, balance, effHooksFrom([], balance)), 70);
  });
});

describe('ADD_LOGIT', () => {
  it('adds each ability as its own named contribution', () => {
    const mods = [
      mod('HOME-WR1', 'WR_SURE_HANDS', { op: 'ADD_LOGIT', check: 'catch', value: 0.4 }),
      mod('AWAY-CB1', 'CB_BALL_HAWK', { op: 'ADD_LOGIT', check: 'catch', value: -0.3 }),
      mod('HOME-WR1', 'OTHER', { op: 'ADD_LOGIT', check: 'interception', value: 0.9 }),
    ];
    const log = new FactorLog();
    const p = addAbilityLogits(Prob.logit('catch', 1.0), mods, 'catch', balance).record(log);
    close(p.logit, 1.1);
    assert.deepEqual(
      log.top(5).map((f) => f.key),
      ['ability:WR_SURE_HANDS', 'ability:CB_BALL_HAWK'],
    );
  });

  it('caps the total per check at +/- abilities.maxLogitPerCheck', () => {
    const cap = balance.abilities.maxLogitPerCheck;
    const up = [0.6, 0.5, 0.4].map((v, i) =>
      mod(`HOME-WR${i + 1}`, `A${i}`, { op: 'ADD_LOGIT', check: 'catch', value: v }),
    );
    close(addAbilityLogits(Prob.logit('catch', 0), up, 'catch', balance).logit, cap);
    const down = up.map(
      (m) => ({ ...m, modifier: { ...m.modifier, value: -0.7 } }) as ActiveModifier,
    );
    close(addAbilityLogits(Prob.logit('catch', 0), down, 'catch', balance).logit, -cap);
  });
});

describe('ADD_ATTR through eff()', () => {
  const team = standardTeam('HOME');
  const qb = team.players.find((p) => p.id === 'HOME-QB1')!;
  const qb2 = team.players.find((p) => p.id === 'HOME-QB2')!;

  it('applies only to the player who has the ability', () => {
    const mods = [mod('HOME-QB1', 'QB_DEEP', { op: 'ADD_ATTR', attr: 'DAC', value: 8 })];
    const hooks = effHooksFrom(mods, balance);
    assert.equal(eff(qb, 'DAC', {}, balance, hooks), 78);
    assert.equal(eff(qb, 'SAC', {}, balance, hooks), 70);
    assert.equal(eff(qb2, 'DAC', {}, balance, hooks), 70);
  });

  it('caps the total per player and attribute at +/- abilities.maxAttrBonus', () => {
    const cap = balance.abilities.maxAttrBonus;
    const mods = [10, 9].map((v, i) =>
      mod('HOME-QB1', `A${i}`, { op: 'ADD_ATTR', attr: 'DAC', value: v }),
    );
    assert.equal(attrBonus(mods, 'HOME-QB1', 'DAC', balance), cap);
    const neg = [-10, -9].map((v, i) =>
      mod('HOME-QB1', `N${i}`, { op: 'ADD_ATTR', attr: 'DAC', value: v }),
    );
    assert.equal(attrBonus(neg, 'HOME-QB1', 'DAC', balance), -cap);
  });
});

describe('other operations', () => {
  it('sums separation and time bonuses by target', () => {
    const mods = [
      mod('HOME-WR1', 'A', { op: 'ADD_SEP', value: 0.6 }),
      mod('HOME-WR1', 'B', { op: 'ADD_SEP', value: 0.2 }),
      mod('HOME-WR2', 'C', { op: 'ADD_SEP', value: 1.0 }),
      mod('AWAY-DE1', 'D', { op: 'ADD_TIME', target: 'RUSH_WIN', seconds: -0.3 }),
      mod('HOME-QB1', 'E', { op: 'ADD_TIME', target: 'POCKET', seconds: 0.5 }),
    ];
    close(separationBonus(mods, 'HOME-WR1'), 0.8);
    close(separationBonus(mods), 1.8);
    close(timeBonus(mods, 'RUSH_WIN'), -0.3);
    close(timeBonus(mods, 'POCKET'), 0.5);
  });

  it('lists policies and options once, in a fixed order', () => {
    const mods = [
      mod('HOME-QB1', 'B', { op: 'GRANT_OPTION', option: 'AUDIBLE_AUTHORITY' }),
      mod('HOME-QB2', 'A', { op: 'GRANT_OPTION', option: 'AUDIBLE_AUTHORITY' }),
      mod('HOME-QB1', 'C', { op: 'SET_POLICY', policy: 'THROW_AWAY_FIRST' }),
      mod('HOME-RB1', 'D', { op: 'SET_POLICY', policy: 'CUTBACK_FIRST' }),
    ];
    assert.deepEqual(grantedOptions(mods), ['AUDIBLE_AUTHORITY']);
    assert.deepEqual(activePolicies(mods), ['CUTBACK_FIRST', 'THROW_AWAY_FIRST']);
  });
});

describe('order independence (CLAUDE.md: sort by id)', () => {
  it('gives the same modifiers, logits and triggers whatever order the provider returns', () => {
    const list = [
      mod('HOME-WR2', 'Z', { op: 'ADD_LOGIT', check: 'catch', value: 0.7 }),
      mod('HOME-WR1', 'B', { op: 'ADD_LOGIT', check: 'catch', value: 0.6 }),
      mod('HOME-WR1', 'A', { op: 'ADD_LOGIT', check: 'catch', value: 0.5 }),
    ];
    const rng = createRng(1n, 'x');
    const a = collectModifiers(fixed(list), { hook: 'CATCH', state: gs }, rng);
    const b = collectModifiers(fixed([...list].reverse()), { hook: 'CATCH', state: gs }, rng);
    assert.deepEqual(a, b);
    assert.deepEqual(
      a.map((m) => `${m.playerId}/${m.abilityId}`),
      ['HOME-WR1/A', 'HOME-WR1/B', 'HOME-WR2/Z'],
    );
    const pa = addAbilityLogits(Prob.logit('catch', 0), a, 'catch', balance);
    const pb = addAbilityLogits(Prob.logit('catch', 0), b, 'catch', balance);
    assert.deepEqual(pa.factors, pb.factors);
    // The cap cuts the last one in id order: A 0.5 + B 0.5 (of 0.6) = 1.0, Z adds nothing.
    assert.deepEqual(
      pa.factors.map((f) => [f.key, f.logit]),
      [
        ['ability:A', 0.5],
        ['ability:B', 0.5],
      ],
    );
  });

  it('records which ability triggered on which hook, once per ability', () => {
    const list = [
      mod('HOME-QB1', 'QB_FIELD_GENERAL', { op: 'ADD_LOGIT', check: 'coverageId', value: 1.2 }),
      mod('HOME-QB1', 'QB_FIELD_GENERAL', { op: 'GRANT_OPTION', option: 'AUDIBLE_AUTHORITY' }),
    ];
    assert.deepEqual(triggersOf(list), [
      { playerId: 'HOME-QB1', abilityId: 'QB_FIELD_GENERAL', hook: 'CATCH' },
    ]);
  });
});
