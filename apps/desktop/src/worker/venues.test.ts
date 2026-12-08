/** The intimate spots in the worker (ADR-018, docs/02 §11.13): who invites, a visit's effects, the week's limit, the facility. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { mondayOf } from '@etoile/core';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { content } from './content.ts';
import type { ActionData, DayData, FinanceData, SceneCatalog, StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));

describe('intimate spots (ADR-018)', () => {
  it('a main close enough invites; going raises her affinity, eases her fatigue, once a week; the facility opens the next room', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) })).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270311', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1', settings: { fanService: 3, romance: 1, display: 'FULL' } }, db);
    // Every main at level 4: all the rooms' lowest levels are met.
    await db.execBatch([
      { sql: "INSERT OR REPLACE INTO relationships (player_id, points, level) SELECT player_id, 100, 4 FROM characters WHERE role = 'MAIN' AND player_id IS NOT NULL" },
      { sql: "UPDATE players SET season_fatigue = 30 WHERE player_id IN (SELECT player_id FROM characters WHERE role = 'MAIN')" },
    ]);
    const stage = async () => ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    let s = await stage();
    // At level 1 only the sauna is open; the other rooms say which level opens them.
    expect(s.venues?.facility.map((v) => [v.id, v.locked ?? null])).toEqual([
      ['sauna', null],
      ['pool', 'FACILITY'],
      ['jacuzzi', 'FACILITY'],
      ['massage', 'FACILITY'],
    ]);
    // The night pool is no longer a spot the GM asks to (it moved to the intimate spots).
    expect(s.outing?.spots.some((x) => x.id === 'night_pool')).toBe(false);
    let visited: { partner: string; date: string } | undefined;
    for (let i = 0; i < 40 && !visited; i++) {
      s = await stage();
      if (s.event) await runJob({ kind: 'chooseEvent' }, db);
      s = await stage();
      const sauna = s.venues?.facility.find((v) => v.id === 'sauna');
      const her = sauna?.present.find((p) => p.invites);
      if (!s.calendar.actionSlot || !her) {
        await runJob({ kind: 'advanceDay' }, db);
        continue;
      }
      const [before] = await db.query('SELECT points FROM relationships WHERE player_id = ?', [Number(her.playerId.slice(1))]);
      await runJob({ kind: 'visitVenue', venue: 'sauna', partner: her.playerId }, db);
      // The scene waits on the stage (T13-02): four lines, one declining choice; the same after a reload.
      const scene = (await stage()).venueScene!;
      expect(scene.title).toBe('サウナ');
      expect(scene.lines.map((l) => l.speaker)).toEqual(['NARRATION', 'A', 'A', 'GM']);
      expect(scene.choices.filter((c) => c.decline)).toHaveLength(1);
      expect((await stage()).venueScene).toEqual(scene);
      // The scene photo (T13-03): filed by her content key; the one shown is kept for the visit.
      expect(scene.character?.key).toMatch(/^[a-z]+$/);
      expect(scene.photo).toBeUndefined();
      const photo = 'a'.repeat(64);
      await runJob({ kind: 'venuePhoto', hash: photo }, db);
      expect((await stage()).venueScene?.photo).toBe(photo);
      await expect(runJob({ kind: 'venuePhoto', hash: '../x' }, db)).rejects.toThrow();
      const r = ((await runJob({ kind: 'chooseVenue', choice: 'warm' }, db)) as { data: ActionData }).data;
      const A = content().relationship.affinity;
      expect(r.outcome?.lines[0]).toMatchObject({ kind: 'AFFINITY', points: A.M + A.S });
      expect(r.outcome?.reply[0]?.speaker).toBe('A');
      expect(r.place).toBe('sauna');
      expect(r.day).toBeDefined();
      expect((await stage()).venueScene).toBeUndefined();
      const [after] = await db.query('SELECT points FROM relationships WHERE player_id = ?', [Number(her.playerId.slice(1))]);
      expect(Number(after!['points']) - Number(before!['points'])).toBe(A.M + A.S);
      const [p] = await db.query('SELECT season_fatigue FROM players WHERE player_id = ?', [Number(her.playerId.slice(1))]);
      expect(Number(p!['season_fatigue'])).toBe(30 - content().venues.rules.fatigueRecover);
      const [log] = await db.query("SELECT action FROM day_log ORDER BY date DESC, slot DESC LIMIT 1");
      expect(log!['action']).toBe('VENUE');
      visited = { partner: her.playerId, date: s.calendar.date };
    }
    expect(visited).toBeDefined();
    // The same week: she does not invite again; a visit without her invitation is refused.
    const monday = mondayOf(visited!.date);
    for (let i = 0; i < 6; i++) {
      s = await stage();
      if (s.event) await runJob({ kind: 'chooseEvent' }, db);
      s = await stage();
      if (mondayOf(s.calendar.date) !== monday) break;
      if (s.calendar.actionSlot) {
        const all = [...(s.venues?.facility ?? []), ...(s.venues?.outside ?? [])];
        expect(all.some((v) => v.present.some((p) => p.playerId === visited!.partner && p.invites))).toBe(false);
        await expect(runJob({ kind: 'visitVenue', venue: 'sauna', partner: visited!.partner }, db)).rejects.toThrow();
      }
      ((await runJob({ kind: 'advanceDay' }, db)) as { data: DayData }).data;
    }
    // The recovery facility: ordering the next level books its cost; at level 2 the pool opens.
    // The scene photos' catalog: the mains, and every spot at fan service 3.
    const cat = ((await runJob({ kind: 'sceneCatalog' }, db)) as { data: SceneCatalog }).data;
    expect(cat.venues.map((v) => v.id)).toEqual(['sauna', 'pool', 'jacuzzi', 'massage', 'nightpool', 'spa']);
    expect(cat.characters.some((c) => c.key === 'eva' && c.firstName === 'Eva')).toBe(true);
    // The study photos (T17-02): every tier, the last one too, at fan service 3.
    expect(cat.studyCap).toBe(4);
    // The scene photo's prompt (T13-04): the place's sheet, her looks and the save's FACE SHEET.
    await db.execBatch([{ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('faceSheet:eva', 'soft oval face, green eyes')" }]);
    const prompt = ((await runJob({ kind: 'scenePrompt', character: 'eva', venue: 'sauna', seed: 'x' }, db)) as { data: string }).data;
    const sauna = content().venues.venues.find((v) => v.id === 'sauna')!;
    expect(prompt.startsWith(content().venues.photo.attach)).toBe(true);
    expect(prompt).toContain(`PLACE: ${sauna.photo.setting}`);
    expect(prompt).toContain('FACE SHEET (keep this exact face): soft oval face, green eyes');
    expect(prompt).toContain('fan-service level 2 of 3');
    const towel = ((await runJob({ kind: 'scenePrompt', character: 'eva', venue: 'spa', seed: 'x' }, db)) as { data: string }).data;
    expect(towel).toContain('a bath towel wrapped securely');
    const f = ((await runJob({ kind: 'finance' }, db)) as { data: FinanceData }).data;
    expect(f.recovery).toMatchObject({ level: 1, max: 4, upkeep: 0, venues: ['サウナ'] });
    const g = ((await runJob({ kind: 'upgradeRecovery' }, db)) as { data: FinanceData }).data;
    expect(g.recovery.upgrading?.to).toBe(2);
    expect(g.cash).toBeLessThan(f.cash);
    await db.execBatch([{ sql: "UPDATE facilities SET level = 2, upgrading_to = NULL, complete_turn_index = NULL WHERE kind = 'RECOVERY'" }]);
    s = await stage();
    expect(s.venues?.facility.find((v) => v.id === 'pool')?.locked).toBeUndefined();
  });

  it("the save's fan-service setting closes the spots above it", { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) })).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270312', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1', settings: { fanService: 1, romance: 1, display: 'FULL' } }, db);
    let s = ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    while (!s.calendar.actionSlot) {
      await runJob({ kind: 'advanceDay' }, db);
      s = ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    }
    expect([...s.venues!.facility, ...s.venues!.outside].every((v) => v.locked === 'FAN_SERVICE' && v.present.length === 0)).toBe(true);
    // No place's photos are shown either (docs/11 §12).
    const cat = ((await runJob({ kind: 'sceneCatalog' }, db)) as { data: SceneCatalog }).data;
    expect(cat.venues).toEqual([]);
    // The study photos of tier 1 only (T17-02); none at the minimal display.
    expect(cat.studyCap).toBe(1);
    await db.execBatch([{ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('display', 'MINIMAL')" }]);
    expect(((await runJob({ kind: 'sceneCatalog' }, db)) as { data: SceneCatalog }).data.studyCap).toBe(0);
  });
});
