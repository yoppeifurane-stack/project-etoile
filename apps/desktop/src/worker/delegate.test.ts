/** T21-05 (docs/02 §17.6): items left to Hélène, decided as the AI clubs decide, told as news. */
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

const news = async (db: Awaited<ReturnType<typeof newGame>>['db'], item: string) =>
  (await db.query("SELECT refs_json FROM news WHERE kind = 'DELEGATE'")).map((r) => JSON.parse(String(r['refs_json'])) as { item: string; names: string[]; released?: number }).filter((x) => x.item === item);
const nextSeason = (code: string, index: number) => [
  { sql: 'INSERT INTO seasons (season_id, league_id, year, salary_cap_m, cap_floor_m) SELECT 2, league_id, year + 1, salary_cap_m, cap_floor_m FROM seasons WHERE season_id = 1' },
  { sql: 'UPDATE save_meta SET current_season_id = 2, turn_code = ?, turn_index = ?', params: [code, index] },
];

describe('leaving things to Hélène (T21-05)', () => {
  it('the depth chart and practice become hers at once; doing them oneself takes them back', { timeout: 120_000 }, async () => {
    const { run } = await newGame();
    expect((await run({ kind: 'stage' })).data.settings.delegate).toEqual({ CONTRACTS: false, FA: false, DRAFT: false, PRACTICE: false, DEPTH: false });
    const s1 = (await run({ kind: 'setDelegate', item: 'DEPTH', on: true })).data;
    expect(s1.settings.delegate.DEPTH).toBe(true);
    const auto = (await run({ kind: 'autoDepth' })).depth;
    expect((await run({ kind: 'depth' })).data.depth).toEqual(auto);
    await run({ kind: 'saveDepth', depth: auto });
    expect((await run({ kind: 'stage' })).data.settings.delegate.DEPTH).toBe(false);
    await run({ kind: 'setDelegate', item: 'PRACTICE', on: true });
    const p = (await run({ kind: 'practice' })).data;
    expect(p.plan.auto).toBe(true);
    expect(p.players.every((x) => x.auto)).toBe(true);
    await run({ kind: 'savePractice', plan: { ...p.plan, auto: false }, menus: [] });
    expect((await run({ kind: 'stage' })).data.settings.delegate.PRACTICE).toBe(false);
  });

  it('the draft: her picks without stopping, told as news', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    await run({ kind: 'draft' });
    await db.execBatch(nextSeason('O6', 36));
    await run({ kind: 'draft' });
    await run({ kind: 'setDelegate', item: 'DRAFT', on: true });
    const d = (await run({ kind: 'draftAdvance' })).data;
    expect(d.userOnClock).toBe(false);
    expect(d.mine).toHaveLength(0);
    expect(d.done).toBe(true);
    const told = await news(db, 'DRAFT');
    expect(told).toHaveLength(1);
    expect(told[0]!.names).toHaveLength(7);
  });

  it('renewals: hers as an AI club’s, never a main character’s; told as news', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    await db.execBatch(nextSeason('O2', 32));
    const k = (await run({ kind: 'contracts' })).data;
    const expiring = k.players.filter((p) => p.yearsLeft === 0);
    expect(expiring.length).toBeGreaterThan(0);
    const mains = new Set(
      (await db.query("SELECT p.first_name || ' ' || p.last_name AS name FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id WHERE c.role = 'MAIN' AND t.is_user = 1")).map((r) => String(r['name'])),
    );
    await run({ kind: 'setDelegate', item: 'CONTRACTS', on: true });
    await run({ kind: 'advanceTurn' });
    const [told] = await news(db, 'CONTRACTS');
    expect(told).toBeDefined();
    expect(told!.names.length + (told!.released ?? 0)).toBeGreaterThan(0);
    for (const n of told!.names) expect(mains.has(n)).toBe(false);
    const after = (await run({ kind: 'contracts' })).data;
    for (const n of told!.names) expect(after.players.find((p) => p.name === n)?.yearsLeft ?? 0).toBeGreaterThan(0);
    // On the dashboard's news.
    const d = (await run({ kind: 'dashboard' })).data;
    expect(d.news.some((x) => x.kind === 'DELEGATE' && x.item === 'CONTRACTS')).toBe(true);
  });
});
