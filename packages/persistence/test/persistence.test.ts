/**
 * Persistence (T3-02): migrations, the node:sqlite executor, and a new game written and read back
 * (docs/08, docs/07 §3.3).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { loadContent } from '@etoile/content';
import { appearanceOf, leagueRosterWithProfiles, startingChemistry } from '@etoile/core';
import { hash64, simulateMatch } from '@etoile/engine';
import {
  loadTeam,
  loadPlans,
  loadPracticePoints,
  planStatement,
  practicePointsStatement,
  migrate,
  MIGRATIONS,
  saveSummary,
  touchSave,
  playerIdOf,
  playerKey,
  SCHEMA_VERSION,
  schemaVersion,
  writeNewGame,
  leagueClubs,
  playerBios,
  saveDepth,
  savePlaybook,
  savePlan,
  saveMatchResult,
  loadMatchReport,
  loadLeagueRows,
  thinPlaysStatement,
  FULL_PLAY_SEASONS,
  loadPlan,
  seasonMatches,
  saveVisual,
  restoreVisual,
  clearVisual,
  visualHistory,
  clubArt,
  visualUnlocked,
  visualAssetsInUse,
  playerProfile,
  saveAppearance,
  visualSettings,
  saveVisualSettings,
  clubVisualSlots,
  type GeneratedRoster,
} from '../src/index.ts';
import { nodeSqliteExecutor } from '../src/node.ts';
import { readContentDir } from '../../../tools/lib/content-files.ts';

const c = loadContent(
  readContentDir(join(new URL('../../../', import.meta.url).pathname, 'content')),
);

describe('migrations (docs/08 §15)', () => {
  it('an empty save goes to the latest schema once; the tables are there', async () => {
    const db = nodeSqliteExecutor();
    assert.equal(await schemaVersion(db), 0);
    assert.deepEqual(
      await migrate(db),
      Array.from({ length: SCHEMA_VERSION }, (_, i) => i + 1),
    );
    assert.deepEqual(await migrate(db), []);
    assert.equal(await schemaVersion(db), SCHEMA_VERSION);
    const tables = (await db.query("SELECT name FROM sqlite_master WHERE type = 'table'")).map(
      (r) => r['name'],
    );
    for (const t of [
      'save_meta',
      'teams',
      'players',
      'player_attributes',
      'depth_charts',
      'match_plays',
      'match_drives',
      'match_player_stats',
    ])
      assert.ok(tables.includes(t), t);
    db.close();
  });

  it('0028 (T7-01): a knack level of an old save becomes points, the same level', async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 27));
    // No player rows in this bare save: the foreign key is turned off (outside a transaction).
    await db.query('PRAGMA foreign_keys = OFF');
    await db.execBatch([
      {
        sql: "INSERT INTO player_knacks (player_id, ability_id, level) VALUES (7, 'QB_POCKET', 3)",
      },
    ]);
    assert.deepEqual(await migrate(db, MIGRATIONS.slice(0, 28)), [28]);
    assert.deepEqual(
      await db.query('SELECT player_id, ability_id, points, level FROM player_knacks'),
      [{ player_id: 7, ability_id: 'QB_POCKET', points: 6, level: 3 }],
    );
    db.close();
  });

  it("0029 (T7-02): next season's dead money moves to the season of the release", async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 28));
    await db.query('PRAGMA foreign_keys = OFF');
    await db.execBatch([
      {
        sql: "INSERT INTO dead_cap (team_id, season_id, player_id, amount_m, reason) VALUES (1, 3, 9, 2.5, 'RELEASE')",
      },
      {
        sql: "INSERT INTO dead_cap (team_id, season_id, player_id, amount_m, reason) VALUES (1, 4, 9, 1.5, 'RELEASE_NEXT')",
      },
    ]);
    assert.deepEqual(await migrate(db, MIGRATIONS.slice(0, 29)), [29]);
    assert.deepEqual(await db.query('SELECT season_id, reason FROM dead_cap ORDER BY entry_id'), [
      { season_id: 3, reason: 'RELEASE' },
      { season_id: 3, reason: 'RELEASE_NEXT' },
    ]);
    db.close();
  });

  it('0030 (T12-04): a plan saved before has no unit (the coach), and the practice levels', async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 29));
    await db.query('PRAGMA foreign_keys = OFF');
    await db.execBatch([
      {
        sql: `INSERT INTO training_plans (team_id, season_id, turn_index, intensity, focus, unit_drills_json, auto)
              VALUES (1, 1, 5, 'HARD', 'OFFENSE', '["PASS_GAME"]', 0)`,
      },
    ]);
    assert.deepEqual(await migrate(db, MIGRATIONS.slice(0, 30)), [30]);
    assert.deepEqual([...(await loadPlans(db))], [[1, { intensity: 'HARD', unit: 'PASS_GAME', auto: true }]]);
    await db.execBatch([
      planStatement(1, 1, 6, { intensity: 'LIGHT', unit: 'KICKING', auto: false }),
      practicePointsStatement(1, 'KICKING', 4),
    ]);
    assert.deepEqual([...(await loadPlans(db))], [[1, { intensity: 'LIGHT', unit: 'KICKING', auto: false }]]);
    assert.deepEqual([...(await loadPracticePoints(db)).get(1)!], [['KICKING', 4]]);
    db.close();
  });

  it('0031 (ADR-018): the visits to the intimate spots', async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 30));
    assert.deepEqual(await migrate(db, MIGRATIONS.slice(0, 31)), [31]);
    await db.execBatch([{ sql: "INSERT INTO venue_visits (date, slot, player_id, venue, accepted) VALUES ('2027-10-05', 'NIGHT', 7, 'sauna', 1)" }]);
    const [r] = await db.query('SELECT venue, choice, photo_hash FROM venue_visits');
    assert.deepEqual({ ...r }, { venue: 'sauna', choice: null, photo_hash: null });
    db.close();
  });

  it('0032 (T15-03): locked scenes and letters; a waiting event keeps its place, not a letter', async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 31));
    await db.execBatch([{ sql: "INSERT INTO pending_event (id, event_id, trigger, cast_json, date, slot) VALUES (1, 'e1', 'TALK', '{}', '2027-10-05', 'NIGHT')" }]);
    assert.deepEqual(await migrate(db, MIGRATIONS.slice(0, 32)), [32]);
    const [p] = await db.query('SELECT event_id, letter FROM pending_event');
    assert.deepEqual({ ...p }, { event_id: 'e1', letter: 0 });
    await db.execBatch([{ sql: "INSERT INTO scene_letters (event_id, cast_json, date, slot, state) VALUES ('e2', '{}', '2027-10-05', 'DAY', 'LOCKED')" }]);
    await assert.rejects(db.execBatch([{ sql: "INSERT INTO scene_letters (event_id, cast_json, date, slot, state) VALUES ('e3', '{}', '2027-10-05', 'DAY', 'OPEN')" }]));
    db.close();
  });

  it('0033 (T15-04): messages and promises', async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 32));
    assert.deepEqual(await migrate(db, MIGRATIONS.slice(0, 33)), [33]);
    await db.execBatch([
      { sql: "INSERT INTO learning_messages (event_id, player_id, date, slot) VALUES ('m1', 5, '2027-10-05', 'DAY')" },
      { sql: "INSERT INTO promises (player_id, kind, target, made_date, expires) VALUES (5, 'VENUE', 'sauna', '2027-10-05', '2027-10-19')" },
    ]);
    const [m] = await db.query('SELECT reply, is_right FROM learning_messages');
    assert.deepEqual({ ...m }, { reply: null, is_right: null });
    await assert.rejects(db.execBatch([{ sql: "INSERT INTO promises (player_id, kind, target, made_date, expires) VALUES (5, 'TALK', 'x', '2027-10-05', '2027-10-19')" }]));
    db.close();
  });

  it('0034 (T15-08): the waiting event remembers a liked topic', async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 33));
    assert.deepEqual(await migrate(db, MIGRATIONS.slice(0, 34)), [34]);
    const cols = (await db.query('PRAGMA table_info(pending_event)')).map((r) => String(r['name']));
    assert.ok(cols.includes('liked'));
    db.close();
  });

  it('0035 (T15-09): a press conference once a game', async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 34));
    assert.deepEqual(await migrate(db, MIGRATIONS.slice(0, 35)), [35]);
    const cols = (await db.query('PRAGMA table_info(press_conferences)')).map((r) => String(r['name']));
    assert.deepEqual(cols, ['match_id', 'date', 'correct', 'popularity', 'skipped']);
    db.close();
  });

  it('0036 (T19-01): the season goals', async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 35));
    assert.deepEqual(await migrate(db, MIGRATIONS.slice(0, 36)), [36]);
    const cols = (await db.query('PRAGMA table_info(season_goals)')).map((r) => String(r['name']));
    assert.deepEqual(cols, ['year', 'tier', 'result', 'met_turn', 'playoffs', 'rewarded', 'shown']);
    db.close();
  });

  it('0037 (T19-02): the club chapters', async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 36));
    assert.deepEqual(await migrate(db, MIGRATIONS.slice(0, 37)), [37]);
    const cols = (await db.query('PRAGMA table_info(club_chapters)')).map((r) => String(r['name']));
    assert.deepEqual(cols, ['chapter', 'year', 'date', 'shown']);
    db.close();
  });

  it('0038 (T19-04): the short talk on the waiting event', async () => {
    const db = nodeSqliteExecutor();
    await migrate(db, MIGRATIONS.slice(0, 37));
    assert.deepEqual(await migrate(db), [38]);
    const cols = (await db.query('PRAGMA table_info(pending_event)')).map((r) => String(r['name']));
    assert.ok(cols.includes('short'));
    db.close();
  });

  it('a save newer than the build is refused', async () => {
    const db = nodeSqliteExecutor();
    await db.execBatch([{ sql: `PRAGMA user_version = ${SCHEMA_VERSION + 1}` }]);
    await assert.rejects(migrate(db), /newer than this build/);
    db.close();
  });
});

describe('node:sqlite executor', () => {
  it('a batch is all or none; foreign keys are on', async () => {
    const db = nodeSqliteExecutor();
    await db.execBatch([
      { sql: 'CREATE TABLE a (id INTEGER PRIMARY KEY)' },
      { sql: 'CREATE TABLE b (a INTEGER REFERENCES a(id))' },
    ]);
    await assert.rejects(
      db.execBatch([
        { sql: 'INSERT INTO a VALUES (1)' },
        { sql: 'INSERT INTO b VALUES (?)', params: [2] },
      ]),
    );
    assert.deepEqual(await db.query('SELECT COUNT(*) AS n FROM a'), [{ n: 0 }]);
    db.close();
  });
});

describe('a new game, written and read back (docs/02 §4.2, docs/08 §3–4)', async () => {
  const rosters = new Map<string, GeneratedRoster>();
  for (const t of c.league.teams) {
    const r = leagueRosterWithProfiles(t, hash64(7n, 'roster', t.id), c.positions, c);
    rosters.set(t.id, {
      ...r,
      team: { ...r.team, chemistry: startingChemistry(r.team, c.balance) },
    });
  }
  const db = nodeSqliteExecutor();
  await migrate(db);
  await writeNewGame(db, {
    content: c,
    year: 2027,
    masterSeed: 7n,
    userTeam: 'PCE',
    difficulty: 'NORMAL',
    rosters,
    now: '2026-12-03T00:00:00.000Z',
    schedule: [
      { week: 1, home: 'PCE', away: 'LAH', seed: 11n },
      { week: 2, home: 'NYR', away: 'PCE', seed: 12n },
    ],
  });

  it('32 clubs, 45 players each, the user club marked; the meta points at it', async () => {
    assert.deepEqual(await db.query('SELECT COUNT(*) AS n FROM teams'), [{ n: 32 }]);
    assert.deepEqual(await db.query('SELECT COUNT(*) AS n FROM players'), [{ n: 32 * 45 }]);
    assert.deepEqual(await db.query('SELECT abbr FROM teams WHERE is_user = 1'), [{ abbr: 'PCE' }]);
    const [meta] = await db.query(
      'SELECT m.turn_code, t.abbr, m.master_seed FROM save_meta m JOIN teams t ON t.team_id = m.user_team_id',
    );
    assert.deepEqual({ ...meta }, { turn_code: 'O7', abbr: 'PCE', master_seed: '7' });
  });

  it('a club comes back as the same TeamSnapshot (ids P<n>)', async () => {
    const orig = rosters.get('NYR')!.team;
    const back = await loadTeam(db, 'NYR', c);
    assert.equal(back.players.length, orig.players.length);
    const idOf = new Map(orig.players.map((p, i) => [p.id, back.players[i]!.id]));
    for (const [i, p] of orig.players.entries()) {
      const q = back.players[i]!;
      assert.equal(q.name, p.name);
      assert.equal(q.position, p.position);
      assert.deepEqual(q.attrs, p.attrs);
      assert.deepEqual(q.fit, p.fit);
      assert.deepEqual(q.abilities, p.abilities);
      assert.equal(q.condition, p.condition);
    }
    for (const [slot, ids] of Object.entries(orig.depth))
      assert.deepEqual(
        back.depth[slot as keyof typeof back.depth],
        ids!.map((id) => idOf.get(id)),
        slot,
      );
    assert.deepEqual(back.plan, orig.plan);
    assert.deepEqual(back.defensePlan, orig.defensePlan);
    const chem = Object.fromEntries(
      Object.entries(orig.chemistry!).map(([k, v]) => {
        const [a, b] = k.split('|').map((x) => idOf.get(x)!) as [string, string];
        return [a < b ? `${a}|${b}` : `${b}|${a}`, v];
      }),
    );
    assert.deepEqual(back.chemistry, chem);
    assert.equal(playerKey(playerIdOf(back.players[0]!.id)), back.players[0]!.id);
  });

  it('the loaded clubs play a match', async () => {
    const r = simulateMatch({
      seed: 1n,
      rules: c.rules,
      balance: c.balance,
      commentary: c.commentary,
      content: c.pack,
      epTable: c.epTable,
      abilityDefs: c.abilities,
      home: await loadTeam(db, 'PCE', c),
      away: await loadTeam(db, 'LAH', c),
      options: { playoff: false },
    });
    assert.ok(r.plays.length > 100);
    assert.ok(r.plays.some((p) => p.players.passer?.startsWith('P')));
  });

  it('the summary of the save (docs/06 §4.17); touch updates its time', async () => {
    assert.deepEqual(await saveSummary(db), {
      team: 'Paris Charles-de-Gaulle Étoile',
      abbr: 'PCE',
      year: 2027,
      turnCode: 'O7',
      difficulty: 'NORMAL',
      updatedAt: '2026-12-03T00:00:00.000Z',
      masterSeed: '7',
    });
    await touchSave(db, '2026-12-04T00:00:00.000Z');
    assert.equal((await saveSummary(db))!.updatedAt, '2026-12-04T00:00:00.000Z');
    const empty = nodeSqliteExecutor();
    await migrate(empty);
    assert.equal(await saveSummary(empty), null);
  });

  it('the clubs with their divisions, and the season games (T3-04)', async () => {
    const clubs = await leagueClubs(db);
    assert.equal(clubs.length, 32);
    assert.deepEqual(
      clubs.filter((x) => x.user).map((x) => [x.abbr, x.division, x.conference]),
      [['PCE', 'SOL_E', 'SOL']],
    );
    const games = await seasonMatches(db);
    assert.deepEqual(
      games.map((g) => [g.turnCode, g.home, g.away, g.status, g.seed]),
      [
        ['W1', 'PCE', 'LAH', 'SCHEDULED', '11'],
        ['W2', 'NYR', 'PCE', 'SCHEDULED', '12'],
      ],
    );
    assert.equal(games[0]!.homeScore, undefined);
  });

  it('player bios by engine id, with jersey numbers (T3-05)', async () => {
    const team = await loadTeam(db, 'PCE', c);
    const bios = await playerBios(db, 'PCE');
    assert.deepEqual(
      [...bios.keys()],
      team.players.map((p) => p.id),
    );
    const b = bios.get(team.players[0]!.id)!;
    assert.equal(`${b.firstName} ${b.lastName}`, team.players[0]!.name);
    assert.ok(b.birthYear > 1980 && b.birthYear < 2010);
    assert.ok(b.heightCm > 140);
    const nums = [...bios.values()].map((x) => x.jersey);
    assert.ok(nums.every((n) => n !== undefined && n >= 0 && n <= 99));
    assert.equal(new Set(nums).size, nums.length);
  });

  it('every player has an appearance; a missing row falls back to the seed (T3-11)', async () => {
    const bios = await playerBios(db, 'PCE');
    const [n] = await db.query('SELECT COUNT(*) AS n FROM player_appearance');
    const [m] = await db.query('SELECT COUNT(*) AS n FROM players');
    assert.equal(Number(n!['n']), Number(m!['n']));
    const [first] = [...bios.values()];
    const id = Number(first!.id.slice(1));
    const [row] = await db.query('SELECT position FROM players WHERE player_id = ?', [id]);
    const derived = appearanceOf({
      portraitSeed: first!.portraitSeed,
      region: first!.region,
      position: String(row!['position']),
      heightCm: first!.heightCm,
      weightKg: first!.weightKg,
    });
    assert.deepEqual(first!.appearance, derived);
    // An edited profile comes back as saved.
    await db.execBatch([
      { sql: "UPDATE player_appearance SET hair_color = 'PINK' WHERE player_id = ?", params: [id] },
    ]);
    assert.equal((await playerBios(db, 'PCE')).get(first!.id)!.appearance.hairColor, 'PINK');
    await db.execBatch([
      { sql: 'DELETE FROM player_appearance WHERE player_id = ?', params: [id] },
    ]);
    assert.deepEqual((await playerBios(db, 'PCE')).get(first!.id)!.appearance, derived);
  });

  it('imported pictures: versions, the active one, restore and back to generated (T3-12)', async () => {
    const [first, second] = [...(await playerBios(db, 'PCE')).keys()];
    const h1 = 'a'.repeat(64);
    const h2 = 'b'.repeat(64);
    assert.equal(await visualUnlocked(db, first!), false);
    assert.equal((await clubArt(db, 'PCE')).size, 0);
    const icon = { x: 0.3, y: 0.1, w: 0.4, h: 0.3 };
    await saveVisual(db, first!, [
      { slot: 'MAIN', hash: h1, crop: null, focal: [0.5, 0.25] },
      { slot: 'ICON', hash: h1, crop: icon },
    ]);
    assert.equal(await visualUnlocked(db, first!), true);
    assert.deepEqual((await clubArt(db, 'PCE')).get(first!), {
      ICON: { hash: h1, crop: icon },
      MAIN: { hash: h1, crop: null, focal: [0.5, 0.25] },
    });
    await saveVisual(db, first!, [{ slot: 'ICON', hash: h2, crop: null }]);
    const hist = await visualHistory(db, first!);
    assert.deepEqual(
      hist.map((v) => [v.slot, v.version, v.active, v.hash[0]]),
      [
        ['ICON', 2, true, 'b'],
        ['ICON', 1, false, 'a'],
        ['MAIN', 1, true, 'a'],
      ],
    );
    await restoreVisual(db, first!, 'ICON', 1);
    assert.equal((await clubArt(db, 'PCE')).get(first!)!.ICON!.hash, h1);
    await assert.rejects(restoreVisual(db, first!, 'ICON', 9));
    await assert.rejects(saveVisual(db, second!, [{ slot: 'ICON', hash: 'x', crop: null }]));
    assert.deepEqual(await visualAssetsInUse(db), [h1, h2]);
    await clearVisual(db, first!);
    assert.equal((await clubArt(db, 'PCE')).size, 0);
    assert.equal((await visualHistory(db, first!)).length, 3);
    assert.equal(await visualUnlocked(db, first!), true);
  });

  it('appearance edits, visual settings and the status rows (T3-13)', async () => {
    const [first] = [...(await playerBios(db, 'PCE')).keys()];
    const prof = await playerProfile(db, first!);
    assert.equal(prof.memo, '');
    assert.ok(prof.personality.length > 0);
    const edited = {
      ...prof.appearance,
      hairStyle: 'BOB' as const,
      features: ['FRECKLES' as const],
    };
    await saveAppearance(db, first!, edited, ' 左目の下にほくろ ');
    const back = await playerProfile(db, first!);
    assert.deepEqual(back.appearance, { ...edited, hairLength: 'MEDIUM' });
    assert.equal(back.memo, '左目の下にほくろ');
    assert.equal((await playerBios(db, 'PCE')).get(first!)!.appearance.hairStyle, 'BOB');
    await assert.rejects(
      saveAppearance(db, first!, { ...edited, skinTone: 11 }, ''),
      /not an appearance/,
    );
    assert.deepEqual(await visualSettings(db), { teamStyle: '', uniformNote: '' });
    await saveVisualSettings(db, { teamStyle: 'anime style', uniformNote: '' });
    assert.equal((await visualSettings(db)).teamStyle, 'anime style');
    const h = 'c'.repeat(64);
    await saveVisual(db, first!, [
      { slot: 'STAND', hash: h, crop: null },
      { slot: 'STAND', variant: 'SMILE', hash: h, crop: null },
    ]);
    assert.deepEqual(
      (await clubVisualSlots(db, 'PCE')).get(first!)!.map((s) => `${s.slot}:${s.variant}`),
      ['STAND:', 'STAND:SMILE'],
    );
  });

  it('a saved depth chart comes back in order (T3-06)', async () => {
    const team = await loadTeam(db, 'PCE', c);
    const qbs = team.depth.QB!;
    const swapped = { ...team.depth, QB: [...qbs].reverse() };
    await saveDepth(db, 'PCE', swapped);
    assert.deepEqual((await loadTeam(db, 'PCE', c)).depth, swapped);
    await saveDepth(db, 'PCE', team.depth);
    await assert.rejects(saveDepth(db, 'PCE', { QB: ['bad'] }), /not a player id/);
  });

  it('a saved playbook comes back on the team (T3-07)', async () => {
    assert.equal((await loadTeam(db, 'PCE', c)).playbook, undefined);
    await savePlaybook(db, 'PCE', 'offense', {
      SG_MESH: { enabled: false, weight: 3 },
      SG_IZ: { enabled: true, weight: 5 },
    });
    await savePlaybook(db, 'PCE', 'defense', { NICKEL_C3: { enabled: true, weight: 1 } });
    assert.deepEqual((await loadTeam(db, 'PCE', c)).playbook, {
      offense: { SG_IZ: { enabled: true, weight: 5 }, SG_MESH: { enabled: false, weight: 3 } },
      defense: { NICKEL_C3: { enabled: true, weight: 1 } },
    });
    await assert.rejects(
      savePlaybook(db, 'PCE', 'offense', { X: { enabled: true, weight: 9 } }),
      /weight/,
    );
    await savePlaybook(db, 'PCE', 'offense', {});
    await savePlaybook(db, 'PCE', 'defense', {});
    assert.equal((await loadTeam(db, 'PCE', c)).playbook, undefined);
  });

  it('the standing plan and a plan for one opponent (T3-08b)', async () => {
    const before = await loadTeam(db, 'PCE', c);
    const plan = { ...before.plan!, passRatio: 62, featured: [] };
    const defensePlan = { ...before.defensePlan!, blitzRate: 0.35, qbSpy: before.players[0]!.id };
    await savePlan(db, 'PCE', {
      plan,
      defensePlan,
      rotation: { offense: 'STARS', defense: 'ROTATE' },
    });
    const after = await loadTeam(db, 'PCE', c);
    assert.equal(after.plan!.passRatio, 62);
    assert.equal(after.defensePlan!.qbSpy, before.players[0]!.id);
    assert.deepEqual(after.rotation, { offense: 'STARS', defense: 'ROTATE' });
    await savePlan(db, 'PCE', { plan: { ...plan, passRatio: 40 } }, 'NYR');
    assert.equal((await loadTeam(db, 'PCE', c, { opponent: 'NYR' })).plan!.passRatio, 40);
    assert.equal((await loadTeam(db, 'PCE', c, { opponent: 'LAH' })).plan!.passRatio, 62);
    assert.equal((await loadTeam(db, 'PCE', c)).plan!.passRatio, 62);
    assert.equal((await loadPlan(db, 'PCE', 'NYR')).forOpponent, true);
    assert.equal((await loadPlan(db, 'PCE', 'LAH')).forOpponent, false);
    await assert.rejects(savePlan(db, 'PCE', { plan: { ...plan, passRatio: 80 } }), /passRatio/);
    await assert.rejects(
      savePlan(db, 'PCE', { defensePlan: { ...defensePlan, blitzRate: 0.3 } }),
      /blitzRate/,
    );
    await savePlan(db, 'PCE', { plan: before.plan!, defensePlan: before.defensePlan! });
  });

  it('a played game: score, FINAL, statistics, drives and plays (T3-09c, T3-10)', async () => {
    const [g] = await seasonMatches(db);
    const r = simulateMatch({
      seed: BigInt(g!.seed),
      rules: c.rules,
      balance: c.balance,
      commentary: c.commentary,
      content: c.pack,
      epTable: c.epTable,
      abilityDefs: c.abilities,
      home: await loadTeam(db, g!.home, c),
      away: await loadTeam(db, g!.away, c),
      options: { playoff: false },
    });
    assert.equal(await loadMatchReport(db, g!.id), null);
    await saveMatchResult(db, g!.id, r, c, { plays: true });
    const [after] = await seasonMatches(db);
    assert.equal(after!.status, 'FINAL');
    assert.equal(after!.homeScore, r.finalScore.home);
    assert.equal(after!.awayScore, r.finalScore.away);
    const [n] = await db.query(
      'SELECT COUNT(*) AS n, SUM(is_key) AS k FROM match_plays WHERE match_id = ?',
      [g!.id],
    );
    assert.equal(Number(n!['n']), r.plays.length);
    assert.equal(Number(n!['k']), r.plays.filter((p) => p.isKeyPlay).length);
    await assert.rejects(saveMatchResult(db, g!.id, r, c), /FINAL/);
    // Read back for the result screen.
    const rep = (await loadMatchReport(db, g!.id))!;
    assert.equal(rep.homeScore, r.finalScore.home);
    assert.equal(rep.teams.HOME.points, r.stats.teams.HOME.points);
    assert.equal(rep.teams.AWAY.totalYards, r.stats.teams.AWAY.totalYards);
    assert.equal(rep.plays.length, r.plays.length);
    assert.deepEqual(rep.plays.at(-1)!.score, r.plays.at(-1)!.score);
    assert.equal(rep.plays[5]!.kind, r.plays[5]!.kind);
    assert.ok(rep.drives.length > 10);
    // Every passer's yards come back.
    for (const [id, s] of Object.entries(r.stats.players))
      if (s.passing.att > 0)
        assert.equal(rep.players.find((p) => p.id === id)!.stats.pass_yds, s.passing.yards);
    assert.ok(rep.players.some((p) => p.stats.snaps_off > 0 && p.side === 'HOME'));
    assert.ok(rep.players.some((p) => p.stats.snaps_def > 0 && p.side === 'HOME'));
    // The detail is kept compact (T7-02): the abilities as they fired, the numbers rounded.
    const withAbility = r.plays.findIndex((p) => p.abilities.length > 0);
    assert.ok(withAbility >= 0);
    assert.deepEqual(rep.plays[withAbility]!.abilities, r.plays[withAbility]!.abilities);
    for (const [k, v] of Object.entries(r.plays[withAbility]!.probabilities))
      assert.ok(Math.abs(rep.plays[withAbility]!.probabilities[k]! - v) <= 0.00005, k);
    // Three seasons on, the plays that are not key plays lose the detail, not the row (docs/08 §13.3).
    await db.execBatch([thinPlaysStatement(1 + FULL_PLAY_SEASONS)]);
    const thin = (await loadMatchReport(db, g!.id))!;
    assert.equal(thin.plays.length, r.plays.length);
    for (const [i, p] of thin.plays.entries()) {
      assert.equal(p.text, r.plays[i]!.text);
      if (p.key) assert.deepEqual(p.abilities, r.plays[i]!.abilities);
      else assert.deepEqual([p.abilities, p.keyFactors, p.probabilities], [[], [], {}]);
    }
  });

  it('a club from the rows of the whole league is the same club (T7-02)', async () => {
    const league = await loadLeagueRows(db);
    for (const abbr of ['PCE', 'NYR']) {
      assert.deepEqual(await loadTeam(db, abbr, c, { league }), await loadTeam(db, abbr, c));
      assert.deepEqual(
        await loadTeam(db, abbr, c, { league, available: true, opponent: 'BOS' }),
        await loadTeam(db, abbr, c, { available: true, opponent: 'BOS' }),
      );
    }
  });
});

describe('a save from before the Paris move (ADR-020) still opens with the new content', async () => {
  // The old league: the user's club LVE in Lune West, Chicago in Soleil East, Oklahoma City in Lune East.
  const OLD: Record<string, Partial<(typeof c.league.teams)[number]>> = {
    PCE: { id: 'LVE', name: 'Las Vegas Étoiles', city: 'Las Vegas', nickname: 'Étoiles', division: 'LUN_W' },
    CHI: { division: 'SOL_E' },
    OKC: { division: 'LUN_E' },
  };
  const oldTeams = c.league.teams.map((t) => ({ ...t, ...OLD[t.id] }));
  const old = { ...c, league: { ...c.league, teams: oldTeams } };
  const rosters = new Map<string, GeneratedRoster>();
  for (const t of oldTeams) {
    const r = leagueRosterWithProfiles(t, hash64(9n, 'roster', t.id), c.positions, c);
    rosters.set(t.id, { ...r, team: { ...r.team, chemistry: startingChemistry(r.team, c.balance) } });
  }
  const db = nodeSqliteExecutor();
  await migrate(db);
  await writeNewGame(db, {
    content: old,
    year: 2027,
    masterSeed: 9n,
    userTeam: 'LVE',
    difficulty: 'NORMAL',
    rosters,
    now: '2026-12-03T00:00:00.000Z',
    schedule: [{ week: 1, home: 'LVE', away: 'LAH', seed: 11n }],
  });

  it('the club stays in Las Vegas (Lune West) and its team loads with the current content', async () => {
    const clubs = await leagueClubs(db);
    const user = clubs.find((x) => x.user)!;
    assert.deepEqual([user.abbr, user.city, user.division], ['LVE', 'Las Vegas', 'LUN_W']);
    assert.equal(clubs.find((x) => x.abbr === 'CHI')!.division, 'SOL_E');
    assert.equal((await loadTeam(db, 'LVE', c)).players.length, 45);
    assert.ok((await saveSummary(db)) !== null);
  });
});
