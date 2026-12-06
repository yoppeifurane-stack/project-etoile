/**
 * The ability provider (docs/04 §7.3, docs/03 §5.4; T2-04): who, when, how often.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ABILITY_HOOKS, CommentarySchema, type AbilityDef } from '@etoile/content';
import {
  HOOK_IDS,
  Prob,
  addAbilityLogits,
  collectHooks,
  createAbilityProvider,
  createRng,
  initialState,
  isPhysicalAbility,
  simulateMatch,
  standardTeam,
  type GameState,
  type HookContext,
  type TeamSnapshot,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { pack, balance, rules } = content();
const commentary = CommentarySchema.parse(
  JSON.parse(
    readFileSync(new URL('../../../../content/commentary.ja.json', import.meta.url), 'utf8'),
  ),
);

const ability = (over: Partial<AbilityDef> = {}): AbilityDef => ({
  id: 'TEST_HANDS',
  name: 'Test Hands',
  nameJa: 'テスト',
  description: 'test',
  rarity: 'RARE',
  category: 'POSITIVE',
  positions: ['WR'],
  hooks: ['CATCH'],
  conditions: [],
  effects: [{ op: 'ADD_LOGIT', check: 'catch', value: 0.5 }],
  procChance: 1,
  limits: null,
  relatedAttrs: ['CTH'],
  ui: { icon: 'hand', logTemplate: '{player}' },
  ...over,
});
const give = (team: TeamSnapshot, id: string, abilities: string[]): TeamSnapshot => ({
  ...team,
  players: team.players.map((p) => (p.id === id ? { ...p, abilities } : p)),
});
const home = give(standardTeam('HOME'), 'HOME-WR1', ['TEST_HANDS']);
const away = standardTeam('AWAY');
const state: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 500,
  down: 1,
  distance10: 100,
};
const provider = (defs: AbilityDef[], h = home, playoff = false) =>
  createAbilityProvider({ abilities: defs, home: h, away, balance, playoff });
const ctx = (over: Partial<HookContext> = {}): HookContext => ({
  hook: 'CATCH',
  state,
  involved: ['HOME-WR1'],
  ...over,
});
const fires = (defs: AbilityDef[], c: HookContext, h = home, playoff = false) =>
  provider(defs, h, playoff).collect(c, createRng(1n, 't')).length > 0;

describe('hooks', () => {
  it('content and engine list the same hook points', () =>
    assert.deepEqual([...ABILITY_HOOKS], [...HOOK_IDS]));
});

describe('who (docs/04 §7.3)', () => {
  it('fires for the holder at its hook; not at other hooks', () => {
    const mods = provider([ability()]).collect(ctx(), createRng(1n, 't'));
    assert.deepEqual(
      mods.map((m) => [m.playerId, m.abilityId, m.hook, m.modifier.op]),
      [['HOME-WR1', 'TEST_HANDS', 'CATCH', 'ADD_LOGIT']],
    );
    assert.equal(fires([ability()], ctx({ hook: 'THROW' })), false);
  });

  it('only when the holder takes part (involved), else when on the field', () => {
    assert.equal(fires([ability()], ctx({ involved: ['HOME-WR2'] })), false);
    const { involved: _i, ...noInvolved } = ctx();
    void _i;
    assert.equal(fires([ability()], { ...noInvolved, lineup: { 'HOME-WR1': 'X' } }), true);
    assert.equal(fires([ability()], { ...noInvolved, lineup: { 'HOME-WR2': 'X' } }), false);
  });

  it('effects limited to one hook apply only there', () => {
    const a = ability({
      hooks: ['CATCH', 'THROW'],
      effects: [
        { op: 'ADD_SEP', value: 1, hook: 'THROW' },
        { op: 'ADD_LOGIT', check: 'catch', value: 0.3 },
      ],
    });
    const atCatch = provider([a]).collect(ctx(), createRng(1n, 't'));
    assert.deepEqual(
      atCatch.map((m) => m.modifier.op),
      ['ADD_LOGIT'],
    );
  });
});

describe('inherited abilities (docs/04 §12 ⑦, T5-09)', () => {
  it('an ability held as ID~ fires with its values scaled by abilities.inheritedScale', () => {
    const taught = give(standardTeam('HOME'), 'HOME-WR1', ['TEST_HANDS~']);
    const mods = provider([ability()], taught).collect(ctx(), createRng(1n, 't'));
    assert.deepEqual(
      mods.map((m) => [m.abilityId, m.modifier]),
      [['TEST_HANDS', { op: 'ADD_LOGIT', check: 'catch', value: 0.5 * balance.abilities.inheritedScale }]],
    );
    assert.ok(balance.abilities.inheritedScale < 1);
  });
});

describe('conditions (docs/04 §7.3)', () => {
  const when = (
    conditions: AbilityDef['conditions'],
    c: Partial<HookContext> = {},
    playoff = false,
  ) => fires([ability({ conditions })], ctx(c), home, playoff);
  const at = (over: Partial<GameState>) => ({ state: { ...state, ...over } });

  it('down, distance, field zone, period, clutch, two-minute', () => {
    assert.ok(when([{ type: 'DOWN_IN', downs: [3, 4] }], at({ down: 3 })));
    assert.ok(!when([{ type: 'DOWN_IN', downs: [3, 4] }], at({ down: 1 })));
    assert.ok(when([{ type: 'DISTANCE_GTE', yards: 8 }], at({ distance10: 80 })));
    assert.ok(!when([{ type: 'DISTANCE_GTE', yards: 8 }], at({ distance10: 70 })));
    assert.ok(when([{ type: 'FIELD_ZONE', zone: 'RED_ZONE' }], at({ ballOn10: 850 })));
    assert.ok(!when([{ type: 'FIELD_ZONE', zone: 'RED_ZONE' }], at({ ballOn10: 500 })));
    assert.ok(when([{ type: 'FIELD_ZONE', zone: 'GOAL_LINE' }], at({ ballOn10: 970 })));
    assert.ok(when([{ type: 'PERIOD', periods: [4] }], at({ period: 4 })));
    assert.ok(when([{ type: 'CLUTCH' }], at({ period: 4, clock: 100 })));
    assert.ok(!when([{ type: 'CLUTCH' }], at({ period: 2, clock: 100 })));
    assert.ok(when([{ type: 'TWO_MIN' }], at({ period: 2, clock: 100 })));
  });

  it('score, playoff, energy, alignment, teammates', () => {
    assert.ok(when([{ type: 'TRAILING' }], at({ score: { HOME: 3, AWAY: 7 } })));
    assert.ok(!when([{ type: 'LEADING' }], at({ score: { HOME: 3, AWAY: 7 } })));
    assert.ok(when([{ type: 'PLAYOFF' }], {}, true));
    assert.ok(!when([{ type: 'PLAYOFF' }]));
    assert.ok(when([{ type: 'ENERGY_GTE', value: 60 }], { energy: new Map([['HOME-WR1', 70]]) }));
    assert.ok(!when([{ type: 'ENERGY_GTE', value: 80 }], { energy: new Map([['HOME-WR1', 70]]) }));
    assert.ok(when([{ type: 'ALIGNED', slots: ['SL'] }], { lineup: { 'HOME-WR1': 'SL' } }));
    assert.ok(!when([{ type: 'ALIGNED', slots: ['SL'] }], { lineup: { 'HOME-WR1': 'X' } }));
    const pair = give(home, 'HOME-QB1', ['TEST_ARM']);
    const teammate = ability({
      conditions: [{ type: 'TEAMMATE_HAS_ABILITY', ability: 'TEST_ARM' }],
    });
    assert.ok(fires([teammate], ctx({ lineup: { 'HOME-WR1': 'X', 'HOME-QB1': 'QB' } }), pair));
    assert.ok(!fires([teammate], ctx({ lineup: { 'HOME-WR1': 'X' } }), pair));
  });

  it('facts of the play: route class, coverage, hurried, on the run, targeted; chemistry not yet', () => {
    assert.ok(
      when([{ type: 'ROUTE_CLASS', classes: ['DEEP'] }], { facts: { routeClass: 'DEEP' } }),
    );
    assert.ok(
      !when([{ type: 'ROUTE_CLASS', classes: ['DEEP'] }], { facts: { routeClass: 'SHORT' } }),
    );
    assert.ok(when([{ type: 'COVERAGE_TYPE', coverage: 'MAN' }], { facts: { coverage: 'MAN' } }));
    assert.ok(when([{ type: 'HURRIED' }], { facts: { hurried: true } }));
    assert.ok(when([{ type: 'ON_RUN' }], { facts: { onRun: true } }));
    assert.ok(when([{ type: 'TARGETED' }], { facts: { target: 'HOME-WR1' } }));
    assert.ok(!when([{ type: 'TARGETED' }], { facts: { target: 'HOME-WR2' } }));
    assert.ok(when([{ type: 'LAST_TACKLER' }], { facts: { lastTackler: 'HOME-WR1' } }));
    assert.ok(!when([{ type: 'LAST_TACKLER' }], { facts: { lastTackler: 'HOME-WR2' } }));
    assert.ok(!when([{ type: 'LAST_TACKLER' }], {}));
    assert.ok(!when([{ type: 'CHEM_GTE', value: 0 }]));
    assert.ok(when([{ type: 'ON_FIELD' }], { lineup: { 'HOME-WR1': 'X' } }));
    assert.ok(!when([{ type: 'ON_FIELD' }]));
  });
});

describe('energy, chance and limits (docs/04 §7.3)', () => {
  it('a physical ability does not fire under 50 energy; others do', () => {
    const fast = ability({ relatedAttrs: ['SPD'] });
    assert.ok(isPhysicalAbility(fast));
    assert.ok(!isPhysicalAbility(ability()));
    const tired = { energy: new Map([['HOME-WR1', 49]]) };
    assert.ok(!fires([fast], ctx(tired)));
    assert.ok(fires([ability()], ctx(tired)));
    assert.ok(fires([fast], ctx({ energy: new Map([['HOME-WR1', 50]]) })));
  });

  it('the proc chance draws; chance 1 and abilities that cannot fire do not touch the rng', () => {
    const rng = createRng(5n, 'p');
    const p = provider([ability({ procChance: 0.3 })]);
    let n = 0;
    for (let i = 0; i < 4000; i++)
      if (p.collect(ctx({ state: { ...state, clock: i } }), rng).length) n++;
    assert.ok(Math.abs(n / 4000 - 0.3) < 0.03, `${n}`);
    for (const [defs, c] of [
      [[ability()], ctx()],
      [[ability({ procChance: 0.5 })], ctx({ involved: ['HOME-WR2'] })],
    ] as const) {
      const a = createRng(9n, 'q');
      const b = createRng(9n, 'q');
      provider([...defs]).collect(c, a);
      assert.equal(a.next(), b.next(), 'no draw');
    }
  });

  it('limits per drive, half and game; one use per play', () => {
    const p = provider([ability({ limits: { perDrive: 1, perGame: 2 } })]);
    const rng = createRng(1n, 'l');
    const on = (over: Partial<GameState>) =>
      p.collect(ctx({ state: { ...state, ...over } }), rng).length > 0;
    assert.ok(on({ driveNo: 1, clock: 900 }));
    assert.ok(on({ driveNo: 1, clock: 900 }), 'the same play again');
    assert.ok(!on({ driveNo: 1, clock: 880 }), 'once a drive');
    assert.ok(on({ driveNo: 2, clock: 800 }));
    assert.ok(!on({ driveNo: 3, clock: 700 }), 'twice a game');
    const h = provider([ability({ limits: { perHalf: 1 } })]);
    const half = (period: number, clock: number) =>
      h.collect(ctx({ state: { ...state, period, clock } }), rng).length > 0;
    assert.ok(half(1, 900));
    assert.ok(!half(2, 900));
    assert.ok(half(3, 900));
  });
});

describe('in a match', () => {
  const play = (seed: bigint, defs: AbilityDef[] | undefined, h: TeamSnapshot) =>
    simulateMatch({
      seed,
      rules,
      balance,
      commentary,
      content: pack,
      home: h,
      away,
      options: { playoff: false },
      ...(defs ? { abilityDefs: defs } : {}),
    });

  it('definitions nobody holds leave the match unchanged', () => {
    const plain = standardTeam('HOME');
    assert.equal(play(3n, [ability()], plain).checksum, play(3n, undefined, plain).checksum);
  });

  it('a held ability fires, is recorded, and helps', () => {
    const allWrs = {
      ...home,
      players: home.players.map((p) =>
        p.position === 'WR' ? { ...p, abilities: ['TEST_HANDS'] } : p,
      ),
    };
    const strong = [ability({ effects: [{ op: 'ADD_LOGIT', check: 'catch', value: 1 }] })];
    let triggers = 0;
    let comp = [0, 0];
    let base = [0, 0];
    for (let s = 1n; s <= 16n; s++) {
      const r = play(s, strong, allWrs);
      triggers += r.abilityTriggers.filter((t) => t.abilityId === 'TEST_HANDS').length;
      comp = [comp[0]! + r.box.HOME.completions, comp[1]! + r.box.HOME.passAttempts];
      const b = play(s, undefined, allWrs);
      base = [base[0]! + b.box.HOME.completions, base[1]! + b.box.HOME.passAttempts];
    }
    assert.ok(triggers > 130, `${triggers}`);
    assert.ok(comp[0]! / comp[1]! > base[0]! / base[1]! + 0.015, `${comp} vs ${base}`);
  });
});

describe('several hooks in one resolution (T2-23)', () => {
  it('an effect without its own hook counts once; effects pinned to a hook still apply there', () => {
    const def = ability({
      hooks: ['CONTACT', 'FUMBLE'],
      positions: ['WR'],
      effects: [
        { op: 'ADD_LOGIT', check: 'fumble', value: -0.8 },
        { op: 'ADD_LOGIT', check: 'tackle', value: -0.3, hook: 'CONTACT' },
        { op: 'ADD_LOGIT', check: 'strip', value: -0.2, hook: 'FUMBLE' },
      ],
    });
    const prov = provider([def]);
    const mods = collectHooks(
      prov,
      (hook) => ctx({ hook }),
      ['CONTACT', 'FUMBLE'],
      createRng(1n, 't'),
    );
    assert.deepEqual(
      mods.map((m) => [m.hook, m.modifier.op === 'ADD_LOGIT' ? m.modifier.check : '']),
      [
        ['CONTACT', 'fumble'],
        ['CONTACT', 'tackle'],
        ['FUMBLE', 'strip'],
      ],
    );
    const p = addAbilityLogits(Prob.logit('fumble', 0), mods, 'fumble', balance);
    assert.equal(p.logit, -0.8);
  });
});

describe('home game and a sack in the drive (T7-25)', () => {
  it('HOME_GAME: the home club only, never at a neutral site', () => {
    const a = ability({ conditions: [{ type: 'HOME_GAME' }] });
    assert.ok(fires([a], ctx()));
    const awayHolder = give(standardTeam('AWAY'), 'AWAY-WR1', ['TEST_HANDS']);
    const p = createAbilityProvider({ abilities: [a], home: standardTeam('HOME'), away: awayHolder, balance });
    assert.equal(p.collect(ctx({ involved: ['AWAY-WR1'] }), createRng(1n, 't')).length, 0);
    const neutral = createAbilityProvider({ abilities: [a], home, away, balance, neutral: true });
    assert.equal(neutral.collect(ctx(), createRng(1n, 't')).length, 0);
  });

  it('SACKED_THIS_DRIVE: after her sack, for the rest of that drive only', () => {
    const a = ability({ conditions: [{ type: 'SACKED_THIS_DRIVE' }] });
    const p = provider([a]);
    const at = (driveNo: number) => ctx({ state: { ...state, driveNo } });
    assert.equal(p.collect(at(3), createRng(1n, 't')).length, 0);
    p.observe!({ result: { type: 'SACK' }, players: { tacklers: ['HOME-WR2'] }, drive: 3 });
    assert.equal(p.collect(at(3), createRng(1n, 't')).length, 0, 'someone else sacked');
    p.observe!({ result: { type: 'SACK' }, players: { tacklers: ['HOME-WR1'] }, drive: 3 });
    assert.ok(p.collect(at(3), createRng(1n, 't')).length > 0);
    assert.equal(p.collect(at(4), createRng(1n, 't')).length, 0, 'the next drive');
  });
});
