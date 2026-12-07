/**
 * T5-08: learning points used in the game — the two phases across learning.db and the save, the
 * effects, the limits on targets (no weekly limit since T12-19), and the refund of a refused use.
 * @see docs/02 §10.6, docs/08 §11.1
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { loadTeam, migrateLearning, walletBalances } from '@etoile/persistence';
import { content } from './content.ts';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { usesApi } from '../learning/uses.ts';
import { runJob } from './jobs.ts';
import type { AdvanceData, GrowthUp, LearningSpendJob, LearningUsesData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

async function setup(points: number) {
  const store = browserSaveStore(await sqlJs);
  const db = store.executor;
  const learn = store.learning!;
  await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' }, db);
  await migrateLearning(learn);
  await learn.execBatch([{ sql: `UPDATE wallet SET balance = ? WHERE point_type = 'PT'`, params: [points] }]);
  const api = usesApi(learn, db, {
    uses: async () => ((await runJob({ kind: 'learningUses' }, db)) as { data: LearningUsesData }).data,
    spend: async (job: LearningSpendJob) => (await runJob(job, db)) as unknown as { ok: boolean; reason?: string; growth?: GrowthUp },
  });
  return { db, learn, api };
}

describe('learning point uses (T5-08)', () => {
  it('special training: +150 exp to each skill of the group; the wallet and both records', async () => {
    const { db, learn, api } = await setup(100);
    const data = await api.load();
    expect(data.menus).toContain('ACCURACY');
    const qb = data.players.find((p) => p.position === 'QB')!;
    // her card (T12-19): the OVR and its rank, the face; each skill's room to the cap
    expect(qb.ovr).toBeGreaterThan(0);
    expect(qb.ovrRank).toMatch(/^[SABCDEFG]$/);
    expect(qb.portrait.seed).toBeGreaterThan(0);
    expect(data.club.colors.primary).toMatch(/^#/);
    expect(Object.values(data.training.players[qb.id]!).every((x) => x.room >= 0)).toBe(true);
    expect(Object.values(data.training.players[qb.id]!).some((x) => x.room > 0)).toBe(true);
    const before = await db.query('SELECT exp_json FROM player_attribute_exp WHERE player_id = ?', [qb.id]);
    const exp0 = before[0] ? (JSON.parse(String(before[0]['exp_json'])) as Record<string, number>) : {};
    const [a0] = await db.query('SELECT SAC, MAC, DAC FROM player_attributes WHERE player_id = ?', [qb.id]);
    // T12-05: the experience turns into attributes on the spot, and the rise comes back
    const grown: GrowthUp[] = [];
    expect(await api.spend('SPECIAL_TRAINING', { playerId: qb.id, menu: 'ACCURACY' }, (g) => grown.push(g))).toBe('OK');
    const [after] = await db.query('SELECT exp_json FROM player_attribute_exp WHERE player_id = ?', [qb.id]);
    const [a1] = await db.query('SELECT SAC, MAC, DAC FROM player_attributes WHERE player_id = ?', [qb.id]);
    const exp1 = JSON.parse(String(after!['exp_json'])) as Record<string, number>;
    for (const a of ['SAC', 'MAC', 'DAC']) {
      const rose = Number(a1![a]) > Number(a0![a]);
      if (!rose) expect(exp1[a]! - (exp0[a] ?? 0)).toBeCloseTo(150, 6);
      expect(grown.flatMap((g) => g.ups.map((u) => u.key)).includes(a)).toBe(rose);
    }
    for (const u of grown.flatMap((g) => g.ups).filter((x) => ['SAC', 'MAC', 'DAC'].includes(x.key))) expect(u).toMatchObject({ trained: true, to: Number(a1![u.key]), from: Number(a0![u.key]) });
    expect((await walletBalances(learn)).PT).toBe(70);
    expect(await learn.query(`SELECT status FROM wallet_ledger WHERE reason = 'SPEND'`)).toEqual([{ status: 'CONFIRMED' }]);
    expect(await db.query('SELECT action, status, amount FROM learning_spends')).toEqual([{ action: 'SPECIAL_TRAINING', status: 'APPLIED', amount: 30 }]);
    const again = await api.load();
    expect(await db.query('SELECT point_type FROM learning_spends')).toEqual([{ point_type: 'PT' }]);
    // the preview (T10-07): the skills' experience after the use, their values and the next costs
    expect(again.training.exp).toBe(150);
    expect(again.training.menus['ACCURACY']).toEqual(content().development.practice.menus.ACCURACY);
    const sac = again.training.players[qb.id]!['SAC']!;
    expect(sac.exp).toBe(Math.round(exp1['SAC']! * 100) / 100);
  }, 60_000);

  it('special training with the experience nearly full: it rises on the spot (T12-05)', async () => {
    const { db, api } = await setup(100);
    const data = await api.load();
    const qb = data.players.find((p) => p.position === 'QB')!;
    const [r] = await db.query('SELECT exp_json FROM player_attribute_exp WHERE player_id = ?', [qb.id]);
    const exp = r ? (JSON.parse(String(r['exp_json'])) as Record<string, number>) : {};
    const sac = data.training.players[qb.id]!['SAC']!;
    exp['SAC'] = Math.max(0, sac.costs[0]! - 100);
    await db.execBatch([{ sql: `INSERT INTO player_attribute_exp (player_id, exp_json) VALUES (?, ?) ON CONFLICT (player_id) DO UPDATE SET exp_json = excluded.exp_json`, params: [qb.id, JSON.stringify(exp)] }]);
    const [a0] = await db.query('SELECT SAC FROM player_attributes WHERE player_id = ?', [qb.id]);
    const grown: GrowthUp[] = [];
    expect(await api.spend('SPECIAL_TRAINING', { playerId: qb.id, menu: 'ACCURACY' }, (g) => grown.push(g))).toBe('OK');
    const [a1] = await db.query('SELECT SAC FROM player_attributes WHERE player_id = ?', [qb.id]);
    expect(Number(a1!['SAC'])).toBe(Number(a0!['SAC']) + 1);
    expect(grown[0]!.ups.find((u) => u.key === 'SAC')).toMatchObject({ from: Number(a0!['SAC']), to: Number(a0!['SAC']) + 1, trained: true });
    expect(sac.costs).toHaveLength(3);
    expect(sac.costs[1]!).toBeGreaterThanOrEqual(sac.costs[0]!);
    expect(sac.rank).toMatch(/^[SABCDEFG]$/);
  }, 60_000);

  it('no weekly limit (T12-19): chemistry +5 and familiarity +4, again and again, to 100', async () => {
    const { db, learn, api } = await setup(200);
    const data = await api.load();
    const unit = data.chemistry.find((c) => c.kind === 'OL')!;
    expect(await api.spend('CHEMISTRY', { kind: 'OL' })).toBe('OK');
    expect((await api.load()).chemistry.find((c) => c.kind === 'OL')!.value).toBeGreaterThan(unit.value + 4);
    expect(await api.spend('FAMILIARITY', { side: 'DEF' })).toBe('OK');
    expect((await api.load()).familiarity.DEF).toBe(Math.min(100, data.familiarity.DEF + 4));
    expect(await api.spend('FAMILIARITY', { side: 'DEF' })).toBe('OK');
    expect((await api.load()).familiarity.DEF).toBe(Math.min(100, data.familiarity.DEF + 8));
    expect((await walletBalances(learn)).PT).toBe(200 - 40 - 50 - 50);
    expect(await learn.query(`SELECT status FROM wallet_ledger WHERE reason = 'SPEND' ORDER BY entry_id`)).toEqual([
      { status: 'CONFIRMED' },
      { status: 'CONFIRMED' },
      { status: 'CONFIRMED' },
    ]);
    expect((await db.query('SELECT COUNT(*) AS n FROM learning_spends'))[0]).toEqual({ n: 3 });
    // the cap of 100 stays: familiarity at 100 is not a target (refused and refunded)
    await db.execBatch([{ sql: 'UPDATE teams SET scheme_fam_off = 100 WHERE is_user = 1' }]);
    expect(await api.spend('FAMILIARITY', { side: 'OFF' })).toBe('BAD_TARGET');
    expect((await walletBalances(learn)).PT).toBe(200 - 40 - 50 - 50);
  }, 60_000);

  it('a fan event; staff training once a season; a bad target and a short wallet cost nothing', async () => {
    const { learn, api } = await setup(300);
    const data = await api.load();
    expect(await api.spend('FAN_EVENT', {})).toBe('OK');
    expect((await api.load()).popularity).toBe(Math.min(100, data.popularity + 3));
    expect(await api.spend('SCOUT_FOCUS', { playerIds: [999_999] })).toBe('BAD_TARGET');
    const coach = data.staff[0]!;
    const rating = Object.keys(coach.ratings).find((r) => coach.ratings[r]! < 100)!;
    expect(await api.spend('STAFF_TRAINING', { staffId: coach.id, rating })).toBe('OK');
    expect((await api.load()).staff.find((s) => s.id === coach.id)!.trained).toBe(true);
    expect((await walletBalances(learn)).PT).toBe(300 - 60 - 120);
    expect(await api.spend('STAFF_TRAINING', { staffId: coach.id, rating })).toBe('ALREADY_TRAINED');
    expect((await walletBalances(learn)).PT).toBe(300 - 60 - 120);
    expect(await api.spend('FAN_EVENT', {})).toBe('OK');
    await learn.execBatch([{ sql: `UPDATE wallet SET balance = 10 WHERE point_type = 'PT'` }]);
    expect(await api.spend('SPECIAL_TRAINING', { playerId: data.players[0]!.id, menu: 'SPEED' })).toBe('SHORT');
  }, 60_000);

  it('coach teaching (T5-09): a programme, then the taught ability held as inherited (ID~ for the engine)', async () => {
    const { db, api } = await setup(500);
    await api.load(); // makes the staff
    const [club] = await db.query('SELECT team_id, abbr FROM teams WHERE is_user = 1');
    const tid = Number(club!['team_id']);
    const [coach] = await db.query(`SELECT staff_id FROM staff WHERE team_id = ? AND role = 'OC'`, [tid]);
    const [qb] = await db.query(`SELECT player_id FROM players WHERE team_id = ? AND position = 'QB' AND status = 'ACTIVE' ORDER BY player_id LIMIT 1`, [tid]);
    const qbId = Number(qb!['player_id']);
    const held = (await db.query('SELECT ability_id FROM player_abilities WHERE player_id = ?', [qbId])).map((r) => String(r['ability_id']));
    const ability = ['QB_CANNON', 'QB_DUAL_THREAT', 'QB_ESCAPE'].find((a) => !held.includes(a))!;
    await db.execBatch([
      { sql: 'UPDATE staff SET teachable_json = ? WHERE staff_id = ?', params: [JSON.stringify([{ id: ability, rarity: 'UNCOMMON' }, { id: 'QB_MAESTRO', rarity: 'ELITE' }]), Number(coach!['staff_id'])] },
      // Under the positive abilities' limit.
      { sql: `DELETE FROM player_abilities WHERE player_id = ? AND slot > 2`, params: [qbId] },
    ]);
    const data = await api.load();
    // An OC teaches U–R only: the Elite version is the head coach's.
    expect(data.teaching.map((o) => o.abilityId)).toEqual([ability]);
    const to = data.teaching[0]!.players.find((p) => p.id === qbId)!;
    expect(to.chance).toBeGreaterThanOrEqual(0.4);
    expect(to.chance).toBeLessThanOrEqual(0.7);
    expect(await api.spend('COACH_TEACHING', { staffId: Number(coach!['staff_id']), abilityId: 'QB_MAESTRO', playerId: qbId })).toBe('BAD_TARGET');
    expect(await api.spend('COACH_TEACHING', { staffId: Number(coach!['staff_id']), abilityId: ability, playerId: qbId })).toBe('OK');
    const after = await api.load();
    expect(after.programs).toHaveLength(1);
    expect(after.programs[0]!.weeksLeft).toBe(4);
    // The coach and the player are busy until it ends.
    expect(after.teaching).toEqual([]);
    // Ends this turn, surely.
    await db.execBatch([{ sql: `UPDATE learning_programs SET chance = 1, end_turn_index = start_turn_index` }]);
    const r = (await runJob({ kind: 'advanceTurn', auto: true }, db)) as { data: { abilities?: { kind: string; name: string }[] } };
    expect(r.data.abilities?.some((x) => x.kind === 'TAUGHT')).toBe(true);
    expect(await db.query('SELECT acquired_via, inherited FROM player_abilities WHERE player_id = ? AND ability_id = ?', [qbId, ability])).toEqual([
      { acquired_via: 'TEACHING', inherited: 1 },
    ]);
    expect(await db.query('SELECT status FROM learning_programs')).toEqual([{ status: 'SUCCESS' }]);
    const team = await loadTeam(db, String(club!['abbr']), content());
    expect(team.players.find((p) => p.id === `P${qbId}`)!.abilities).toContain(`${ability}~`);
  }, 120_000);

  it('overcoming (T5-09): only a red ability of the club; the week rolls it once more', async () => {
    const { db, api } = await setup(500);
    const [club] = await db.query('SELECT team_id FROM teams WHERE is_user = 1');
    const [qb] = await db.query(`SELECT player_id FROM players WHERE team_id = ? AND position = 'QB' AND status = 'ACTIVE' ORDER BY player_id LIMIT 1`, [Number(club!['team_id'])]);
    const qbId = Number(qb!['player_id']);
    await db.execBatch([
      { sql: `DELETE FROM player_abilities WHERE player_id = ? AND ability_id = 'RED_CHOKER'`, params: [qbId] },
      { sql: `INSERT INTO player_abilities (player_id, ability_id, slot, acquired_via) VALUES (?, 'RED_CHOKER', 9, 'INITIAL')`, params: [qbId] },
    ]);
    const data = await api.load();
    expect(data.red.some((r) => r.playerId === qbId && r.abilityId === 'RED_CHOKER')).toBe(true);
    const [pos] = await db.query('SELECT ability_id FROM player_abilities WHERE player_id = ? AND ability_id NOT LIKE \'RED_%\' LIMIT 1', [qbId]);
    if (pos) expect(await api.spend('OVERCOME', { playerId: qbId, abilityId: String(pos['ability_id']) })).toBe('BAD_TARGET');
    expect(await api.spend('OVERCOME', { playerId: qbId, abilityId: 'RED_CHOKER' })).toBe('OK');
    const r = (await runJob({ kind: 'advanceTurn', auto: true }, db)) as { data: { abilities?: { kind: string }[] } };
    const still = (await db.query(`SELECT 1 AS x FROM player_abilities WHERE player_id = ? AND ability_id = 'RED_CHOKER'`, [qbId])).length > 0;
    expect(r.data.abilities?.some((x) => x.kind === 'OVERCOME') ?? false).toBe(!still);
  }, 120_000);
});

describe('knacks (T6-11)', () => {
  it("an event's knack goes to the chosen ability; at Lv5 the special training teaches it", async () => {
    const { db, api } = await setup(100);
    const { addKnack, knackCandidates } = await import('./knacks.ts');
    const roster = async () => ((await runJob({ kind: 'roster' }, db)) as { data: import('../ipc/protocol.ts').RosterData }).data;
    const p = (await roster()).players.find((x) => x.growth.knackChoices.length >= 2)!;
    expect(p).toBeDefined();
    const choice = p.growth.knackChoices[1]!.id;
    await runJob({ kind: 'setKnackFocus', playerId: p.id, ability: choice }, db);
    expect((await addKnack(db, p.id, 2))?.ability).toBe(choice);
    const after = (await roster()).players.find((x) => x.id === p.id)!;
    expect(after.growth.knackFocus).toBe(choice);
    // Two knack points make a level (T7-01, ADR-009).
    expect(after.growth.knacks).toEqual([{ id: choice, nameJa: p.growth.knackChoices[1]!.nameJa, level: 1, toNext: 2 }]);
    // Not yet at the top: the training cannot teach it.
    const id = Number(p.id.slice(1));
    expect(await api.spend('SPECIAL_TRAINING', { playerId: id, menu: 'SPEED', knack: choice })).toBe('BAD_TARGET');
    expect(await addKnack(db, p.id, 1)).toEqual({ ability: choice, level: 1, points: 3 });
    await addKnack(db, p.id, 3);
    expect(await addKnack(db, p.id, 4)).toEqual({ ability: choice, level: 5, points: 10 });
    const data = await api.load();
    expect(data.players.find((x) => x.id === id)?.knacks?.map((k) => k.id)).toEqual([choice]);
    expect(await api.spend('SPECIAL_TRAINING', { playerId: id, menu: 'SPEED', knack: choice })).toBe('OK');
    expect(await db.query('SELECT acquired_via FROM player_abilities WHERE player_id = ? AND ability_id = ?', [id, choice])).toEqual([{ acquired_via: 'KNACK' }]);
    expect(await db.query('SELECT * FROM player_knacks WHERE player_id = ?', [id])).toEqual([]);
    expect((await knackCandidates(db, p.id)).some((x) => x.id === choice)).toBe(false);
  });
});

describe('the week\'s growth (T10-08)', () => {
  it('a played week lists the user\'s rises, the biggest first, marked where the special training went', async () => {
    const { db, api } = await setup(200);
    // on to a week with practice (the off-season has none)
    let phase = '';
    for (let i = 0; i < 12 && (phase === '' || phase === 'OFFSEASON'); i++) phase = ((await runJob({ kind: 'advanceTurn', auto: true }, db)) as { data: AdvanceData }).data.phase;
    const qb = (await api.load()).players.find((p) => p.position === 'QB')!;
    for (let i = 0; i < 3; i++) expect(await api.spend('SPECIAL_TRAINING', { playerId: qb.id, menu: 'ACCURACY' })).toBe('OK');
    const r = ((await runJob({ kind: 'advanceTurn', auto: true }, db)) as { data: AdvanceData }).data;
    const ups = r.growth ?? [];
    expect(ups.length).toBeGreaterThan(0);
    const sum = (u: (typeof ups)[number]) => u.ups.reduce((n, x) => n + x.to - x.from, 0);
    for (const u of ups) {
      expect(u.ups.length).toBeGreaterThan(0);
      for (const x of u.ups) expect(x.to).toBeGreaterThan(x.from);
      for (let i = 1; i < u.ups.length; i++) expect(u.ups[i - 1]!.to - u.ups[i - 1]!.from).toBeGreaterThanOrEqual(u.ups[i]!.to - u.ups[i]!.from);
    }
    for (let i = 1; i < ups.length; i++) expect(sum(ups[i - 1]!)).toBeGreaterThanOrEqual(sum(ups[i]!));
    const menu = (content().development.practice.menus.ACCURACY ?? []) as readonly string[];
    const mine = ups.find((u) => u.playerId === qb.id)!;
    expect(mine.portrait.seed).toEqual(expect.any(Number));
    const acc = mine.ups.filter((x) => menu.includes(x.key));
    expect(acc.length).toBeGreaterThan(0);
    expect(acc.every((x) => x.trained)).toBe(true);
    expect(mine.ups.filter((x) => !menu.includes(x.key)).every((x) => !x.trained)).toBe(true);
    // nobody else was trained
    expect(ups.filter((u) => u.ups.some((x) => x.trained)).map((u) => u.playerId)).toEqual([qb.id]);
  }, 300_000);
});
