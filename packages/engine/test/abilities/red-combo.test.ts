/**
 * Red abilities and combos (docs/04 §9–10, T2-08).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommentarySchema } from '@etoile/content';
import {
  createAbilityProvider,
  createRng,
  initialState,
  simulateMatch,
  standardTeam,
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
const provider = (home: TeamSnapshot, away = standardTeam('AWAY'), playoff = false) =>
  createAbilityProvider({ abilities: c.abilities, home, away, balance, playoff });

describe('red abilities (docs/04 §9)', () => {
  it('the eleven red abilities of docs/04 §9 (four MVP, seven T7-06): negative', () => {
    const red = c.abilities.filter((a) => a.category === 'NEGATIVE');
    assert.deepEqual(red.map((a) => a.id).sort(), [
      'RED_ARM_TACKLER',
      'RED_BUTTERFINGERS',
      'RED_CHOKER',
      'RED_FUMBLER',
      'RED_GAMBLER',
      'RED_GLASS',
      'RED_HAPPY_FEET',
      'RED_INCONSISTENT',
      'RED_PENALTY',
      'RED_SLOW_START',
      'RED_TUNNEL',
    ]);
    for (const a of red) assert.equal(a.rarity, 'NEGATIVE');
  });

  it('Butterfingers on his own catches; Fumbler on contact and sacks', () => {
    const home = give(standardTeam('HOME'), {
      'HOME-WR1': ['RED_BUTTERFINGERS'],
      'HOME-RB1': ['RED_FUMBLER'],
    });
    const p = provider(home);
    const catchMods = p.collect(
      { hook: 'CATCH', state: base, involved: ['HOME-WR1'], facts: { target: 'HOME-WR1' } },
      createRng(1n, 'r'),
    );
    assert.deepEqual(
      catchMods.map((m) => [m.modifier.op, (m.modifier as { value: number }).value]),
      [['ADD_LOGIT', -0.4]],
    );
    const fumble = p.collect(
      { hook: 'CONTACT', state: base, involved: ['HOME-RB1'] },
      createRng(1n, 'r'),
    );
    assert.ok(
      fumble.some(
        (m) =>
          m.modifier.op === 'ADD_LOGIT' &&
          m.modifier.check === 'fumble' &&
          m.modifier.value === 0.7,
      ),
    );
  });

  it('Choker: in the clutch or the playoffs only', () => {
    const home = give(standardTeam('HOME'), { 'HOME-QB1': ['RED_CHOKER'] });
    const ctx = (state: GameState): HookContext => ({
      hook: 'THROW',
      state,
      involved: ['HOME-QB1'],
    });
    assert.equal(provider(home).collect(ctx(base), createRng(1n, 'c')).length, 0);
    assert.ok(
      provider(home).collect(ctx({ ...base, period: 4, clock: 60 }), createRng(1n, 'c')).length > 0,
    );
    assert.ok(
      provider(home, standardTeam('AWAY'), true).collect(ctx(base), createRng(1n, 'c')).length > 0,
    );
  });

  it('Glass Body: more injuries (and Iron Body fewer)', () => {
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
    const everyone = (t: TeamSnapshot, id: string) =>
      give(
        t,
        Object.fromEntries(
          t.players.filter((p) => ALLPOS.includes(p.position)).map((p) => [p.id, [id]]),
        ),
      );
    const count = (id: string | null) => {
      let n = 0;
      for (let s = 1n; s <= 16n; s++) {
        const home = id ? everyone(standardTeam('HOME'), id) : standardTeam('HOME');
        const away = id ? everyone(standardTeam('AWAY'), id) : standardTeam('AWAY');
        n += simulateMatch({
          seed: s,
          rules,
          balance,
          commentary,
          content: pack,
          home,
          away,
          options: { playoff: false, injuryRate: 10 },
          abilityDefs: c.abilities,
        }).injuries.length;
      }
      return n;
    };
    const plain = count(null);
    const glass = count('RED_GLASS');
    const iron = count('GEN_IRON');
    assert.ok(glass > plain * 1.3, `${glass} vs ${plain}`);
    assert.ok(iron < plain * 0.8, `${iron} vs ${plain}`);
  });
});

describe('combos (docs/04 §10)', () => {
  const at = (team: TeamSnapshot, lineup: Record<string, Slot>, hook: HookContext['hook']) =>
    provider(team)
      .collect({ hook, state: base, lineup }, createRng(1n, 'k'))
      .filter((m) => m.abilityId.startsWith('CMB_'));

  it('the MVP combos and the chemistry ones (T2-09); a COMBO needs its parts', () => {
    const combos = c.abilities.filter((a) => a.category === 'COMBO');
    assert.deepEqual(combos.map((a) => a.id).sort(), [
      'CMB_CLUTCH_BATTERY',
      'CMB_GROUND_POUND',
      'CMB_IRON_CURTAIN',
      'CMB_MIND_MELD',
      'CMB_MOONSHOT',
      'CMB_NO_FLY',
      'CMB_PICK_SQUAD',
      'CMB_SACK_PARTY',
      'CMB_THUNDER',
      'CMB_TWIN_TOWERS',
    ]);
    for (const k of combos)
      for (const group of k.combo!.parts)
        for (const id of group)
          assert.ok(
            c.abilities.some((a) => a.id === id),
            id,
          );
  });

  it('Iron Curtain: The Wall next to an Anchor; not two apart; both get the bonus', () => {
    const home = give(standardTeam('HOME'), { 'HOME-OT1': ['OL_WALL'], 'HOME-OG1': ['OL_ANCHOR'] });
    const next = at(home, { 'HOME-OT1': 'LT', 'HOME-OG1': 'LG' }, 'PASS_RUSH');
    assert.deepEqual([...new Set(next.map((m) => m.playerId))].sort(), ['HOME-OG1', 'HOME-OT1']);
    assert.equal(at(home, { 'HOME-OT1': 'LT', 'HOME-OG1': 'C' }, 'PASS_RUSH').length, 0);
  });

  it('Sack Party: two different players; one holding both is not a party; nor opponents', () => {
    const two = give(standardTeam('HOME'), {
      'HOME-DE1': ['DL_SPEED_RUSH'],
      'HOME-DE2': ['DL_BULL_RUSH'],
    });
    assert.equal(at(two, { 'HOME-DE1': 'DE_L', 'HOME-DE2': 'DE_R' }, 'PASS_RUSH').length, 2);
    const one = give(standardTeam('HOME'), { 'HOME-DE1': ['DL_SPEED_RUSH', 'DL_BULL_RUSH'] });
    assert.equal(at(one, { 'HOME-DE1': 'DE_L', 'HOME-DE2': 'DE_R' }, 'PASS_RUSH').length, 0);
    const home = give(standardTeam('HOME'), { 'HOME-DE1': ['DL_SPEED_RUSH'] });
    const away = give(standardTeam('AWAY'), { 'AWAY-DE1': ['DL_BULL_RUSH'] });
    const p = provider(home, away);
    const mods = p.collect(
      { hook: 'PASS_RUSH', state: base, lineup: { 'HOME-DE1': 'DE_L', 'AWAY-DE1': 'DE_L' } },
      createRng(1n, 'k'),
    );
    assert.ok(!mods.some((m) => m.abilityId === 'CMB_SACK_PARTY'));
  });

  it('in matches the combos fire and are named in the commentary', () => {
    const home = give(standardTeam('HOME'), {
      'HOME-OT1': ['OL_WALL'],
      'HOME-OG1': ['OL_ANCHOR'],
      'HOME-DE1': ['DL_SPEED_RUSH'],
      'HOME-DE2': ['DL_BULL_RUSH'],
      'HOME-CB1': ['CB_SHUTDOWN'],
      'HOME-S1': ['S_CENTER_FIELDER'],
    });
    const fired = new Set<string>();
    let told = false;
    for (let s = 1n; s <= 2n; s++) {
      const r = simulateMatch({
        seed: s,
        rules,
        balance,
        commentary,
        content: pack,
        home,
        away: standardTeam('AWAY'),
        options: { playoff: false },
        abilityDefs: c.abilities,
      });
      for (const t of r.abilityTriggers) if (t.abilityId.startsWith('CMB_')) fired.add(t.abilityId);
      // Named when its holder is one of the play's principals (the rusher or the cover
      // defender); the line's 鉄のカーテン fires but is not told (T3-09b).
      told ||= r.plays.some(
        (p) => p.text.includes('サック祭り') || p.text.includes('飛行禁止区域'),
      );
    }
    assert.deepEqual([...fired].sort(), ['CMB_IRON_CURTAIN', 'CMB_NO_FLY', 'CMB_SACK_PARTY']);
    assert.ok(told);
  });
});
