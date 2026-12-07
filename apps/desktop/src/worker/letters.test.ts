/** Locked scenes and letters (T15-03, ADR-021, docs/02 §10.12 の2). */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { ActionData, DayData, LettersData, StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('locked scenes and letters (T15-03)', () => {
  it('a scene of its own waits locked; unopened it becomes a letter (three kept); a letter is a step smaller', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    const job = async <T>(j: Parameters<typeof runJob>[0]) => ((await runJob(j, db)) as unknown as { data: T }).data;
    await job({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' });
    // The lead's opening plays at once (it is not locked).
    let s = await job<StageData>({ kind: 'stage' });
    expect(s.event).toBeDefined();
    await job<ActionData>({ kind: 'chooseEvent' });
    const mains = (await db.query("SELECT c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1 WHERE c.role = 'MAIN' ORDER BY c.player_id LIMIT 2")).map((r) => `P${Number(r['player_id'])}`);
    const cast = JSON.stringify({ A: mains[0], B: mains[1] });
    const lock = (state = 'LOCKED') =>
      db.execBatch([{ sql: "INSERT INTO scene_letters (event_id, cast_json, place, date, slot, state) VALUES ('auto_team_dinner', ?, NULL, '2027-03-01', 'DAY', ?)", params: [cast, state] }]);
    await db.execBatch([{ sql: 'DELETE FROM scene_letters', params: [] }]);

    // Locked on the stage: no event plays, the bubble has its title.
    await lock();
    s = await job<StageData>({ kind: 'stage' });
    expect(s.event).toBeUndefined();
    expect(s.lockedScene?.title).toBeTruthy();
    expect(s.lockedScene?.who?.playerId).toBe(mains[0]);
    // Its place (T15-06): none for the cafeteria (not an outing spot); the spot it was drawn at when kept.
    expect(s.lockedScene?.place).toBeUndefined();
    await db.execBatch([{ sql: "UPDATE scene_letters SET place = 'cruise'", params: [] }]);
    expect((await job<StageData>({ kind: 'stage' })).lockedScene?.place).toBe('cruise');
    await db.execBatch([{ sql: 'UPDATE scene_letters SET place = NULL', params: [] }]);

    // The day goes on unopened: a letter, and one line to say so.
    const d = await job<DayData>({ kind: 'advanceDay', action: 'REST' });
    expect(d.filed).toBe(1);
    let letters = await job<LettersData>({ kind: 'letters' });
    expect(letters.answers).toBe(3);
    expect(letters.letters.filter((l) => l.title === s.lockedScene!.title).length).toBeGreaterThanOrEqual(1);

    // Three are kept, the newest first; the oldest goes.
    await db.execBatch([{ sql: 'DELETE FROM scene_letters', params: [] }]);
    for (let i = 0; i < 4; i++) await lock();
    const ids = (await db.query('SELECT letter_id FROM scene_letters ORDER BY letter_id')).map((r) => Number(r['letter_id']));
    await job<DayData>({ kind: 'advanceDay', action: 'REST' });
    letters = await job<LettersData>({ kind: 'letters' });
    const kept = letters.letters.map((l) => l.id).filter((id) => ids.includes(id));
    expect(kept).toEqual([ids[3], ids[2], ids[1]]);
    await job<StageData>({ kind: 'stage' }).then(async (x) => x.event && job<ActionData>({ kind: 'chooseEvent' }));

    // Read from a letter: affinity S → none, the team's morale halved.
    await job({ kind: 'openScene', id: ids[3]! });
    s = await job<StageData>({ kind: 'stage' });
    expect(s.event?.id).toBe('auto_team_dinner');
    expect(s.event?.letter).toBe(true);
    expect(s.lockedScene).toBeUndefined();
    await expect(job({ kind: 'openScene', id: ids[2]! })).rejects.toThrow();
    let r = await job<ActionData>({ kind: 'chooseEvent', choice: 'join' });
    expect(r.outcome!.lines.filter((l) => l.kind === 'AFFINITY')).toEqual([]);
    expect(r.outcome!.lines.find((l) => l.kind === 'MORALE')?.points).toBe(1);

    // Opened the same slot (locked, not a letter): the whole effect.
    await lock();
    const [fresh] = await db.query("SELECT letter_id FROM scene_letters WHERE state = 'LOCKED' ORDER BY letter_id DESC LIMIT 1");
    await job({ kind: 'openScene', id: Number(fresh!['letter_id']) });
    s = await job<StageData>({ kind: 'stage' });
    expect(s.event?.letter).toBeUndefined();
    r = await job<ActionData>({ kind: 'chooseEvent', choice: 'join' });
    expect(r.outcome!.lines.find((l) => l.kind === 'AFFINITY')?.points).toBe(2);
    expect(r.outcome!.lines.find((l) => l.kind === 'MORALE')?.points).toBe(2);
  });
});
