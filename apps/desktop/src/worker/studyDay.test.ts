/**
 * A study day (T23-03, ADR-026): studying in an action slot ends the day — its other slots go to
 * French and the game is at the next day's first slot; out of an action slot nothing moves.
 * @see docs/02 §10.14
 */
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

async function newGame(seeOpening = true) {
  const store = browserSaveStore(await sqlJs);
  const db = store.executor;
  await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
  // The opening scene is pending on a new game: see it first.
  while (seeOpening && (await db.query('SELECT 1 FROM pending_event')).length) await runJob({ kind: 'chooseEvent' }, db);
  const run = async <K extends WorkerJob['kind']>(job: Extract<WorkerJob, { kind: K }>) => (await runJob(job, db)) as Extract<JobResult, { kind: K }>;
  return { db, run };
}
const addDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

describe('a study day (T23-03)', () => {
  it("a day off's day slot: the day and the night go to French, then the next morning", { timeout: 60_000 }, async () => {
    const { db, run } = await newGame();
    const c0 = (await run({ kind: 'calendar' })).data;
    expect(c0).toMatchObject({ slot: 'DAY', actionSlot: true });
    const d = (await run({ kind: 'studyDay' })).data;
    expect(d.advanced).toBe(true);
    expect(d.calendar).toMatchObject({ date: addDay(c0.date), slot: 'DAY' });
    const logs = await db.query('SELECT slot, action FROM day_log WHERE date = ? ORDER BY slot', [c0.date]);
    expect(logs).toEqual([{ slot: 'DAY', action: 'FRENCH' }, { slot: 'NIGHT', action: 'FRENCH' }]);
  });

  it('at night: that night to French, then the next morning', { timeout: 60_000 }, async () => {
    const { db, run } = await newGame();
    const c0 = (await run({ kind: 'calendar' })).data;
    await run({ kind: 'advanceDay', action: 'REST' });
    const d = (await run({ kind: 'studyDay' })).data;
    expect(d.calendar).toMatchObject({ date: addDay(c0.date), slot: 'DAY' });
    expect(await db.query('SELECT slot, action FROM day_log WHERE date = ? ORDER BY slot', [c0.date])).toEqual([
      { slot: 'DAY', action: 'REST' },
      { slot: 'NIGHT', action: 'FRENCH' },
    ]);
  });

  it('mid-event the time does not move', { timeout: 60_000 }, async () => {
    const { db, run } = await newGame(false);
    expect(await db.query('SELECT event_id FROM pending_event')).toHaveLength(1);
    const c0 = (await run({ kind: 'calendar' })).data;
    const d = (await run({ kind: 'studyDay' })).data;
    expect(d.advanced).toBe(false);
    expect(d.calendar).toMatchObject({ date: c0.date, slot: c0.slot });
  });

  it('out of an action slot (a practice day) the time does not move', { timeout: 60_000 }, async () => {
    const { db, run } = await newGame();
    // Training camp (O8) on a Monday: practice by day, not an action slot.
    await db.execBatch([
      { sql: "UPDATE save_meta SET turn_code = 'O8'" },
      { sql: "UPDATE calendar_state SET date = '2027-08-02', slot = 'DAY' WHERE id = 1" },
    ]);
    const c0 = (await run({ kind: 'calendar' })).data;
    expect(c0.actionSlot).toBe(false);
    const d = (await run({ kind: 'studyDay' })).data;
    expect(d.advanced).toBe(false);
    expect(d.calendar).toMatchObject({ date: c0.date, slot: c0.slot });
  });
});
