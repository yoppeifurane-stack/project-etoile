/** The learning's tailwind in a save (T19-05, docs/02 §17.2): once a week, the user's club only. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { DayData, PracticeData, StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

async function save() {
  const db = browserSaveStore(await sqlJs).executor;
  await runJob({ kind: 'newGame', masterSeed: '20270314', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O7' }, db);
  await runJob({ kind: 'setSetting', key: 'passGameDays', value: '0' }, db);
  return db;
}

/** The exp kept for the user's club and for the others. */
async function exp(db: Awaited<ReturnType<typeof save>>) {
  const rows = await db.query(`SELECT p.team_id = (SELECT team_id FROM teams WHERE is_user = 1) AS mine, e.exp_json FROM player_attribute_exp e JOIN players p USING (player_id) ORDER BY e.player_id`);
  const sum = (mine: boolean) =>
    rows.filter((r) => Number(r['mine']) === (mine ? 1 : 0)).reduce((t, r) => t + Object.values(JSON.parse(String(r['exp_json'])) as Record<string, number>).reduce((a, b) => a + b, 0), 0);
  return { mine: sum(true), others: sum(false), othersJson: rows.filter((r) => Number(r['mine']) === 0).map((r) => String(r['exp_json'])) };
}

describe('the tailwind in a save (T19-05)', () => {
  it('none in the off-season; kept once a week; the user’s practice rises, the AI clubs’ the same', { timeout: 600_000 }, async () => {
    const a = await save();
    const b = await save();
    // The off-season: no practice, no tailwind.
    expect(((await runJob({ kind: 'stage' }, a)) as { data: StageData }).data.tailwind).toBeUndefined();
    expect(((await runJob({ kind: 'setTailwind', answers: 50, pct: 10 }, a)) as { data: { accepted: boolean } }).data.accepted).toBe(false);
    let charged = false;
    for (let i = 0; i < 300; i++) {
      const s = ((await runJob({ kind: 'stage' }, a)) as { data: StageData }).data;
      if (!charged && s.tailwind && !s.tailwind.charged) {
        const r = (await runJob({ kind: 'setTailwind', answers: 50, pct: 10 }, a)) as { data: { accepted: boolean; tailwind?: StageData['tailwind'] } };
        expect(r.data.accepted).toBe(true);
        expect(r.data.tailwind).toMatchObject({ charged: true, pct: 10, answers: 50 });
        // Once a week: a second draw is refused (the caller gives it back).
        expect(((await runJob({ kind: 'setTailwind', answers: 50, pct: 10 }, a)) as { data: { accepted: boolean } }).data.accepted).toBe(false);
        charged = true;
        // The practice screen shows the week's, and its previews take it.
        const pa = ((await runJob({ kind: 'practice' }, a)) as { data: PracticeData }).data;
        const pb = ((await runJob({ kind: 'practice' }, b)) as { data: PracticeData }).data;
        expect(pa.tailwind?.pct).toBe(10);
        expect(pb.tailwind?.pct).toBe(0);
        expect(pa.units[0]!.byIntensity.NORMAL.unit).toBeGreaterThan(pb.units[0]!.byIntensity.NORMAL.unit);
        expect(Number.isInteger(pa.units[0]!.byIntensity.NORMAL.unit)).toBe(true);
      }
      const da = ((await runJob({ kind: 'nextStop' }, a)) as { data: DayData }).data;
      const db_ = ((await runJob({ kind: 'nextStop' }, b)) as { data: DayData }).data;
      expect(db_.calendar.date).toBe(da.calendar.date);
      if (charged && da.practiceDay) {
        expect(da.practiceDay.tailwind?.pct).toBe(10);
        expect(db_.practiceDay?.tailwind).toBeUndefined();
        const ea = await exp(a);
        const eb = await exp(b);
        expect(ea.mine).toBeGreaterThan(eb.mine);
        expect(ea.othersJson).toEqual(eb.othersJson);
        return;
      }
    }
    throw new Error('no practice day reached');
  });
});
