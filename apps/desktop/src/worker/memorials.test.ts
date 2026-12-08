/** Memorial pictures (T6-13, docs/02 §11.11): the milestones found once each, the prompt, the import, the style. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { content } from './content.ts';
import type { AlbumData, CharactersData, DayData, MemorialData, StageData } from '../ipc/protocol.ts';
import { eventMemorial } from './memorials.ts';
import { datingFromLog } from './events.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('memorials (T6-13)', () => {
  it('a bond at Lv5 and a finished story make prompts once; the picture joins the album; the style rewrites the prompts', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270302', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const [ch] = await db.query(
      `SELECT c.player_id, c.content_key FROM characters c JOIN players p USING (player_id) JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1 ORDER BY c.player_id LIMIT 1`,
    );
    const id = Number(ch!['player_id']);
    await db.execBatch([
      { sql: 'INSERT OR REPLACE INTO relationships (player_id, points, level) VALUES (?, 999, 5)', params: [id] },
      { sql: "INSERT INTO story_flags (scope, flag, value) VALUES (?, 'story_complete', 1)", params: [`P${id}`] },
    ]);
    const d = ((await runJob({ kind: 'advanceDay' }, db)) as { data: DayData }).data;
    // The first chapter's picture (T19-02) comes with the save's first slot too.
    expect(d.memorials?.map((m) => m.kind).filter((k) => k !== 'CHAPTER').sort()).toEqual(['BOND5', 'FINALE']);
    const again = ((await runJob({ kind: 'advanceDay' }, db)) as { data: DayData }).data;
    expect(again.memorials).toBeUndefined();
    let m = ((await runJob({ kind: 'memorials' }, db)) as { data: MemorialData }).data;
    // Her own two (the first chapter's is the club's, T19-02).
    const own = (xs: MemorialData['items']) => xs.filter((x) => x.kind !== 'CHAPTER');
    expect(own(m.items)).toHaveLength(2);
    for (const x of own(m.items)) {
      expect(x.prompt).toMatch(/all characters are adults/);
      expect(x.prompt).toMatch(/adult woman, \d+ years old/);
      expect(x.hash).toBeUndefined();
    }
    // A unique character is drawn by her own looks (T7-11).
    const looks = content().characters.find((c) => c.id === String(ch!['content_key']))!.looks.en!;
    expect(own(m.items).every((x) => x.prompt.includes(looks))).toBe(true);
    const bond = m.items.find((x) => x.kind === 'BOND5')!;
    m = ((await runJob({ kind: 'setMemorialImage', id: bond.id, hash: 'f'.repeat(64) }, db)) as { data: MemorialData }).data;
    expect(m.items.find((x) => x.id === bond.id)?.hash).toBe('f'.repeat(64));
    const album = ((await runJob({ kind: 'album' }, db)) as { data: AlbumData }).data;
    const pics = album.characters.find((c) => c.id === String(ch!['content_key']))?.pictures ?? [];
    expect(pics.some((p) => p.kind === 'MEMORIAL')).toBe(true);
    // The character book (T21-01): her memorials with and without a picture, her base art and outfits.
    await db.execBatch([
      { sql: "INSERT INTO player_visual_slots (player_id, slot, variant, version, asset_hash, crop_json, active, created_turn_index) VALUES (?, 'MAIN', '', 1, ?, NULL, 1, 0), (?, 'MAIN', 'CASUAL.SMILE', 1, ?, NULL, 1, 0)", params: [id, 'a'.repeat(64), id, 'b'.repeat(64)] },
    ]);
    const book = ((await runJob({ kind: 'album' }, db)) as { data: AlbumData }).data.book!;
    expect(book).toHaveLength(content().characters.filter((c) => c.role === 'MAIN').length);
    const mine = book.find((b) => b.key === String(ch!['content_key']))!;
    expect(mine.memorials.filled).toBe(1);
    expect(mine.memorials.empty).toContain('FINALE');
    expect(mine.base).toEqual(['MAIN']);
    expect(mine.outfits.filter((o) => o.picture).map((o) => o.id)).toEqual(['CASUAL']);
    expect(mine.outfits).toHaveLength(content().costumes.outfits.length);
    m = ((await runJob({ kind: 'setStageMemorial', id: bond.id }, db)) as { data: MemorialData }).data;
    expect(m.onStage).toBe(bond.id);
    expect(((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data.memorial).toBe('f'.repeat(64));
    // An old save (template 1): its unused prompt takes the new default style; the used one stays.
    const oldBond = m.items.find((x) => x.id === bond.id)!.prompt;
    const oldTemplate = [
      { sql: "UPDATE memorial_art SET prompt_en = 'old style' WHERE asset_hash IS NULL", params: [] },
      { sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('memorialTemplate', '1')", params: [] },
    ];
    await db.execBatch(oldTemplate);
    m = ((await runJob({ kind: 'memorials' }, db)) as { data: MemorialData }).data;
    const finale = m.items.find((x) => x.kind === 'FINALE')!.prompt;
    expect(finale.split('\n')[0]).toBe('ART STYLE — HYBRID REALISM');
    expect(finale).toMatch(/Team emblem: a small gold star/);
    expect(m.items.find((x) => x.id === bond.id)?.prompt).toBe(oldBond);
    m = ((await runJob({ kind: 'setMemorialStyle', style: 'flat watercolor' }, db)) as { data: MemorialData }).data;
    expect(m.style).toBe('flat watercolor');
    // The prompt not used yet follows the new style; the one with its picture keeps its own.
    expect(m.items.find((x) => x.kind === 'FINALE')?.prompt.split('\n')[0]).toBe('flat watercolor');
    expect(m.items.find((x) => x.kind === 'BOND5')?.prompt.split('\n')[0]).not.toBe('flat watercolor');
    // A new template later never replaces the user's own style.
    await db.execBatch(oldTemplate);
    m = ((await runJob({ kind: 'memorials' }, db)) as { data: MemorialData }).data;
    expect(m.items.find((x) => x.kind === 'FINALE')?.prompt.split('\n')[0]).toBe('flat watercolor');
  });
});

describe('the team milestones (T7-11, ADR-011)', () => {
  it('the first win: the lead and the two closest to the GM', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270303', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    await db.execBatch([
      {
        sql: `UPDATE matches SET status = 'FINAL', home_score = 21, away_score = 3 WHERE match_id =
                (SELECT match_id FROM matches WHERE home_team_id = (SELECT team_id FROM teams WHERE is_user = 1) ORDER BY match_id LIMIT 1)`,
        params: [],
      },
    ]);
    const d = ((await runJob({ kind: 'advanceDay' }, db)) as { data: DayData }).data;
    expect(d.memorials?.some((x) => x.kind === 'FIRST_WIN')).toBe(true);
    const m = ((await runJob({ kind: 'memorials' }, db)) as { data: MemorialData }).data;
    const win = m.items.find((x) => x.kind === 'FIRST_WIN')!;
    expect(win.names).toHaveLength(3);
    expect(win.names[0]).toBe('エヴァ');
    expect(win.prompt).toContain(content().characters.find((c) => c.id === 'eva')!.looks.en!);
  });
});

describe('romance memorials, the FACE SHEET and event pictures (T7-17)', () => {
  it('the confession and a year of dating make memorials; the face sheet goes into the prompts', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270304', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const [ch] = await db.query(
      `SELECT c.player_id, c.content_key FROM characters c JOIN players p USING (player_id) JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1 WHERE c.role = 'MAIN' ORDER BY c.player_id LIMIT 1`,
    );
    const id = Number(ch!['player_id']);
    const key = String(ch!['content_key']);
    await db.execBatch([{ sql: "INSERT INTO story_flags (scope, flag, value) VALUES (?, 'dating', 20250301)", params: [`P${id}`] }]);
    const d = ((await runJob({ kind: 'advanceDay' }, db)) as { data: DayData }).data;
    expect(d.memorials?.map((m) => m.kind).filter((k) => k !== 'CHAPTER').sort()).toEqual(['CONFESSION', 'DATING_1Y']);
    // The FACE SHEET: written into the prompts not used yet, and shown on her profile.
    const chars = ((await runJob({ kind: 'setFaceSheet', id: key, text: '  soft oval face,\n high cheekbones ' }, db)) as { data: CharactersData }).data;
    expect(chars.unique.find((c) => c.id === key)?.profile.faceSheet).toBe('soft oval face, high cheekbones');
    let m = ((await runJob({ kind: 'memorials' }, db)) as { data: MemorialData }).data;
    expect(m.items.every((x) => x.prompt.includes('FACE SHEET (keep this exact face): soft oval face, high cheekbones'))).toBe(true);
    // The assistant GM's (T9-08): kept in the save as hers; not in the memorial prompts.
    const staff = ((await runJob({ kind: 'setFaceSheet', id: 'assistant', text: ' narrow face ' }, db)) as { data: CharactersData }).data;
    expect(staff.staff.faceSheet).toBe('narrow face');
    await expect(runJob({ kind: 'setFaceSheet', id: 'nobody', text: 'x' }, db)).rejects.toThrow(/no character/);
    await runJob({ kind: 'setFaceSheet', id: key, text: '' }, db);
    m = ((await runJob({ kind: 'memorials' }, db)) as { data: MemorialData }).data;
    expect(m.items.some((x) => x.prompt.includes('narrow face'))).toBe(false);
    expect(m.items.some((x) => x.prompt.includes('FACE SHEET'))).toBe(false);
    // An event picture: the event's own scene, its title in the list.
    const e = content().events.find((x) => x.art) ?? { id: 'romance_anniversary', titleJa: 'ふたりの記念日' };
    await eventMemorial(db, e.id, [id], '2027-03-02', 'clear');
    m = ((await runJob({ kind: 'memorials' }, db)) as { data: MemorialData }).data;
    const pic = m.items.find((x) => x.kind === 'EVENT')!;
    expect(pic.title).toBe(e.titleJa);
    expect(pic.prompt).toMatch(/all characters are adults/);
  });
  it('an old save: a confession accepted before dating existed becomes dating from its day', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270305', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const conf = content().events.find((x) => x.id.endsWith('_date_06'))!;
    const yes = conf.choices.find((c) => !c.decline)!;
    await db.execBatch([
      { sql: `INSERT INTO event_log (event_id, date, slot, cast_json, choice, refused, effects_json) VALUES (?, '2027-02-14', 'NIGHT', '{"A":"P42"}', ?, 0, '{}')`, params: [conf.id, yes.id] },
      { sql: `INSERT INTO event_log (event_id, date, slot, cast_json, choice, refused, effects_json) VALUES (?, '2027-02-15', 'NIGHT', '{"A":"P43"}', 'as_is', 0, '{}')`, params: [conf.id] },
    ]);
    await datingFromLog(db);
    const rows = await db.query("SELECT scope, value FROM story_flags WHERE flag = 'dating' ORDER BY scope");
    expect(rows.map((r) => [r['scope'], Number(r['value'])])).toEqual([['P42', 20270214]]);
  });
});
