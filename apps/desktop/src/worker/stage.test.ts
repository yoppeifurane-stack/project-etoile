/** The stage's data (T6-05, docs/06 §4.0): the scene, who stands on it, the notices. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LOCATIONS } from '@etoile/core';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { AlbumData, CharactersData, StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('the stage (T6-05)', () => {
  it('a scene each slot, a main character of the roster on it, not the same one every slot', { timeout: 120_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const stage = async () => ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    // The GM has talked once: the stage is drawn (until then it is the lead's, below).
    await db.execBatch([{ sql: "INSERT INTO story_flags (scope, flag, value) VALUES ('GLOBAL', 'first_talk', 1)", params: [] }]);
    const mains = (await db.query("SELECT content_key FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id WHERE t.is_user = 1")).map((r) => String(r['content_key']));
    expect(mains.length).toBeGreaterThan(0);
    const who: string[] = [];
    for (let i = 0; i < 16; i++) {
      const s = await stage();
      expect(LOCATIONS).toContain(s.scene.location);
      expect(s.scene.key).toBe(`${s.scene.location}.${s.scene.time}.${s.scene.weather}`);
      expect(s.cash).toBeGreaterThan(0);
      expect(s.character).toBeDefined();
      expect(mains).toContain(s.character!.id);
      who.push(s.character!.id);
      // The same slot shows the same scene and the same character.
      expect((await stage()).character!.id).toBe(s.character!.id);
      await runJob({ kind: 'advanceDay' }, db);
    }
    expect(new Set(who).size).toBeGreaterThan(1);
  });
});

describe('the lead (T7-11, ADR-011)', () => {
  it('a new game opens with her event; the stage is hers until the first talk; her number is 12', { timeout: 120_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const stage = async () => ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    const first = await stage();
    expect(first.event?.id).toBe('eva_opening');
    expect(first.character?.id).toBe('eva');
    await runJob({ kind: 'chooseEvent', choice: 'together' }, db);
    for (let i = 0; i < 4; i++) {
      const s = await stage();
      if (s.event) await runJob({ kind: 'chooseEvent', ...(s.event.choices[0] ? { choice: s.event.choices[0].id } : {}) }, db);
      else if (s.calendar.actionSlot) break;
      else await runJob({ kind: 'advanceDay' }, db);
    }
    const s = await stage();
    expect(s.character?.id).toBe('eva');
    expect(s.character?.jersey).toBe(12);
    const [sophie] = await db.query("SELECT p.jersey_no AS jersey FROM players p JOIN characters c ON c.player_id = p.player_id WHERE c.content_key = 'sophie'");
    expect(Number(sophie!['jersey'])).toBe(81);
    const nums = (await db.query('SELECT p.jersey_no AS jersey FROM players p JOIN teams t ON t.team_id = p.team_id WHERE t.is_user = 1')).map((r) => Number(r['jersey']));
    expect(new Set(nums).size).toBe(nums.length);
    await runJob({ kind: 'stageAction', action: 'TALK' }, db);
    const [flag] = await db.query("SELECT 1 AS x FROM story_flags WHERE scope = 'GLOBAL' AND flag = 'first_talk'");
    expect(flag).toBeDefined();
  });
});

describe('the stage picture and the album (T6-07)', () => {
  it('the outfit of the day, else the base picture; each picture shown goes into the album once', { timeout: 120_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const ids = (await db.query("SELECT c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id WHERE t.is_user = 1")).map((r) => Number(r['player_id']));
    const slot = (id: number, variant: string, hash: string) => ({
      sql: `INSERT INTO player_visual_slots (player_id, slot, variant, version, asset_hash, crop_json, active, created_turn_index) VALUES (?, 'MAIN', ?, 1, ?, NULL, 1, 0)`,
      params: [id, variant, hash],
    });
    // Every main character: a base picture and a casual outfit (hashes by player).
    await db.execBatch(ids.flatMap((id) => [slot(id, '', `base${id}`), slot(id, 'CASUAL', `casual${id}`), slot(id, 'PRACTICE', `practice${id}`), slot(id, 'FREE_2', `free${id}`)]));
    // The casual outfit is hers from Lv2 (docs/02 §11.4, T6-15); FREE_2 (bought with étoiles) is not, so it never shows.
    await db.execBatch(ids.map((id) => ({ sql: 'INSERT OR REPLACE INTO relationships (player_id, points, level) VALUES (?, 20, 2)', params: [id] })));
    const seen = new Map<string, string>();
    for (let i = 0; i < 6; i++) {
      const s = ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
      const pid = Number(s.character!.playerId.slice(1));
      const dress = s.calendar.kind === 'PRACTICE' && s.calendar.slot === 'DAY' ? 'practice' : 'casual';
      expect(s.character!.art?.MAIN?.hash).toBe(`${dress}${pid}`);
      seen.set(`${dress}${pid}`, s.character!.id);
      await runJob({ kind: 'advanceDay' }, db);
    }
    const album = ((await runJob({ kind: 'album' }, db)) as { data: AlbumData }).data;
    const inAlbum = album.characters.flatMap((c) => c.pictures.map((p) => [p.hash, c.id] as const));
    expect(new Map(inAlbum)).toEqual(seen);
    expect(inAlbum.length).toBe(seen.size);
    // The album's events are not checked here: the days may start an event of their own (T6-18).
  });
});

describe('the characters (T6-08)', () => {
  it('sixteen unique characters, the main nine first and on the user club; the generated players without them', { timeout: 120_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const d = ((await runJob({ kind: 'characters' }, db)) as { data: CharactersData }).data;
    expect(d.unique).toHaveLength(16);
    expect(d.unique.slice(0, 9).every((c) => c.role === 'MAIN' && c.club?.abbr === d.userClub.abbr && c.playerId && c.portrait)).toBe(true);
    const rivals = d.unique.slice(9);
    expect(rivals.every((c) => c.role === 'RIVAL' && c.club && c.club.abbr !== d.userClub.abbr && c.playerId)).toBe(true);
    expect(rivals.find((c) => c.id === 'valeria')!.profile.rivalOf).toBe('エヴァ');
    expect(d.unique.find((c) => c.id === 'sophie')!.profile.speaksFrench).toBe(true);
    const ids = new Set(d.unique.map((c) => c.playerId));
    expect(d.generated.length).toBeGreaterThan(30);
    expect(d.generated.some((g) => ids.has(g.playerId))).toBe(false);
  });
});
