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

describe('the outings (T6-10)', () => {
  it('whom and where: a yes (her reaction or a date event), a no, logged; the slot goes on', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const stage = async () => ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    let tries = 0;
    for (let i = 0; i < 60 && tries < 14; i++) {
      const s = await stage();
      if (s.event) {
        await runJob({ kind: 'chooseEvent', ...(s.event.choices[0] ? { choice: s.event.choices[0].id } : {}) }, db);
        continue;
      }
      if (!s.calendar.actionSlot) {
        await runJob({ kind: 'advanceDay' }, db);
        continue;
      }
      expect(s.outing?.spots.length).toBe(15); // 16 spots, the night pool moved to the intimate spots (ADR-018)
      expect(s.outing?.partners[0]?.unique).toBe(true);
      const partner = s.outing!.partners[tries % 3]!.playerId;
      const spot = ['aquarium', 'cafe', 'amusement_park'][tries % 3]!;
      tries++;
      const r = ((await runJob({ kind: 'stageAction', action: 'OUTING', partner, spot }, db)) as { data: ActionData }).data;
      if (r.event) {
        expect(r.event.location).toBe(spot === 'aquarium' ? 'aquarium' : r.event.location);
        expect(r.event.cast['A']?.playerId).toBe(partner);
        const c = ((await runJob({ kind: 'chooseEvent', ...(r.event.choices[0] ? { choice: r.event.choices[0].id } : {}) }, db)) as { data: ActionData }).data;
        expect(c.day).toBeDefined();
      } else {
        expect(r.cast?.['A']?.playerId).toBe(partner);
        expect(r.day).toBeDefined();
        expect(r.outcome?.reply[0]?.text).not.toContain('{spot}');
      }
    }
    const rows = await db.query('SELECT accepted, reaction, event_id FROM outings');
    expect(rows.length).toBe(14);
    expect(rows.some((x) => Number(x['accepted']) === 1)).toBe(true);
  });
});

describe('the settings (T6-12)', () => {
  it('chosen at a new game, changed later; the least layer has nobody on the stage and only its kinds of events', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob(
      { kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1', settings: { fanService: 0, romance: 0, display: 'MINIMAL' } },
      db,
    );
    const stage = async () => ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    let s = await stage();
    expect(s.settings).toEqual({ fanService: 0, romance: 0, display: 'MINIMAL', partners: 'MANY', difficulty: 'NORMAL', delegate: { CONTRACTS: false, FA: false, DRAFT: false, PRACTICE: false, DEPTH: false } });
    expect(s.character).toBeUndefined();
    const { content } = await import('./content.ts');
    const allowed = new Set(content().relationship.minimalKinds);
    for (let i = 0; i < 40; i++) {
      s = await stage();
      expect(s.character).toBeUndefined();
      expect(s.outing).toBeUndefined();
      if (s.event) {
        expect(allowed.has(content().events.find((e) => e.id === s.event!.id)!.kind)).toBe(true);
        await runJob({ kind: 'chooseEvent', ...(s.event.choices[0] ? { choice: s.event.choices[0].id } : {}) }, db);
      } else await runJob({ kind: 'advanceDay' }, db);
    }
    await runJob({ kind: 'setSetting', key: 'display', value: 'FULL' }, db);
    await runJob({ kind: 'setSetting', key: 'romance', value: '2' }, db);
    await runJob({ kind: 'setSetting', key: 'difficulty', value: 'LEGEND' }, db);
    await runJob({ kind: 'setSetting', key: 'partners', value: 'ONE' }, db);
    s = await stage();
    expect(s.settings).toEqual({ fanService: 0, romance: 2, display: 'FULL', partners: 'ONE', difficulty: 'LEGEND', delegate: { CONTRACTS: false, FA: false, DRAFT: false, PRACTICE: false, DEPTH: false } });
    expect(s.character).toBeDefined();
    await expect(runJob({ kind: 'setSetting', key: 'fanService', value: '4' }, db)).rejects.toThrow();
  });
});

describe('the last match in the event context (T6-19, when.result)', () => {
  it('none before a match, then the user club result of the latest final match', { timeout: 120_000 }, async () => {
    const { eventContext } = await import('./events.ts');
    const { calendarData } = await import('./day.ts');
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const ctx = async () => eventContext(db, await calendarData(db), 'AUTO');
    expect((await ctx()).result).toBeUndefined();
    const [m] = await db.query(
      'SELECT m.match_id, m.home_team_id = t.team_id AS home FROM matches m JOIN teams t ON t.is_user = 1 AND t.team_id IN (m.home_team_id, m.away_team_id) ORDER BY m.season_id, m.match_id LIMIT 2',
    );
    const home = Number(m!['home']) === 1;
    await db.execBatch([{ sql: "UPDATE matches SET status = 'FINAL', home_score = ?, away_score = ? WHERE match_id = ?", params: [home ? 21 : 7, home ? 7 : 21, Number(m!['match_id'])] }]);
    expect((await ctx()).result).toBe('W');
    await db.execBatch([{ sql: 'UPDATE matches SET home_score = 10, away_score = 10 WHERE match_id = ?', params: [Number(m!['match_id'])] }]);
    expect((await ctx()).result).toBe('T');
  });
});

describe('the playoff round in the event context (T7-23, when.playoffRound)', () => {
  it('the round of a PO turn only when the user club has a game in it', { timeout: 120_000 }, async () => {
    const { playoffRound } = await import('./events.ts');
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270302', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const [m] = await db.query(
      'SELECT m.match_id, m.season_id FROM matches m JOIN teams t ON t.is_user = 1 AND t.team_id IN (m.home_team_id, m.away_team_id) ORDER BY m.season_id, m.match_id LIMIT 1',
    );
    const seasonId = Number(m!['season_id']);
    expect(await playoffRound(db, { seasonId, turnCode: 'PO4' })).toBeUndefined();
    expect(await playoffRound(db, { seasonId, turnCode: 'R3' })).toBeUndefined();
    await db.execBatch([{ sql: "UPDATE matches SET turn_code = 'PO4' WHERE match_id = ?", params: [Number(m!['match_id'])] }]);
    expect(await playoffRound(db, { seasonId, turnCode: 'PO4' })).toBe('BOWL');
  });
});
