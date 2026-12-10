/**
 * The first hour (T22-05, docs/02 §17.7): the facts from the save alone — in order, a save made
 * midway goes on from there, 「案内を飛ばす」 turns it off, and the first game ends it.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { firstHourStep } from '@etoile/core';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { JobResult, WorkerJob } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('the first hour (T22-05)', () => {
  it('prologue → talk → study → outing → game, from the save; skipped; over after the first game', { timeout: 120_000 }, async () => {
    const SQL = await sqlJs;
    const store = browserSaveStore(SQL);
    const db = store.executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' }, db);
    const run = <K extends WorkerJob['kind']>(job: Extract<WorkerJob, { kind: K }>, on = db) => runJob(job, on) as Promise<Extract<JobResult, { kind: K }>>;
    const step = async (studied?: boolean, on = db) => {
      const f = (await run({ kind: 'stage' }, on)).data.firstHour;
      return f ? firstHourStep({ ...f, ...(studied !== undefined ? { studied } : {}) }) : null;
    };
    // A new game: the prologue (the opening is the stage's event).
    const first = (await run({ kind: 'stage' })).data;
    expect(first.firstHour).toEqual({ opening: false, talked: false, outing: false });
    expect(first.event?.id).toBe('eva_opening');
    await run({ kind: 'chooseEvent' });
    // T24-04: the main met in the prologue (her content id), for the first training's partner.
    expect((await run({ kind: 'stage' })).data.firstHour?.met).toBe('eva');
    expect(await step(false)).toBe('TALK');
    await db.execBatch([{ sql: "INSERT OR IGNORE INTO story_flags (scope, flag, value) VALUES ('GLOBAL', 'first_talk', 1)", params: [] }]);
    expect(await step(false)).toBe('STUDY');
    expect(await step(true)).toBe('OUTING');
    // A save made here goes on from here (the facts are the save's own).
    await store.save('manual-1');
    await db.execBatch([{ sql: "INSERT INTO outings (date, slot, player_id, spot, accepted) VALUES ('2027-03-02', 'NIGHT', 1, 'cafe', 1)", params: [] }]);
    expect(await step(true)).toBe('GAME');
    await store.load('manual-1');
    expect(await step(true)).toBe('OUTING');
    await db.execBatch([{ sql: "INSERT INTO outings (date, slot, player_id, spot, accepted) VALUES ('2027-03-02', 'NIGHT', 1, 'cafe', 1)", params: [] }]);
    expect(await step(true)).toBe('GAME');
    // 「案内を飛ばす」.
    await run({ kind: 'setSetting', key: 'skipGuide', value: '1' });
    expect(await step(true)).toBeNull();
    expect((await run({ kind: 'calendar' })).data.skipGuide).toBe(true);
    await run({ kind: 'setSetting', key: 'skipGuide', value: '0' });
    expect(await step(true)).toBe('GAME');
    // The first game played: the guide is over.
    const [u] = await db.query('SELECT team_id FROM teams WHERE is_user = 1');
    await db.execBatch([{ sql: "UPDATE matches SET status = 'FINAL', home_score = 10, away_score = 7 WHERE match_id = (SELECT MIN(match_id) FROM matches WHERE home_team_id = ? OR away_team_id = ?)", params: [u!['team_id']!, u!['team_id']!] }]);
    expect(await step(true)).toBeNull();
  });
});
