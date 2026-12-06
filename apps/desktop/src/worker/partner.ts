/**
 * The learning partner (docs/02 §10.8, T6-14; ADR-016, T12-07): any of the main characters, chosen
 * in learning.db for every save (this save keeps a copy, `learningPartnerKey`). She appears on the
 * learning screen; when she plays in this save, a session with her gives affinity once a game day
 * (with the character layer shown) and her own events bring back a word the user learned.
 * @see docs/02_gdd.md §10.8, §10.10
 */
import type { SqlExecutor } from '@etoile/persistence';
import { stageVariant, variantOutfit, type Appearance, type PlayerArt } from '@etoile/core';
import type { EventOutcome, PartnerData, PartnerFace } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { chosenOutfit, unlockedOutfits } from './costumes.ts';
import { addAffinity, castView } from './events.ts';
import { mainVariants } from './stage.ts';

const FACES: readonly PartnerFace[] = ['NORMAL', 'SMILE', 'SHY', 'SURPRISED', 'FRUSTRATED'];

/**
 * Her picture for each expression (T9-01): studying is a casual evening, so the outfit she was
 * dressed in, else casual, then the expression of that outfit or of the base picture
 * (`stageVariant`, docs/11 §3.2), else the base picture.
 * @see docs/11 §3.2, docs/06 §4.15
 */
async function partnerFaces(db: SqlExecutor, playerId: string, base: PlayerArt | undefined): Promise<PartnerData['faces']> {
  const id = Number(playerId.slice(1));
  const all = await mainVariants(db, id);
  const have = await unlockedOutfits(db, id);
  const mains = new Map([...all].filter(([v]) => !variantOutfit(v) || have.has(variantOutfit(v))));
  const chosen = await chosenOutfit(db, id);
  const out: Partial<Record<PartnerFace, PlayerArt>> = {};
  for (const f of FACES) {
    const shown = mains.get(stageVariant(new Set(mains.keys()), 'CASUAL', f, chosen));
    const art = shown ? { ...base, MAIN: shown } : base;
    if (art) out[f] = art;
  }
  return out;
}


async function setting(db: SqlExecutor, key: string): Promise<string | undefined> {
  const [r] = await db.query('SELECT value FROM game_settings WHERE key = ?', [key]);
  return r ? String(r['value']) : undefined;
}

/** A small stable number from a content id (the portrait of a main character not in this save). */
function seedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/** The main characters (ADR-017: 16), each with her player in this save, if any. */
async function mains(db: SqlExecutor): Promise<{ key: string; name: string; position: string; playerId?: string; active: boolean; onClub: boolean; level: number }[]> {
  const rows = await db.query(
    `SELECT c.content_key, p.player_id, p.status, t.is_user, COALESCE(r.level, 1) AS level
       FROM characters c JOIN players p ON p.player_id = c.player_id
       LEFT JOIN teams t ON t.team_id = p.team_id LEFT JOIN relationships r ON r.player_id = p.player_id`,
  );
  const here = new Map(rows.map((r) => [String(r['content_key']), r]));
  return content()
    .characters.filter((c) => c.role === 'MAIN')
    .map((c) => {
      const r = here.get(c.id);
      return {
        key: c.id,
        name: c.nicknameJa,
        position: c.position,
        ...(r ? { playerId: `P${String(r['player_id'])}` } : {}),
        active: r !== undefined && r['status'] === 'ACTIVE',
        onClub: r !== undefined && r['status'] === 'ACTIVE' && Number(r['is_user']) === 1,
        level: r ? Number(r['level']) : 1,
      };
    });
}

/**
 * The partner's player in this save, when she has one and plays (any club): the one whose
 * sessions give affinity and whose own events bring back a word (docs/02 §10.10).
 */
export async function learningPartner(db: SqlExecutor): Promise<string | undefined> {
  const key = await setting(db, 'learningPartnerKey');
  if (!key) return undefined;
  return (await mains(db)).find((m) => m.key === key && m.active)?.playerId;
}

/** The partner named before T12-07 in this save (a player id), as a content id. */
async function legacyKey(db: SqlExecutor): Promise<string | undefined> {
  const id = await setting(db, 'learningPartner');
  if (!id || (await setting(db, 'learningPartnerKey'))) return undefined;
  const [r] = await db.query('SELECT content_key FROM characters WHERE player_id = ?', [Number(id.slice(1))]);
  const key = r ? String(r['content_key']) : undefined;
  return key && content().characters.some((c) => c.id === key && c.role === 'MAIN') ? key : undefined;
}

/**
 * The learning screen's partner (ADR-016, T12-07): any of the main characters (on the club or
 * not; learning.db keeps the choice for every save, and the screen gives it here), her picture —
 * her player's in this save, else the portrait of her looks — whether a session gives affinity
 * (she plays in this save, the character layer shown, once a game day), and her lines.
 * `key` is learning.db's choice; undefined: not known yet (a partner named in this save before
 * T12-07 is offered back as `legacy`).
 * @see docs/02 §10.8, §10.10
 */
export async function partnerData(db: SqlExecutor, key?: string | null): Promise<PartnerData> {
  const legacy = key === undefined || key === null ? await legacyKey(db) : undefined;
  if (key !== undefined) await syncPartner(db, key);
  const all = await mains(db);
  const chosen = (await setting(db, 'learningPartnerKey')) ?? null;
  const me = chosen ? all.find((m) => m.key === chosen) : undefined;
  const def = chosen ? content().characters.find((c) => c.id === chosen) : undefined;
  const id = me?.active ? me.playerId : undefined;
  const [cal] = await db.query('SELECT date FROM calendar_state WHERE id = 1');
  const today = String(cal?.['date'] ?? '');
  const cast = id ? (await castView(db, { A: id }))['A'] : undefined;
  const absent =
    !cast && def?.appearance
      ? { playerId: '', name: def.nicknameJa, portrait: { seed: seedOf(def.id), appearance: def.appearance as Appearance }, ...(def.jersey !== undefined ? { jersey: def.jersey } : {}) }
      : undefined;
  const sets = content().partnerLines.sets;
  const talk = sets[chosen ?? ''] ?? sets['default']!;
  const shown = cast ?? absent;
  return {
    choices: all.map((m) => ({ key: m.key, name: m.name, position: m.position, level: m.level, onClub: m.onClub, here: m.active })),
    ...(chosen ? { key: chosen } : {}),
    ...(legacy ? { legacy } : {}),
    ...(shown ? { partner: shown } : {}),
    bonusHere: id !== undefined,
    givenToday: (await setting(db, 'partnerDay')) === today,
    affinityOn: (await setting(db, 'display')) !== 'MINIMAL',
    lines: content().relationship.partner.lines,
    talk,
    faces: id && cast ? await partnerFaces(db, id, cast.art) : {},
  };
}

/** Keeps this save's copy of learning.db's choice (a content id; null: none). */
async function syncPartner(db: SqlExecutor, key: string | null): Promise<void> {
  if (key !== null && !content().characters.some((c) => c.id === key && c.role === 'MAIN')) throw new Error(`${key} cannot be the learning partner`);
  if ((await setting(db, 'learningPartnerKey')) === (key ?? undefined)) return;
  const st =
    key === null
      ? [{ sql: "DELETE FROM game_settings WHERE key IN ('learningPartnerKey', 'learningPartner')" }]
      : [
          { sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('learningPartnerKey', ?)", params: [key] },
          { sql: "DELETE FROM game_settings WHERE key = 'learningPartner'" },
        ];
  await db.execBatch(st);
}

/** Names the partner (a main character's content id; null: none), as learning.db now has it. */
export async function setLearningPartner(db: SqlExecutor, key: string | null): Promise<PartnerData> {
  return partnerData(db, key);
}

/**
 * A learning session finished with the partner: her affinity, once a game day, when she plays in
 * this save and the character layer is shown (docs/02 §10.8 「設定ON時」, §10.10).
 * @see docs/02 §10.8, §10.10
 */
export async function partnerSession(db: SqlExecutor): Promise<{ data: PartnerData; outcome?: EventOutcome }> {
  const id = await learningPartner(db);
  const [cal] = await db.query('SELECT date FROM calendar_state WHERE id = 1');
  const today = String(cal?.['date'] ?? '');
  if (!id || (await setting(db, 'display')) === 'MINIMAL' || (await setting(db, 'partnerDay')) === today) return { data: await partnerData(db) };
  const points = content().relationship.partner.points;
  const a = await addAffinity(db, id, points);
  await db.execBatch([{ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('partnerDay', ?)", params: [today] }]);
  const data = await partnerData(db);
  return {
    data,
    outcome: { reply: [], refused: false, lines: [{ kind: 'AFFINITY', name: data.partner?.name ?? '', points, level: a.level, levelUp: a.levelUp }] },
  };
}
