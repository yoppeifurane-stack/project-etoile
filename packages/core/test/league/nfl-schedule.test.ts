/**
 * The 32-team schedule (ADR-004, docs/02 §5.2): the NFL formula and the weeks.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  initialPlaces,
  nflSchedule,
  scheduleLeague,
  seasonMatchups,
  SCHEDULE,
  type Matchup,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const league = scheduleLeague(c.league);
const place = initialPlaces(c.league);
const teams = c.league.teams.map((t) => t.id);
const divOf = new Map(c.league.teams.map((t) => [t.id, t.division]));
const confOf = (id: string) => divOf.get(id)!.slice(0, 3);
const key = (a: string, b: string) => [a, b].sort().join('-');

const perTeam = (ms: readonly Matchup[], f: (m: Matchup, t: string) => boolean) =>
  new Map(
    teams.map((t) => [t, ms.filter((m) => (m.home === t || m.away === t) && f(m, t)).length]),
  );

describe('matchups by the NFL formula (docs/02 §5.2)', () => {
  for (const year of [0, 1, 2, 3]) {
    const ms = seasonMatchups({ league, year, place });
    it(`year ${year}: 272 games, 17 per team, 8 or 9 at home, 6-4-4-2-1 by kind`, () => {
      assert.equal(ms.length, 272);
      for (const [, n] of perTeam(ms, () => true)) assert.equal(n, 17);
      for (const [, n] of perTeam(ms, (m, t) => m.home === t)) assert.ok(n === 8 || n === 9);
      const want = {
        DIVISION: 6,
        CONF_ROTATION: 4,
        INTER_ROTATION: 4,
        CONF_PLACE: 2,
        INTER_PLACE: 1,
      };
      for (const [kind, n] of Object.entries(want))
        for (const [t, k] of perTeam(ms, (m) => m.kind === kind))
          assert.equal(k, n, `${t} ${kind}`);
    });

    it(`year ${year}: division pairs twice (once each home); other pairs once; same place where it should`, () => {
      const seen = new Map<string, Matchup[]>();
      for (const m of ms)
        seen.set(key(m.home, m.away), [...(seen.get(key(m.home, m.away)) ?? []), m]);
      for (const [k, list] of seen) {
        if (list[0]!.kind === 'DIVISION') {
          assert.equal(list.length, 2, k);
          assert.notEqual(list[0]!.home, list[1]!.home);
        } else assert.equal(list.length, 1, k);
      }
      for (const m of ms) {
        const same = confOf(m.home) === confOf(m.away);
        assert.equal(same, m.kind === 'DIVISION' || m.kind.startsWith('CONF'), m.kind);
        if (m.kind.endsWith('PLACE')) assert.equal(place.get(m.home), place.get(m.away));
      }
    });
  }

  it('rotations: every division meets each conference division in 3 years, each other-conference division in 4', () => {
    const met = new Map<string, Set<string>>();
    for (let year = 0; year < 4; year++)
      for (const m of seasonMatchups({ league, year, place }))
        if (m.kind === 'CONF_ROTATION' || m.kind === 'INTER_ROTATION') {
          const a = divOf.get(m.home)!;
          const b = divOf.get(m.away)!;
          met.set(a, (met.get(a) ?? new Set()).add(b));
          met.set(b, (met.get(b) ?? new Set()).add(a));
        }
    for (const [d, others] of met) assert.equal(others.size, 3 + 4, d);
  });
});

describe('weeks (docs/02 §5.2)', () => {
  const s = nflSchedule({ league, year: 0, place, seed: 11n });
  const all = s.weeks.flat();

  it('18 weeks; every team once a week except its bye; all 272 games', () => {
    assert.equal(s.weeks.length, SCHEDULE.weeks);
    assert.equal(all.length, 272);
    for (const [w, games] of s.weeks.entries()) {
      const ids = games.flatMap((g) => [g.home, g.away]);
      assert.equal(new Set(ids).size, ids.length, `week ${w + 1}`);
      for (const t of teams)
        assert.equal(ids.includes(t), s.bye.get(t) !== w + 1, `${t} week ${w + 1}`);
    }
  });

  it('one bye each, in W6–W14, at most 4 teams a week', () => {
    assert.equal(s.bye.size, 32);
    const count = new Map<number, number>();
    for (const w of s.bye.values()) {
      assert.ok(w >= SCHEDULE.byeFirst && w <= SCHEDULE.byeLast, `${w}`);
      count.set(w, (count.get(w) ?? 0) + 1);
    }
    for (const n of count.values()) assert.ok(n <= SCHEDULE.byeMax);
  });

  it('the last week is all division games; a pair meets again 3 weeks later at the earliest', () => {
    assert.ok(s.weeks[SCHEDULE.weeks - 1]!.every((g) => g.kind === 'DIVISION'));
    const weeks = new Map<string, number[]>();
    for (const g of all)
      weeks.set(key(g.home, g.away), [...(weeks.get(key(g.home, g.away)) ?? []), g.week]);
    for (const [k, ws] of weeks) if (ws.length === 2) assert.ok(Math.abs(ws[0]! - ws[1]!) >= 3, k);
  });

  it('the same seed gives the same schedule; another seed another one', () => {
    assert.deepEqual(nflSchedule({ league, year: 0, place, seed: 11n }), s);
    assert.notDeepEqual(nflSchedule({ league, year: 0, place, seed: 12n }).weeks, s.weeks);
  });

  it('first-season places come from the roster levels', () => {
    const nyv = c.league.teams.find((t) => t.id === 'NYV')!;
    assert.equal(place.get('NYV'), 1, `NYV level ${nyv.roster.level}`);
    assert.equal([...place.values()].filter((p) => p === 1).length, 8);
  });
});
