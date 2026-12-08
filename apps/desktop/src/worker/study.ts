/**
 * Studying together (ADR-023, docs/02 §10.13, T17-03): what the study session needs of the open
 * save — the highest study-photo tier the settings show (0 closes it), the save's seed and date for
 * the photos' display stream, the 16 mains with their faces, and the one chosen: her picture in
 * casual clothes (the costume fallback), her personality, level and dating (the lines, T17-04).
 * It gives nothing: no points and no affinity of its own (the answers count as any session's).
 * @see docs/02_gdd.md §10.13, docs/11_art_pipeline.md §13
 */
import { turnState, type SqlExecutor } from '@etoile/persistence';
import { stageVariant, studyLinesFor, studyTierCap, type Appearance, type PlayerArt } from '@etoile/core';
import type { StudyData } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { chosenOutfit, unlockedOutfits } from './costumes.ts';
import { castView, eventSettings } from './events.ts';
import { mainVariants } from './stage.ts';
import { variantOutfit } from '@etoile/core';

/** A small stable number from a content id (the portrait of a main character not in this save). */
function seedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/** Her casual (or chosen) outfit's picture, when she has one apart from the base picture. */
async function costumeOf(db: SqlExecutor, id: number, base: PlayerArt | undefined): Promise<PlayerArt | undefined> {
  const all = await mainVariants(db, id);
  const have = await unlockedOutfits(db, id);
  const mains = new Map([...all].filter(([v]) => !variantOutfit(v) || have.has(variantOutfit(v))));
  const v = stageVariant(new Set(mains.keys()), 'CASUAL', 'NORMAL', await chosenOutfit(db, id));
  const art = v ? mains.get(v) : undefined;
  return art ? { ...base, MAIN: art } : undefined;
}

/**
 * The study session's data (docs/02 §10.13): `cap` 0 at fan service 0 or the 「最小」 display.
 * `key` names the one to study with (a main's content id).
 * @see docs/02 §10.13, docs/11 §13
 */
export async function studyData(db: SqlExecutor, key?: string): Promise<StudyData> {
  const settings = await eventSettings(db);
  const st = await turnState(db);
  const [cal] = await db.query('SELECT date FROM calendar_state WHERE id = 1');
  const rows = await db.query(
    `SELECT c.content_key, p.player_id, p.personality, COALESCE(r.level, 1) AS level,
            EXISTS (SELECT 1 FROM story_flags f WHERE f.scope = 'P' || p.player_id AND f.flag = 'dating') AS dating
       FROM characters c JOIN players p ON p.player_id = c.player_id LEFT JOIN relationships r ON r.player_id = p.player_id
      ORDER BY c.content_key`,
  );
  const here = new Map(rows.map((r) => [String(r['content_key']), r]));
  const mains = content().characters.filter((c) => c.role === 'MAIN');
  const characters = [];
  let her: StudyData['her'];
  for (const c of mains) {
    const r = here.get(c.id);
    const id = r ? Number(r['player_id']) : undefined;
    const cast = id !== undefined ? (await castView(db, { A: `P${id}` }))['A'] : undefined;
    const who =
      cast ??
      { playerId: '', name: c.nicknameJa, portrait: { seed: seedOf(c.id), appearance: c.appearance as Appearance }, ...(c.jersey !== undefined ? { jersey: c.jersey } : {}) };
    characters.push({ key: c.id, name: c.nicknameJa, who });
    if (c.id === key) {
      const costume = id !== undefined && cast ? await costumeOf(db, id, cast.art) : undefined;
      const personality = String(r?.['personality'] ?? c.personality);
      const level = r ? Number(r['level']) : 1;
      const dating = r ? Number(r['dating']) === 1 : false;
      her = {
        key: c.id,
        name: c.nicknameJa,
        who,
        ...(costume ? { costume } : {}),
        personality,
        level,
        dating,
        // Her lines (T17-04): her stage by affinity, dating and the settings; her own lines first.
        lines: studyLinesFor(content().studyLines, { key: c.id, personality, level, dating, romance: settings.romance, fanService: settings.fanService }),
      };
    }
  }
  return {
    cap: settings.display === 'MINIMAL' ? 0 : studyTierCap(settings.fanService),
    fanService: settings.fanService,
    romance: settings.romance,
    seed: st.masterSeed,
    date: String(cal?.['date'] ?? ''),
    characters,
    ...(her ? { her } : {}),
  };
}
