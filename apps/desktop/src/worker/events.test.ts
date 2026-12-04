/** The events on the stage (T6-09, docs/02 §11.8): a talk, a session, the ones that start on their own, the recollection. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { ActionData, AlbumData, DayData, ReplayData, StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('the events (T6-09)', () => {
  it('a talk plays an event or the plain one; the choice moves affinity and the slot; the recollection replays it', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const stage = async () => ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    let events = 0;
    let plain = 0;
    let autos = 0;
    for (let i = 0; i < 40; i++) {
      let s = await stage();
      if (s.event) {
        // An event begun on its own waits on the stage, the same after a reload.
        expect((await stage()).event?.id).toBe(s.event.id);
        const r = ((await runJob({ kind: 'chooseEvent', ...(s.event.choices[0] ? { choice: s.event.choices[0].id } : {}) }, db)) as { data: ActionData }).data;
        expect(r.outcome).toBeDefined();
        autos++;
        s = await stage();
      }
      if (!s.calendar.actionSlot || !s.character) {
        const d = ((await runJob({ kind: 'advanceDay' }, db)) as { data: DayData }).data;
        if (d.event) autos++;
        continue;
      }
      const before = s.calendar;
      const r = ((await runJob({ kind: 'stageAction', action: 'TALK' }, db)) as { data: ActionData }).data;
      if (r.event) {
        events++;
        expect(r.event.cast['A']?.playerId).toBe(s.character.playerId);
        expect(r.event.scenes.every((x) => !/\{[A-Z]\}/.test(x.text))).toBe(true);
        // The slot waits for the choice.
        expect((await stage()).calendar).toEqual(before);
        const c = ((await runJob({ kind: 'chooseEvent', ...(r.event.choices[0] ? { choice: r.event.choices[0].id } : {}) }, db)) as { data: ActionData }).data;
        expect(c.day?.calendar.date !== before.date || c.day?.calendar.slot !== before.slot).toBe(true);
      } else {
        plain++;
        expect(r.outcome?.lines[0]?.kind).toBe('AFFINITY');
        expect(r.day).toBeDefined();
      }
    }
    expect(events + plain).toBeGreaterThan(5);
    expect(events).toBeGreaterThan(0);
    const [rel] = await db.query('SELECT SUM(points) AS n FROM relationships');
    expect(Number(rel?.['n'])).toBeGreaterThan(0);
    const album = ((await runJob({ kind: 'album' }, db)) as { data: AlbumData }).data;
    const read = album.characters.flatMap((c) => c.events);
    expect(read.length).toBeGreaterThan(0);
    const replay = ((await runJob({ kind: 'replayEvent', id: read[0]!.id }, db)) as { data: ReplayData }).data;
    expect(replay.scenes.length).toBeGreaterThan(0);
    expect(replay.choices).toEqual([]);
    // The recollection moves nothing.
    const [after] = await db.query('SELECT SUM(points) AS n FROM relationships');
    expect(after?.['n']).toBe(rel?.['n']);
    expect(autos).toBeGreaterThanOrEqual(0);
  });
});
