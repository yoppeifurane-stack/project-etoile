/** The short talk without topics (T19-04, docs/02 §17.2): once a day, half the affinity, no chapter. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { content } from './content.ts';
import type { ActionData, StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('the short talk (T19-04)', () => {
  it('once a day; half a talk’s affinity; no story or route chapter; a talk on a topic as before', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270312', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const rel = content().relationship;
    const byId = new Map(content().events.map((e) => [e.id, e]));
    let plain = 0;
    let events = 0;
    let refused = 0;
    let topic = 0;
    let lastShortDay = '';
    for (let i = 0; i < 120 && (plain + events < 3 || refused < 2 || topic < 2); i++) {
      const s = ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
      if (s.event) {
        await runJob({ kind: 'chooseEvent', ...(s.event.choices[0] ? { choice: s.event.choices[0].id } : {}) }, db);
        continue;
      }
      if (!s.calendar.actionSlot || !s.character) {
        await runJob({ kind: 'advanceDay' }, db);
        continue;
      }
      expect(s.shortTalk?.perDay).toBe(rel.shortTalk.perDay);
      if (s.calendar.date === lastShortDay) {
        // The day's short talk is used: another is refused, a talk on a topic goes on as before.
        expect(s.shortTalk?.left).toBe(0);
        await expect(runJob({ kind: 'stageAction', action: 'TALK', short: true }, db)).rejects.toThrow(/no short talk/);
        refused++;
        const r = ((await runJob({ kind: 'stageAction', action: 'TALK' }, db)) as { data: ActionData }).data;
        if (r.outcome) expect(r.outcome.lines[0]?.points).toBe(rel.talkBase);
        topic++;
        continue;
      }
      expect(s.shortTalk?.left).toBe(1);
      const r = ((await runJob({ kind: 'stageAction', action: 'TALK', short: true }, db)) as { data: ActionData }).data;
      lastShortDay = s.calendar.date;
      if (r.event) {
        const [p] = await db.query('SELECT event_id, short FROM pending_event WHERE id = 1');
        const e = byId.get(String(p!['event_id']))!;
        expect(e.kind).not.toBe('STORY');
        expect(e.romance).toBe(0);
        expect(Number(p!['short'])).toBe(1);
        events++;
      } else {
        expect(r.outcome!.lines[0]?.points).toBe(Math.floor(rel.talkBase * rel.shortTalk.affinityFactor));
        plain++;
      }
    }
    // Since T23-04 an action always draws an event when one can start (`actionEventChance` 1), so a
    // plain short talk (half a talk's affinity) comes only when none can.
    expect(refused).toBeGreaterThan(0);
    expect(topic).toBeGreaterThan(0);
    expect(plain + events).toBeGreaterThan(2);
  });
  it('a coaching session cannot be short', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270313', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    for (let i = 0; i < 10; i++) {
      const s = ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
      if (s.calendar.actionSlot && !s.event) break;
      await runJob({ kind: 'advanceDay' }, db);
    }
    await expect(runJob({ kind: 'stageAction', action: 'COACHING', short: true }, db)).rejects.toThrow(/only a talk/);
  });
});
