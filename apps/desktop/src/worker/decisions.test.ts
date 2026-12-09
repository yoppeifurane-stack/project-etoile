/** T21-06 (docs/02 §17.6): a main character's expiring contract as a decision card with previews. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { JobResult, WorkerJob } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

async function newGame() {
  const store = browserSaveStore(await sqlJs);
  const db = store.executor;
  await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' }, db);
  const run = async <K extends WorkerJob['kind']>(job: Extract<WorkerJob, { kind: K }>) => {
    await new Promise((r) => setTimeout(r, 0));
    return (await runJob(job, db)) as Extract<JobResult, { kind: K }>;
  };
  return { db, run };
}

/** The next season's O1, with every main character's contract of the club ending last season. */
async function mainsExpiring() {
  const g = await newGame();
  await g.run({ kind: 'contracts' });
  const mains = (
    await g.db.query("SELECT c.player_id FROM characters c JOIN players p USING (player_id) JOIN teams t ON t.team_id = p.team_id WHERE c.role = 'MAIN' AND t.is_user = 1 ORDER BY c.player_id")
  ).map((r) => Number(r['player_id']));
  await g.db.execBatch([
    { sql: 'INSERT INTO seasons (season_id, league_id, year, salary_cap_m, cap_floor_m) SELECT 2, league_id, year + 1, salary_cap_m, cap_floor_m FROM seasons WHERE season_id = 1' },
    { sql: 'UPDATE save_meta SET current_season_id = 2, turn_code = ?, turn_index = ?', params: ['O1', 31] },
    { sql: `UPDATE contracts SET years = 1 WHERE player_id IN (${mains.join(',')})` },
  ]);
  return { ...g, mains };
}

const affinity = async (db: Awaited<ReturnType<typeof newGame>>['db'], id: number) =>
  Number((await db.query('SELECT points FROM relationships WHERE player_id = ?', [id]))[0]?.['points'] ?? 0);

describe('decision cards (T21-06)', () => {
  it('no card in season: only a main character’s contract at O1–O2', { timeout: 120_000 }, async () => {
    const { run } = await newGame();
    expect((await run({ kind: 'stage' })).data.decision).toBeUndefined();
  });

  it('three choices with previews; the choice does what its preview says', { timeout: 300_000 }, async () => {
    const { db, run, mains } = await mainsExpiring();
    expect(mains.length).toBeGreaterThan(1);
    // Asked even with renewals left to Hélène.
    await run({ kind: 'setDelegate', item: 'CONTRACTS', on: true });
    const card = (await run({ kind: 'stage' })).data.decision!;
    expect(card).toBeDefined();
    expect(card.playerId).toBe(mains[0]);
    expect(card.more).toBe(mains.length - 1);
    expect(card.choices.map((c) => c.id)).toEqual(['FULL', 'LOW', 'LET_GO']);
    const [full, low, go] = card.choices;
    const space = (await run({ kind: 'contracts' })).data.space;
    expect(full!.answer).toBe('ACCEPT');
    expect(full!.salary).toBeCloseTo(card.ask, 1);
    expect(full!.space).toBeCloseTo(space - full!.salary!, 1);
    expect(full!.affinity).toBeGreaterThan(0);
    expect(full!.team).toEqual([]);
    // Less than her ask (at the minimum salary: one season instead of the years she wants).
    expect(low!.salary! < full!.salary! || low!.years! < full!.years!).toBe(true);
    expect(low!.answer).toBeDefined();
    if (low!.answer === 'COUNTER') expect(low!.counter!).toBeGreaterThanOrEqual(low!.salary!);
    expect(go!.salary).toBeUndefined();
    expect(go!.affinity).toBeLessThan(0);
    expect(go!.space).toBeCloseTo(space, 1);

    // Her ask: signed for the previewed salary and years, the affinity as told.
    const before = await affinity(db, card.playerId);
    const r = (await run({ kind: 'decide', playerId: card.playerId, choice: 'FULL' })).data;
    expect(r.answer).toBe('ACCEPT');
    const row = (await run({ kind: 'contracts' })).data.players.find((p) => p.id === card.playerId)!;
    expect(row.yearsLeft).toBe(full!.years);
    expect(row.salary).toBeCloseTo(full!.salary!, 2);
    expect(await affinity(db, card.playerId)).toBe(before + full!.affinity);
    // The next main character's card.
    expect(r.card?.playerId).toBe(mains[1]);

    // The lower offer: her counter, as previewed; the card is not asked again.
    const next = r.card!;
    const r2 = (await run({ kind: 'decide', playerId: next.playerId, choice: 'LOW' })).data;
    expect(r2.answer).toBe(next.choices[1]!.answer);
    if (r2.answer === 'COUNTER') expect(r2.counter).toBeCloseTo(next.choices[1]!.counter!, 2);
    expect(r2.card?.playerId).not.toBe(next.playerId);
  });

  it('letting her go: she leaves at O2, the card does not come back', { timeout: 300_000 }, async () => {
    const { db, run, mains } = await mainsExpiring();
    const card = (await run({ kind: 'stage' })).data.decision!;
    const before = await affinity(db, card.playerId);
    const r = (await run({ kind: 'decide', playerId: card.playerId, choice: 'LET_GO' })).data;
    expect(r.answer).toBeUndefined();
    expect(await affinity(db, card.playerId)).toBe(Math.max(0, before + card.choices[2]!.affinity));
    expect(r.card?.playerId).not.toBe(card.playerId);
    expect(mains).toContain(card.playerId);
    await expect(run({ kind: 'decide', playerId: card.playerId, choice: 'FULL' })).rejects.toThrow();
  });
});
