/**
 * The machinery of the behavioural abilities (docs/04 §8, T2-06): team-wide effects, counters,
 * the gunslinger policy, the blocker's hold, injuries, scrambles.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommentarySchema, type AbilityDef } from '@etoile/content';
import {
  createAbilityProvider,
  createRng,
  initialState,
  passMatchup,
  rushWinTime,
  simulateMatch,
  standardTeam,
  type ActiveModifier,
  type GameState,
  type HookContext,
  type ModifierProvider,
  type Slot,
  type TeamSnapshot,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const { balance, rules, pack } = c;
const def = (id: string) => c.abilities.find((a) => a.id === id)!;
const commentary = CommentarySchema.parse(
  JSON.parse(
    readFileSync(new URL('../../../../content/commentary.ja.json', import.meta.url), 'utf8'),
  ),
);
const give = (team: TeamSnapshot, ids: Record<string, string[]>): TeamSnapshot => ({
  ...team,
  players: team.players.map((p) => (ids[p.id] ? { ...p, abilities: ids[p.id]! } : p)),
});
const state: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 500,
  down: 1,
  distance10: 100,
};

describe('team-wide effects (TEAM)', () => {
  it('Green Dot gives every defender on the field PRC; two holders count once', () => {
    const away = give(standardTeam('AWAY'), {
      'AWAY-ILB1': ['LB_GREEN_DOT'],
      'AWAY-ILB2': ['LB_GREEN_DOT'],
    });
    const p = createAbilityProvider({
      abilities: [def('LB_GREEN_DOT')],
      home: standardTeam('HOME'),
      away,
      balance,
    });
    const lineup = {
      'AWAY-ILB1': 'MLB',
      'AWAY-ILB2': 'ILB_R',
      'AWAY-CB1': 'CB1',
      'HOME-RB1': 'RB',
    } as const;
    const ctx: HookContext = { hook: 'RUN_LANE', state, involved: ['HOME-RB1'], lineup };
    const mods = p.collect(ctx, createRng(1n, 'g'));
    const prc = mods.filter((m) => m.modifier.op === 'ADD_ATTR' && m.modifier.attr === 'PRC');
    assert.deepEqual(prc.map((m) => m.playerId).sort(), ['AWAY-CB1', 'AWAY-ILB1', 'AWAY-ILB2']);
    // The teammates' modifiers name the holder (T2-17).
    for (const m of prc) assert.equal(m.holder ?? m.playerId, 'AWAY-ILB1');
  });

  it('a team-wide ability fires for its holder only, not for every teammate (T2-17)', () => {
    const away = give(standardTeam('AWAY'), { 'AWAY-ILB1': ['LB_GREEN_DOT'] });
    const r = simulateMatch({
      seed: 5n,
      rules,
      balance,
      commentary,
      content: pack,
      home: standardTeam('HOME'),
      away,
      options: { playoff: false },
      abilityDefs: c.abilities,
    });
    const fired = r.abilityTriggers.filter((t) => t.abilityId === 'LB_GREEN_DOT');
    assert.ok(fired.length > 0);
    assert.deepEqual([...new Set(fired.map((t) => t.playerId))], ['AWAY-ILB1']);
  });
});

describe('counters (OPPONENT_HAS_ABILITY)', () => {
  it('ROUTE_CLASS at ROUTE_SEP reads the holder’s own route (T2-10c)', () => {
    const home = give(standardTeam('HOME'), { 'HOME-WR1': ['WR_BURNER'] });
    const p = createAbilityProvider({
      abilities: [def('WR_BURNER')],
      home,
      away: standardTeam('AWAY'),
      balance,
    });
    const burner = (cls: 'DEEP' | 'SHORT') =>
      p.collect(
        {
          hook: 'ROUTE_SEP',
          state,
          lineup: { 'HOME-WR1': 'X' },
          facts: { routeClassOf: { 'HOME-WR1': cls } },
        },
        createRng(1n, 'b'),
      );
    assert.equal(burner('DEEP').length, 2);
    assert.equal(burner('SHORT').length, 0);
  });

  it('Deep Threat draws no eyes against a Center Fielder on the field', () => {
    const home = give(standardTeam('HOME'), { 'HOME-WR1': ['WR_DEEP_THREAT'] });
    const away = give(standardTeam('AWAY'), { 'AWAY-S1': ['S_CENTER_FIELDER'] });
    const p = createAbilityProvider({
      abilities: [def('WR_DEEP_THREAT'), def('S_CENTER_FIELDER')],
      home,
      away,
      balance,
    });
    const deep = (lineup: Record<string, Slot>) =>
      p
        .collect(
          { hook: 'ROUTE_SEP', state, lineup, facts: { routeClass: 'DEEP' } },
          createRng(1n, 'd'),
        )
        .filter((m) => m.abilityId === 'WR_DEEP_THREAT');
    assert.ok(deep({ 'HOME-WR1': 'X', 'AWAY-S2': 'SS' }).length > 0);
    assert.equal(deep({ 'HOME-WR1': 'X', 'AWAY-S1': 'FS' }).length, 0);
  });
});

/** A provider handing every player of `team` the abilities, as the match would. */
const everyone = (
  ids: string[],
  home: TeamSnapshot,
  away = standardTeam('AWAY'),
): ModifierProvider => createAbilityProvider({ abilities: ids.map(def), home, away, balance });
const all = (team: TeamSnapshot, pos: string[], ids: string[]) =>
  give(
    team,
    Object.fromEntries(
      team.players.filter((p) => pos.includes(p.position)).map((p) => [p.id, ids]),
    ),
  );

describe('the gunslinger and the wall', () => {
  const m = (abilities: ModifierProvider | undefined, playId = 'SG_MESH') =>
    passMatchup({
      content: pack,
      balance,
      offense: standardTeam('HOME'),
      defense: standardTeam('AWAY'),
      playId,
      callId: 'NICKEL_C3',
      n: 2500,
      seed: 4n,
      state,
      ...(abilities ? { abilities } : {}),
    });

  it('a gunslinger lets the ball go instead of holding it (more throws, fewer sacks and throw-aways)', () => {
    const qb = all(standardTeam('HOME'), ['QB'], ['QB_GUNSLINGER']);
    const throws = (s: ReturnType<typeof m>) => s.diagnostics.throwsArrived;
    assert.ok(
      throws(m(everyone(['QB_GUNSLINGER'], qb), 'SG_DBL_SMASH')) >
        throws(m(undefined, 'SG_DBL_SMASH')) + 50,
    );
  });

  it('the blocker holds longer: BLOCK_HOLD adds to the rusher win time', () => {
    const home = standardTeam('HOME');
    const away = standardTeam('AWAY');
    const ot = home.players.find((p) => p.id === 'HOME-OT1')!;
    const de = away.players.find((p) => p.id === 'AWAY-DE1')!;
    const ctx = (mods: ActiveModifier[]) => ({
      balance,
      rng: createRng(7n, 'w'),
      situation: { offenseHome: true, clutch: false, neutral: true },
      mods,
    });
    const hold: ActiveModifier = {
      playerId: ot.id,
      abilityId: 'OL_WALL',
      hook: 'PASS_RUSH',
      modifier: { op: 'ADD_TIME', target: 'BLOCK_HOLD', seconds: 0.4 },
    };
    const plain = rushWinTime(de, 'DE_L', ot, 'LT', false, ctx([]));
    const wall = rushWinTime(de, 'DE_L', ot, 'LT', false, ctx([hold]));
    assert.ok(Math.abs(wall - plain - 0.4) < 1e-12);
  });
});

describe('injuries and scrambles in a match', () => {
  const play = (
    seed: bigint,
    home: TeamSnapshot,
    away: TeamSnapshot,
    defs: AbilityDef[] | undefined,
    over = {},
  ) =>
    simulateMatch({
      seed,
      rules,
      balance,
      commentary,
      content: pack,
      home,
      away,
      options: { playoff: false, ...over },
      ...(defs ? { abilityDefs: defs } : {}),
    });

  it('Iron Body: fewer injuries', () => {
    const ALLPOS = [
      'QB',
      'RB',
      'FB',
      'WR',
      'TE',
      'OT',
      'OG',
      'C',
      'DE',
      'DT',
      'OLB',
      'ILB',
      'CB',
      'S',
      'K',
      'P',
    ];
    const iron = (t: TeamSnapshot) => all(t, ALLPOS, ['GEN_IRON']);
    let with_ = 0;
    let without = 0;
    for (let s = 1n; s <= 10n; s++) {
      with_ += play(s, iron(standardTeam('HOME')), iron(standardTeam('AWAY')), [def('GEN_IRON')], {
        injuryRate: 20,
      }).injuries.length;
      without += play(s, standardTeam('HOME'), standardTeam('AWAY'), undefined, { injuryRate: 20 })
        .injuries.length;
    }
    assert.ok(with_ < without, `${with_} vs ${without}`);
  });

  it('scrambles ask CONTACT abilities about the quarterback on the run', () => {
    const seen: HookContext[] = [];
    const spy: ModifierProvider = { collect: (ctx) => (seen.push(ctx), []) };
    // The first seed with a scramble.
    for (let s = 1n; s <= 30n; s++) {
      const r = simulateMatch({
        seed: s,
        rules,
        balance,
        commentary,
        content: pack,
        home: standardTeam('HOME'),
        away: standardTeam('AWAY'),
        options: { playoff: false },
        abilities: spy,
      });
      // A scramble is recorded as a pass play that ends in a run.
      if (
        r.plays.some(
          (p) => p.kind === 'PASS' && (p.result.type === 'RUN' || p.result.type === 'RUN_LOSS'),
        )
      )
        break;
    }
    assert.ok(
      seen.some((x) => x.hook === 'CONTACT' && x.facts?.onRun === true && x.involved?.length === 1),
    );
    assert.ok(seen.some((x) => x.hook === 'INJURY'));
  });
});
