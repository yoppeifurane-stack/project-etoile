/**
 * The generated clubs (ADR-004, T2-18): content/league.json is what the generator makes, and the
 * clubs keep the rules (no NFL nickname, no clashing colours, each type three times, balanced
 * divisions and conferences).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  CLUB_TYPES,
  colorDistance,
  conferenceOf,
  divisionIds,
  loadContent,
  isRealNickname,
} from '../../packages/content/src/index.ts';
import { DRAWN_IN, GENERATED_DIVISIONS, generateClubs } from '../lib/league-gen.ts';
import { readContentDir } from '../lib/content-files.ts';

const root = new URL('../../', import.meta.url).pathname;
const league = loadContent(readContentDir(join(root, 'content'))).league;
const generated = league.teams.filter((t) => !t.main);

describe('generated clubs (ADR-004, T2-18)', () => {
  it('content/league.json holds exactly what the generator makes', () => {
    assert.deepEqual(generateClubs(league), generated);
  });

  it('24 clubs, no real team nickname on any club (T3-00), each type three times', () => {
    assert.equal(generated.length, 24);
    for (const t of league.teams) assert.ok(!isRealNickname(t.nickname), t.nickname);
    for (const p of CLUB_TYPES)
      assert.equal(generated.filter((t) => t.personality === p).length, 3, p);
  });

  it('no two clubs of a conference share a primary colour (in the divisions of the draw)', () => {
    // ADR-020 moved clubs after the draw (PCE now shares Soleil with MIL); the draw's rule holds.
    const drawnGen = new Map(
      Object.entries(GENERATED_DIVISIONS).flatMap(([d, cs]) => cs.map(([id]) => [id, d] as const)),
    );
    const drawn = (t: (typeof league.teams)[number]) =>
      DRAWN_IN[t.id] ?? drawnGen.get(t.id) ?? t.division;
    for (const a of league.teams)
      for (const b of generated)
        if (a.id !== b.id && conferenceOf(league, drawn(a)) === conferenceOf(league, drawn(b)))
          assert.ok(colorDistance(a.colors.primary, b.colors.primary) >= 20, `${a.id} ${b.id}`);
  });

  it('after the Paris move (ADR-020) no two clubs of a division share a primary colour', () => {
    for (const a of league.teams)
      for (const b of league.teams)
        if (a.id < b.id && a.division === b.division)
          assert.ok(colorDistance(a.colors.primary, b.colors.primary) >= 20, `${a.id} ${b.id}`);
    assert.equal(league.teams.find((t) => t.user)?.division, 'SOL_E');
  });

  it('division averages within 1.5 points, conference averages within 0.5', () => {
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const level = (f: (d: string) => boolean) =>
      mean(league.teams.filter((t) => f(t.division)).map((t) => t.roster.level));
    const divs = divisionIds(league).map((d) => level((x) => x === d));
    assert.ok(Math.max(...divs) - Math.min(...divs) <= 1.5, divs.join(' '));
    const [a, b] = league.conferences.map((c) => level((d) => conferenceOf(league, d) === c.id));
    assert.ok(Math.abs(a! - b!) <= 0.5, `${a} ${b}`);
  });

  it('another seed makes another league', () => {
    assert.notDeepEqual(generateClubs(league, 7n), generated);
  });
});
