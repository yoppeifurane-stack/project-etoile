/** T20-01: the night before a game (her line, filled with the opponent) and 「今日の鍵」 (the three cards). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { GameplanKeys, MatchdayLines } from '@etoile/content';
import { DEFAULT_DEFENSE_PLAN, type OffensePlan, type PlayerSnapshot, type TeamSnapshot } from '@etoile/engine';
import { eveLine, eveLinesFor, isGameEve } from '../src/stage/matchdayLines.ts';
import { applyKey, clubStrength, coachPlan, matchKeyOptions } from '../src/team/match-keys.ts';

const cell = (tag: string, r0: boolean) => ({ lines: [`${tag} 1 {opponent}`, `${tag} 2 {opponent}`, `${tag} 3`], romance0: r0 ? [`${tag}-r0 {opponent}`] : ('SAME' as const) });
const byStage = (p: string) => ({ FRIEND: cell(`${p}F`, false), CLOSE: cell(`${p}C`, false), BOND: cell(`${p}B`, true), LOVER: { lines: [`${p}L {opponent}`] } });
const m = {
  version: '1',
  description: '',
  stages: { CLOSE: 3, BOND: 4 },
  eve: Object.fromEntries(['LEADER', 'FIERY', 'COOL', 'EASYGOING', 'HARDWORKER', 'GENIUS', 'MOODMAKER', 'SENSITIVE'].map((p) => [p, byStage(p)])),
} as unknown as MatchdayLines;
const who = { key: 'naomi', personality: 'LEADER', level: 1, dating: false, romance: 2, fanService: 2 };

describe('the night before a game (T20-01)', () => {
  it('only the travel day’s night', () => {
    assert.equal(isGameEve('TRAVEL', 'NIGHT'), true);
    assert.equal(isGameEve('TRAVEL', 'DAY'), false);
    assert.equal(isGameEve('PRACTICE', 'NIGHT'), false);
    assert.equal(isGameEve('GAME', 'NIGHT'), false);
  });
  it('by personality and stage; romance 0 reads the friendship version; fan service under 2 holds at CLOSE', () => {
    assert.equal(eveLinesFor(m, who)[0], 'LEADERF 1 {opponent}');
    assert.equal(eveLinesFor(m, { ...who, personality: 'COOL', level: 3 })[0], 'COOLC 1 {opponent}');
    assert.deepEqual(eveLinesFor(m, { ...who, level: 4, dating: true }), ['LEADERL {opponent}']);
    assert.deepEqual(eveLinesFor(m, { ...who, level: 4, romance: 0 }), ['LEADERB-r0 {opponent}']);
    assert.equal(eveLinesFor(m, { ...who, level: 5, dating: true, fanService: 1 })[0], 'LEADERC 1 {opponent}');
  });
  it('the opponent’s name filled in; the same date the same line', () => {
    const a = eveLine(m, { ...who, level: 4, dating: true }, 'Regents', '2027-09-11');
    assert.equal(a, 'LEADERL Regents');
    const lines = new Set(Array.from({ length: 20 }, (_, i) => eveLine(m, who, 'Rooks', `2027-09-${String(i + 1).padStart(2, '0')}`)));
    assert.ok(lines.size > 1);
    assert.equal(eveLine(m, who, 'Rooks', '2027-09-05'), eveLine(m, who, 'Rooks', '2027-09-05'));
    for (const l of lines) assert.ok(!l!.includes('{'));
  });
});

const keys: GameplanKeys = {
  version: '1',
  description: '',
  passLeanFrom: 50,
  keys: [
    { id: 'RUN_PUSH', lean: 'RUN', offense: { passRatio: 38, deepShots: 'LOW' }, defense: {} },
    { id: 'PASS_ATTACK', lean: 'PASS', offense: { passRatio: 62, deepShots: 'HIGH' }, defense: {} },
    { id: 'DEFENSE_STOP', lean: 'DEFENSE', offense: {}, defense: { blitzRate: 0.35, coverageLean: 'MAN' } },
  ],
};
const offense: OffensePlan = { passRatio: 52, deepShots: 'STANDARD', aggression: 'STANDARD', featured: [], qbDiscretion: 'STANDARD', tempo: 'NORMAL' };
const plan = { plan: offense, defensePlan: DEFAULT_DEFENSE_PLAN };

describe('「今日の鍵」 (T20-01)', () => {
  it('a key replaces only the settings it names', () => {
    const k = applyKey(plan, keys.keys[2]!);
    assert.deepEqual(k.plan, offense);
    assert.equal(k.defensePlan.blitzRate, 0.35);
    assert.equal(k.defensePlan.coverageLean, 'MAN');
    assert.equal(k.defensePlan.shellLean, DEFAULT_DEFENSE_PLAN.shellLean);
  });
  it('the coach’s card is the plan with every recommendation applied', () => {
    const c = coachPlan(plan, [
      { id: 'RUN_VS_TWO_HIGH', plan: { passRatio: 44 } },
      { id: 'SINGLE_HIGH_VS_RUN', defensePlan: { shellLean: 'SINGLE_HIGH' } },
    ]);
    assert.equal(c.plan.passRatio, 44);
    assert.equal(c.defensePlan.shellLean, 'SINGLE_HIGH');
    assert.deepEqual(coachPlan(plan, []), plan);
  });
  it('three cards: the coach’s first, then the two leaning other ways', () => {
    assert.deepEqual(matchKeyOptions(plan, [], keys).map((o) => o.id), ['COACH', 'RUN_PUSH', 'DEFENSE_STOP']);
    const run = matchKeyOptions(plan, [{ id: 'RUN_VS_TWO_HIGH', plan: { passRatio: 44 } }], keys);
    assert.deepEqual(run.map((o) => [o.id, o.lean]), [['COACH', 'RUN'], ['PASS_ATTACK', 'PASS'], ['DEFENSE_STOP', 'DEFENSE']]);
    // The named keys start from the GM's own plan, not the coach's.
    assert.equal(run[2]!.plan.passRatio, 52);
  });
  it('the same input gives the same cards', () => {
    assert.deepEqual(matchKeyOptions(plan, [], keys), matchKeyOptions(plan, [], keys));
  });
});

describe('「こちらの強み」 (T20-01)', () => {
  const p = (id: string, position: string, v: number) => ({ id, position, v }) as unknown as PlayerSnapshot;
  const val = (x: PlayerSnapshot) => (x as unknown as { v: number }).v;
  it('the unit with the best mean of its best players', () => {
    const team = {
      players: [p('q', 'QB', 80), p('w1', 'WR', 82), p('w2', 'WR', 78), p('w3', 'WR', 40), p('t', 'TE', 76), p('r', 'RB', 60), ...['OT', 'OT', 'OG', 'OG', 'C'].map((x, i) => p(`o${i}`, x, 65)), ...Array.from({ length: 11 }, (_, i) => p(`d${i}`, 'CB', 70))],
    } as unknown as TeamSnapshot;
    const s = clubStrength(team, val);
    assert.deepEqual(s.units, { PASS: 79, RUN: 64, DEFENSE: 70 });
    assert.equal(s.best, 'PASS');
  });
});
