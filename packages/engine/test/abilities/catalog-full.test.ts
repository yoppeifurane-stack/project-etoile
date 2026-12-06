/**
 * The full catalog (T7-06): 91 positive, 11 red, 10 combos (docs/04 §8–10), and the three engine
 * reads the new ones need: the fouling player's own PENALTY abilities, the interception return
 * (INT_RETURN yards) and the stamina of FATIGUE abilities.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommentarySchema } from '@etoile/content';
import {
  createAbilityProvider,
  createRng,
  initialState,
  playCost,
  simulateMatch,
  standardTeam,
  type GameState,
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
const provider = (home: TeamSnapshot) =>
  createAbilityProvider({
    abilities: c.abilities,
    home,
    away: standardTeam('AWAY'),
    balance,
    playoff: false,
  });

describe('the full catalog (docs/04 §8–10, T7-06)', () => {
  it('has 119 abilities: 91 positive, 7 signature (T7-12, T7-25), 11 red, 10 combos', () => {
    const by = (cat: string) => c.abilities.filter((a) => a.category === cat && !a.signature).length;
    assert.equal(c.abilities.length, 119);
    assert.equal(by('POSITIVE'), 91);
    assert.equal(c.abilities.filter((a) => a.signature).length, 7);
    assert.equal(by('NEGATIVE'), 11);
    assert.equal(by('COMBO'), 10);
  });

  it('every positive ability of the docs/04 §8 tables is there', () => {
    const doc = readFileSync(
      new URL('../../../../docs/04_players_abilities.md', import.meta.url),
      'utf8',
    );
    const ids = new Set(c.abilities.map((a) => a.id));
    const named = [...doc.matchAll(/^\| ((?:QB|RB|WR|TE|OL|DL|LB|CB|S|K|P|GEN)_[A-Z_]+) \|/gm)]
      .map((m) => m[1]!)
      .filter((id) => !id.startsWith('RED_'));
    for (const id of named) assert.ok(ids.has(id), id);
  });
});

describe('engine reads of the T7-06 abilities', () => {
  it('Endless Stamina: STA for the energy cost only (FATIGUE hook)', () => {
    const home = give(standardTeam('HOME'), { 'HOME-RB1': ['GEN_STAMINA'] });
    const mods = provider(home).collect(
      { hook: 'FATIGUE', state: base, involved: ['HOME-RB1'] },
      createRng(1n, 'f'),
    );
    assert.deepEqual(
      mods.map((m) => [m.modifier.op, (m.modifier as { attr?: string }).attr]),
      [['ADD_ATTR', 'STA']],
    );
    // Nothing at the play's hooks.
    assert.equal(
      provider(home).collect({ hook: 'CONTACT', state: base, involved: ['HOME-RB1'] }, createRng(1n, 'f'))
        .length,
      0,
    );
    const rb = home.players.find((p) => p.id === 'HOME-RB1')!;
    const plain = playCost(rb, 'carry', balance);
    const tough = playCost(rb, 'carry', balance, 40);
    assert.ok(tough < plain * 0.85, `${tough} vs ${plain}`);
  });

  it('Pick-Six: INT_RETURN yards for the interceptor (RETURN hook)', () => {
    const home = give(standardTeam('HOME'), { 'HOME-CB1': ['CB_PICK_SIX'] });
    const mods = provider(home).collect(
      { hook: 'RETURN', state: base, involved: ['HOME-CB1'] },
      createRng(1n, 'p'),
    );
    assert.ok(
      mods.some(
        (m) =>
          m.playerId === 'HOME-CB1' &&
          m.modifier.op === 'ADD_YARDS' &&
          m.modifier.target === 'INT_RETURN',
      ),
    );
  });

  it('Penalty Prone: more fouls by the holders, none added to the others', () => {
    const line = ['HOME-OT1', 'HOME-OT2', 'HOME-OG1', 'HOME-OG2', 'HOME-C1'];
    const count = (home: TeamSnapshot) => {
      let mine = 0;
      let others = 0;
      for (let seed = 1n; seed <= 16n; seed++)
        for (const p of simulateMatch({
          seed,
          rules,
          balance,
          commentary,
          content: pack,
          abilityDefs: c.abilities,
          home,
          away: standardTeam('AWAY'),
          options: { playoff: false },
        }).plays)
          for (const f of p.result.penalties ?? []) {
            if (f.playerId && line.includes(f.playerId)) mine++;
            else if (f.playerId?.startsWith('HOME-')) others++;
          }
      return { mine, others };
    };
    const plain = count(standardTeam('HOME'));
    const prone = count(
      give(standardTeam('HOME'), Object.fromEntries(line.map((id) => [id, ['RED_PENALTY']]))),
    );
    assert.ok(prone.mine > plain.mine * 1.3, `${prone.mine} vs ${plain.mine}`);
    assert.ok(Math.abs(prone.others - plain.others) < Math.max(8, plain.others * 0.35));
  });
});
