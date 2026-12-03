/** A new game's league (docs/02 §4.2, §14; T3-03). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newGameLeague, USER_LEVEL_SHIFT, validNickname } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const base = newGameLeague({ content: c, masterSeed: 5n, difficulty: 'NORMAL' });

describe('new game league (T3-03)', () => {
  it('32 rosters with chemistry; the user club is the Las Vegas slot', () => {
    assert.equal(base.rosters.size, 32);
    assert.equal(base.userTeam, 'LVE');
    for (const r of base.rosters.values()) {
      assert.equal(r.team.players.length, 45);
      assert.equal(r.profiles.size, 45);
      assert.ok(Object.keys(r.team.chemistry ?? {}).length > 0);
    }
  });

  it('the difficulty moves only the user club’s level', () => {
    const rookie = newGameLeague({ content: c, masterSeed: 5n, difficulty: 'ROOKIE' });
    const legend = newGameLeague({ content: c, masterSeed: 5n, difficulty: 'LEGEND' });
    const lv = (g: typeof base) => g.league.teams.find((t) => t.id === 'LVE')!.roster.level;
    assert.equal(lv(rookie) - lv(base), USER_LEVEL_SHIFT.ROOKIE);
    assert.equal(lv(legend) - lv(base), USER_LEVEL_SHIFT.LEGEND);
    assert.deepEqual(rookie.rosters.get('NYR'), base.rosters.get('NYR'));
    assert.notDeepEqual(
      rookie.rosters.get('LVE')!.team.players,
      base.rosters.get('LVE')!.team.players,
    );
  });

  it('a nickname renames the user club (the city stays); bad ones are refused', () => {
    const g = newGameLeague({
      content: c,
      masterSeed: 5n,
      difficulty: 'NORMAL',
      nickname: ' Comètes ',
    });
    const t = g.league.teams.find((x) => x.id === 'LVE')!;
    assert.equal(t.name, 'Las Vegas Comètes');
    assert.equal(t.nickname, 'Comètes');
    assert.ok(validNickname('Stars of Nevada'));
    assert.ok(!validNickname(''));
    assert.ok(!validNickname('<script>'));
    assert.throws(() =>
      newGameLeague({ content: c, masterSeed: 5n, difficulty: 'NORMAL', nickname: '' }),
    );
  });

  it('the same seed gives the same league', () => {
    assert.deepEqual(
      newGameLeague({ content: c, masterSeed: 5n, difficulty: 'NORMAL' }).rosters,
      base.rosters,
    );
  });

  it('the first season: 17 games per club in 18 weeks, one bye, seeded per game (T3-04)', () => {
    const games = base.schedule;
    assert.equal(games.length, 272);
    for (const t of c.league.teams) {
      const mine = games.filter((g) => g.home === t.id || g.away === t.id);
      assert.equal(mine.length, 17, t.id);
      assert.equal(new Set(mine.map((g) => g.week)).size, 17, t.id);
    }
    assert.equal(new Set(games.map((g) => g.seed)).size, 272);
    assert.ok(games.every((g) => g.week >= 1 && g.week <= 18));
  });

  it('a seed whose schedule needed more than 200 draws starts too (T3-09b)', () => {
    const g = newGameLeague({ content: c, masterSeed: 443477n, difficulty: 'NORMAL' });
    assert.equal(g.schedule.length, 272);
  });
});
