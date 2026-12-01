/**
 * The three MVP Legendaries (docs/04 §8, T2-07): Maestro, Takeover, Sack Queen — their limits,
 * counters, growth, and their moment in the commentary.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommentarySchema } from '@etoile/content';
import {
  createAbilityProvider,
  createRng,
  initialState,
  readDefense,
  rushWinTime,
  simulateMatch,
  standardTeam,
  type ActiveModifier,
  type GameState,
  type HookContext,
  type Slot,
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
const give = (team: TeamSnapshot, ids: Record<string, string[]>): TeamSnapshot => ({
  ...team,
  players: team.players.map((p) => (ids[p.id] ? { ...p, abilities: ids[p.id]! } : p)),
});
const base: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 500,
  down: 1,
  distance10: 100,
};
const options = (mods: readonly ActiveModifier[]) =>
  mods
    .filter((m) => m.modifier.op === 'GRANT_OPTION')
    .map((m) => (m.modifier as { option: string }).option);

describe('Maestro (docs/04 §8.1)', () => {
  const home = give(standardTeam('HOME'), { 'HOME-QB1': ['QB_MAESTRO'] });
  const lineup = (extra: Record<string, Slot> = {}): Record<string, Slot> => ({
    'HOME-QB1': 'QB',
    ...extra,
  });

  it("Field General's effects every play; the certain read once a drive", () => {
    const p = createAbilityProvider({
      abilities: c.abilities,
      home,
      away: standardTeam('AWAY'),
      balance,
    });
    const at = (driveNo: number, clock: number) =>
      p.collect(
        { hook: 'PRE_SNAP_READ', state: { ...base, driveNo, clock }, lineup: lineup() },
        createRng(1n, 'm'),
      );
    assert.deepEqual(options(at(1, 900)).sort(), ['AUDIBLE', 'CERTAIN_READ']);
    assert.deepEqual(options(at(1, 900)).sort(), ['AUDIBLE', 'CERTAIN_READ'], 'the same play');
    assert.deepEqual(options(at(1, 860)), ['AUDIBLE']);
    assert.ok(at(1, 860).some((m) => m.modifier.op === 'ADD_LOGIT'));
    assert.deepEqual(options(at(2, 800)).sort(), ['AUDIBLE', 'CERTAIN_READ']);
  });

  it('a Disguise Master on the field takes the certain read away', () => {
    const away = give(standardTeam('AWAY'), { 'AWAY-S1': ['S_DISGUISE'] });
    const p = createAbilityProvider({ abilities: c.abilities, home, away, balance });
    const mods = p.collect(
      { hook: 'PRE_SNAP_READ', state: base, lineup: lineup({ 'AWAY-S1': 'FS' }) },
      createRng(1n, 'm'),
    );
    assert.deepEqual(options(mods), ['AUDIBLE']);
  });

  it('the certain read sees through a disguise every time', () => {
    const certain: ActiveModifier = {
      playerId: 'HOME-QB1',
      abilityId: 'QB_MAESTRO',
      hook: 'PRE_SNAP_READ',
      modifier: { op: 'GRANT_OPTION', option: 'CERTAIN_READ' },
    };
    const play = pack.offPlays.find((x) => x.id === 'SG_MESH')!;
    const call = pack.defCalls.find((x) => x.id === 'NICKEL_C3')!;
    let wrong = 0;
    for (let i = 0n; i < 300n; i++) {
      const r = readDefense({
        offenseTeam: standardTeam('HOME'),
        play,
        call,
        content: pack,
        state: base,
        balance,
        rng: createRng(i, 'cr'),
        situation: { offenseHome: true, clutch: false, neutral: true },
        disguised: true,
        mods: [certain],
      });
      if (!r.readCorrect) wrong++;
    }
    assert.equal(wrong, 0);
  });
});

describe('Takeover (docs/04 §8.3)', () => {
  const home = give(standardTeam('HOME'), { 'HOME-WR1': ['WR_TAKEOVER'] });
  const p = () =>
    createAbilityProvider({ abilities: c.abilities, home, away: standardTeam('AWAY'), balance });
  const ctx = (over: Partial<GameState>, hook: HookContext['hook'] = 'ROUTE_SEP'): HookContext => ({
    hook,
    state: { ...base, ...over },
    lineup: { 'HOME-WR1': 'X' },
  });
  const sep = (mods: readonly ActiveModifier[]) =>
    mods
      .filter((m) => m.modifier.op === 'ADD_SEP')
      .reduce((t, m) => t + (m.modifier as { value: number }).value, 0);

  it('only in the second half, tied or behind', () => {
    const q = p();
    assert.equal(q.collect(ctx({ period: 2 }), createRng(1n, 't')).length, 0);
    assert.equal(
      q.collect(ctx({ period: 3, score: { HOME: 10, AWAY: 3 } }), createRng(1n, 't')).length,
      0,
    );
    assert.ok(Math.abs(sep(q.collect(ctx({ period: 3 }), createRng(1n, 't'))) - 0.6) < 1e-12);
  });

  it('grows by 0.1 for each catch once it is on, up to +0.5; she is featured in the call', () => {
    const q = p();
    q.collect(ctx({ period: 3 }), createRng(1n, 't'));
    const caught = { result: { type: 'COMPLETE' }, players: { target: 'HOME-WR1' } };
    q.observe!(caught);
    q.observe!(caught);
    q.observe!({ result: { type: 'INCOMPLETE' }, players: { target: 'HOME-WR1' } });
    assert.ok(
      Math.abs(sep(q.collect(ctx({ period: 3, clock: 500 }), createRng(1n, 't'))) - 0.8) < 1e-12,
    );
    for (let i = 0; i < 10; i++) q.observe!(caught);
    assert.ok(Math.abs(sep(q.collect(ctx({ period: 4 }), createRng(1n, 't'))) - 1.1) < 1e-12);
    assert.deepEqual(options(q.collect(ctx({ period: 3 }, 'PLAY_CALL'), createRng(1n, 't'))), [
      'FEATURED',
    ]);
  });
});

describe('Sack Queen (docs/04 §8.6)', () => {
  const away = give(standardTeam('AWAY'), { 'AWAY-DE1': ['DL_SACK_QUEEN'] });
  const ctx = (over: Partial<GameState>, extra: Record<string, Slot> = {}): HookContext => ({
    hook: 'PASS_RUSH',
    state: { ...base, ...over },
    lineup: { 'AWAY-DE1': 'DE_L', ...extra },
  });

  it('on 3rd down or when behind, once a half', () => {
    const q = createAbilityProvider({
      abilities: c.abilities,
      home: standardTeam('HOME'),
      away,
      balance,
    });
    const fires = (over: Partial<GameState>) => q.collect(ctx(over), createRng(1n, 's')).length > 0;
    assert.ok(!fires({ down: 1, clock: 900 }));
    assert.ok(fires({ down: 3, clock: 880 }));
    assert.ok(!fires({ down: 3, clock: 700 }), 'once a half');
    assert.ok(
      fires({ period: 3, down: 1, clock: 900, score: { HOME: 7, AWAY: 0 } }),
      'behind, new half',
    );
  });

  it('wins one-on-one at once; not when doubled; The Wall downgrades it to edge', () => {
    const home = standardTeam('HOME');
    const ot = home.players.find((x) => x.id === 'HOME-OT1')!;
    const de = away.players.find((x) => x.id === 'AWAY-DE1')!;
    const q = createAbilityProvider({ abilities: c.abilities, home, away, balance });
    const mods = q.collect(ctx({ down: 3 }), createRng(1n, 's'));
    const rctx = (m: readonly ActiveModifier[]) => ({
      balance,
      rng: createRng(3n, 'r'),
      situation: { offenseHome: true, clutch: false, neutral: true },
      mods: m,
    });
    assert.equal(rushWinTime(de, 'DE_L', ot, 'LT', false, rctx(mods)), balance.rush.minWin);
    assert.ok(rushWinTime(de, 'DE_L', ot, 'LT', true, rctx(mods)) > balance.rush.minWin);
    const walled = give(home, { 'HOME-OT1': ['OL_WALL'] });
    const w = createAbilityProvider({ abilities: c.abilities, home: walled, away, balance });
    const wm = w.collect(ctx({ down: 3 }, { 'HOME-OT1': 'LT' }), createRng(1n, 's'));
    assert.ok(!wm.some((m) => m.modifier.op === 'TRIGGER_EVENT'));
    assert.ok(wm.some((m) => m.modifier.op === 'ADD_ATTR' && m.modifier.attr === 'PMV'));
  });
});

describe('in the commentary (M2 ②)', () => {
  it('a Legendary firing is told in gold, by name', () => {
    const home = give(standardTeam('HOME'), {
      'HOME-QB1': ['QB_MAESTRO'],
      'HOME-WR1': ['WR_TAKEOVER'],
    });
    const away = give(standardTeam('AWAY'), {
      'AWAY-DE1': ['DL_SACK_QUEEN'],
      'AWAY-DE2': ['DL_SACK_QUEEN'],
    });
    const told = new Set<string>();
    for (let s = 1n; s <= 3n; s++) {
      const r = simulateMatch({
        seed: s,
        rules,
        balance,
        commentary,
        content: pack,
        home,
        away,
        options: { playoff: false },
        abilityDefs: c.abilities,
      });
      for (const p of r.plays)
        for (const name of ['盤上の支配者', '独壇場', 'サック女王'])
          if (p.text.includes('★') && p.text.includes(name)) told.add(name);
    }
    assert.deepEqual([...told].sort(), ['サック女王', '独壇場', '盤上の支配者'].sort());
  });
});
