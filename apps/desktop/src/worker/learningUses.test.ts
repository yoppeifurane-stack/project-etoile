/**
 * T5-08: learning points used in the game — the two phases across learning.db and the save, the
 * effects, the weekly limits, and the refund of a refused use.
 * @see docs/02 §10.6, docs/08 §11.1
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { migrateLearning, walletBalances } from '@etoile/persistence';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { usesApi } from '../learning/uses.ts';
import { runJob } from './jobs.ts';
import type { LearningSpendJob, LearningUsesData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

async function setup(points: { IT?: number; TD?: number; MP?: number }) {
  const store = browserSaveStore(await sqlJs);
  const db = store.executor;
  const learn = store.learning!;
  await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' }, db);
  await migrateLearning(learn);
  await learn.execBatch(Object.entries(points).map(([k, v]) => ({ sql: 'UPDATE wallet SET balance = ? WHERE point_type = ?', params: [v, k] })));
  const api = usesApi(learn, db, {
    uses: async () => ((await runJob({ kind: 'learningUses' }, db)) as { data: LearningUsesData }).data,
    spend: async (job: LearningSpendJob) => (await runJob(job, db)) as unknown as { ok: boolean; reason?: string },
  });
  return { db, learn, api };
}

describe('learning point uses (T5-08)', () => {
  it('special training: +150 exp to each skill of the group; the wallet and both records', async () => {
    const { db, learn, api } = await setup({ IT: 100 });
    const data = await api.load();
    expect(data.weekly).toEqual({ IT: 5, TD: 2, MP: 2 });
    expect(data.menus).toContain('ACCURACY');
    const qb = data.players.find((p) => p.position === 'QB')!;
    const before = await db.query('SELECT exp_json FROM player_attribute_exp WHERE player_id = ?', [qb.id]);
    const exp0 = before[0] ? (JSON.parse(String(before[0]['exp_json'])) as Record<string, number>) : {};
    expect(await api.spend('SPECIAL_TRAINING', { playerId: qb.id, menu: 'ACCURACY' })).toBe('OK');
    const [after] = await db.query('SELECT exp_json FROM player_attribute_exp WHERE player_id = ?', [qb.id]);
    const exp1 = JSON.parse(String(after!['exp_json'])) as Record<string, number>;
    for (const a of ['SAC', 'MAC', 'DAC']) expect(exp1[a]! - (exp0[a] ?? 0)).toBe(150);
    expect((await walletBalances(learn)).IT).toBe(70);
    expect(await learn.query(`SELECT status FROM wallet_ledger WHERE reason = 'SPEND'`)).toEqual([{ status: 'CONFIRMED' }]);
    expect(await db.query('SELECT action, status, amount FROM learning_spends')).toEqual([{ action: 'SPECIAL_TRAINING', status: 'APPLIED', amount: 30 }]);
    expect((await api.load()).used.IT).toBe(1);
  }, 60_000);

  it('TD twice a week: chemistry +5 and familiarity +4; the third is refused and refunded', async () => {
    const { db, learn, api } = await setup({ TD: 200 });
    const data = await api.load();
    const unit = data.chemistry.find((c) => c.kind === 'OL')!;
    expect(await api.spend('CHEMISTRY', { kind: 'OL' })).toBe('OK');
    expect((await api.load()).chemistry.find((c) => c.kind === 'OL')!.value).toBeGreaterThan(unit.value + 4);
    expect(await api.spend('FAMILIARITY', { side: 'DEF' })).toBe('OK');
    expect((await api.load()).familiarity.DEF).toBe(Math.min(100, data.familiarity.DEF + 4));
    expect(await api.spend('FAMILIARITY', { side: 'OFF' })).toBe('WEEKLY_LIMIT');
    expect((await walletBalances(learn)).TD).toBe(200 - 40 - 50);
    expect(await learn.query(`SELECT status FROM wallet_ledger WHERE reason = 'SPEND' ORDER BY entry_id`)).toEqual([
      { status: 'CONFIRMED' },
      { status: 'CONFIRMED' },
      { status: 'CANCELLED' },
    ]);
    expect((await db.query('SELECT COUNT(*) AS n FROM learning_spends'))[0]).toEqual({ n: 2 });
  }, 60_000);

  it('MP: a fan event; staff training once a season; a bad target and a short wallet cost nothing', async () => {
    const { learn, api } = await setup({ MP: 300 });
    const data = await api.load();
    expect(await api.spend('FAN_EVENT', {})).toBe('OK');
    expect((await api.load()).popularity).toBe(Math.min(100, data.popularity + 3));
    expect(await api.spend('SCOUT_FOCUS', { playerIds: [999_999] })).toBe('BAD_TARGET');
    const coach = data.staff[0]!;
    const rating = Object.keys(coach.ratings).find((r) => coach.ratings[r]! < 100)!;
    expect(await api.spend('STAFF_TRAINING', { staffId: coach.id, rating })).toBe('OK');
    expect((await api.load()).staff.find((s) => s.id === coach.id)!.trained).toBe(true);
    expect((await walletBalances(learn)).MP).toBe(300 - 60 - 120);
    expect(await api.spend('FAN_EVENT', {})).toBe('WEEKLY_LIMIT');
    await learn.execBatch([{ sql: `UPDATE wallet SET balance = 10 WHERE point_type = 'IT'` }]);
    expect(await api.spend('SPECIAL_TRAINING', { playerId: data.players[0]!.id, menu: 'SPEED' })).toBe('SHORT');
  }, 60_000);
});
