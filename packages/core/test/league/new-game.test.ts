/** A new game's league (docs/02 §4.2, §14; T3-03). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newGameLeague, ovr, validNickname } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const base = newGameLeague({ content: c, masterSeed: 5n, difficulty: 'NORMAL' });

describe('new game league (T3-03)', () => {
  it('32 rosters with chemistry; the user club is the Paris slot (ADR-020)', () => {
    assert.equal(base.rosters.size, 32);
    assert.equal(base.userTeam, 'PCE');
    // 31 AI clubs + the departed club's 45 players dispersed + the user's 45 new ones (ADR-010).
    const total = [...base.rosters.values()].reduce((s, r) => s + r.team.players.length, 0);
    assert.equal(total, 31 * 45 + 45 + 45);
    assert.equal(base.rosters.get('PCE')!.team.players.length, 45);
    for (const r of base.rosters.values()) {
      assert.equal(r.profiles.size, r.team.players.length);
      assert.ok(Object.keys(r.team.chemistry ?? {}).length > 0);
    }
  });

  it('the expansion club (ADR-008, ADR-010): the main sixteen and new players, all 20, raw, with very high potential', () => {
    const e = base.expansion;
    assert.equal(e.characters.size, 16);
    // 16 mains + 29 new players (ADR-011, T7-25); each new main holds her own ability.
    assert.equal(base.rosters.get('PCE')!.team.players.length, 45);
    for (const ch of c.characters.filter((x) => x.ability)) {
      const p = base.rosters.get('PCE')!.team.players.find((x) => x.id === e.characters.get(ch.id))!;
      assert.ok(p.abilities.includes(ch.ability!), ch.id);
    }
    const lve = base.rosters.get('PCE')!;
    const eva = lve.team.players.find((p) => p.id === e.characters.get('eva'));
    assert.equal(eva?.name, 'Eva Carlisle');
    // Sunny and Isabela start at OLB (T7-25).
    const olbs = lve.team.players.filter((p) => p.position === 'OLB').sort((a, b) => ovr(b, c.ratings) - ovr(a, c.ratings));
    assert.deepEqual(new Set(olbs.slice(0, 2).map((p) => p.id)), new Set([e.characters.get('sunny'), e.characters.get('isabela')]));
    for (const p of lve.team.players) {
      const prof = lve.profiles.get(p.id)!;
      assert.equal(prof.age, 20, p.id);
      assert.ok(prof.potential === 'S' || prof.potential === 'A', `${p.id} ${prof.potential}`);
      assert.ok(ovr(p, c.ratings) <= c.expansion.start.max + 3, `${p.id} ${ovr(p, c.ratings)}`);
    }
    assert.equal(lve.profiles.get(eva!.id)!.potential, 'S');
    // Far under every AI club; nobody comes from them.
    assert.ok(e.tsi.user < e.tsi.aiMin - 5, JSON.stringify(e.tsi));
    const aiIds = new Set([...base.rosters].filter(([id]) => id !== 'PCE').flatMap(([, r]) => r.team.players.map((p) => p.id)));
    assert.ok(lve.team.players.every((p) => !aiIds.has(p.id)));
    assert.equal(e.dispersal.length, 45);
  });

  it('the difficulty sets the starting level: Rookie > Normal > Veteran > Legend', () => {
    const tsi = (d: 'ROOKIE' | 'NORMAL' | 'VETERAN' | 'LEGEND') => newGameLeague({ content: c, masterSeed: 5n, difficulty: d }).expansion.tsi;
    const [r, n, v, l] = [tsi('ROOKIE'), tsi('NORMAL'), tsi('VETERAN'), tsi('LEGEND')];
    assert.ok(r.user > n.user && n.user > v.user && v.user > l.user, JSON.stringify([r, n, v, l]));
  });

  it('a nickname renames the user club (the city stays); bad ones are refused', () => {
    const g = newGameLeague({
      content: c,
      masterSeed: 5n,
      difficulty: 'NORMAL',
      nickname: ' Comètes ',
    });
    const t = g.league.teams.find((x) => x.id === 'PCE')!;
    assert.equal(t.name, 'Paris Comètes');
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
