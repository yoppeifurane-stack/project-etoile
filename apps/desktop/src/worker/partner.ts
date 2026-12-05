/**
 * The learning partner (docs/02 §10.8, T6-14): a French speaker of the user's club (a unique
 * character whose language is French, or a player from a French-speaking region) the GM names.
 * She appears on the learning screen, a session with her gives affinity once a game day (with the
 * character layer shown), and her own events bring back a word the user learned.
 * @see docs/02_gdd.md §10.8
 */
import type { SqlExecutor } from '@etoile/persistence';
import { stageVariant, variantOutfit, type PlayerArt } from '@etoile/core';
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

/** The regions whose language is French (`generation.json`). */
const frenchRegions = () => content().generation.profile.regions.filter((r) => r.lang === 'fr').map((r) => r.id);

/** The user's French speakers (engine ids), unique characters first. */
async function speakers(db: SqlExecutor): Promise<{ id: string; name: string; position: string; level: number; unique: boolean }[]> {
  const french = new Set(content().characters.filter((c) => c.nativeLang === 'fr').map((c) => c.id));
  const names = new Map(content().characters.map((c) => [c.id, c.nicknameJa]));
  const regions = frenchRegions();
  const rows = await db.query(
    `SELECT p.player_id, p.first_name, p.position, p.region, c.content_key, COALESCE(r.level, 1) AS level
       FROM players p JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1
       LEFT JOIN characters c ON c.player_id = p.player_id LEFT JOIN relationships r ON r.player_id = p.player_id
      WHERE p.status = 'ACTIVE' ORDER BY (c.content_key IS NULL), p.player_id`,
  );
  return rows
    .filter((r) => (r['content_key'] !== null ? french.has(String(r['content_key'])) : regions.includes(String(r['region']))))
    .map((r) => ({
      id: `P${String(r['player_id'])}`,
      name: (r['content_key'] !== null ? names.get(String(r['content_key'])) : undefined) ?? String(r['first_name']),
      position: String(r['position']),
      level: Number(r['level']),
      unique: r['content_key'] !== null,
    }));
}

/** The named partner, if she is still one of the user's French speakers. */
export async function learningPartner(db: SqlExecutor): Promise<string | undefined> {
  const id = await setting(db, 'learningPartner');
  if (!id) return undefined;
  return (await speakers(db)).some((s) => s.id === id) ? id : undefined;
}

/** The learning screen's partner, the ones the GM may name, and whether today's affinity is given. @see docs/02 §10.8 */
export async function partnerData(db: SqlExecutor): Promise<PartnerData> {
  const choices = await speakers(db);
  const id = await learningPartner(db);
  const [cal] = await db.query('SELECT date FROM calendar_state WHERE id = 1');
  const today = String(cal?.['date'] ?? '');
  const cast = id ? (await castView(db, { A: id }))['A'] : undefined;
  const [ck] = id ? await db.query('SELECT content_key FROM characters WHERE player_id = ?', [Number(id.slice(1))]) : [];
  const sets = content().partnerLines.sets;
  const talk = sets[String(ck?.['content_key'] ?? '')] ?? sets['default']!;
  return {
    choices: choices.map((c) => ({ playerId: c.id, name: c.name, position: c.position, level: c.level, unique: c.unique })),
    ...(cast ? { partner: cast } : {}),
    givenToday: (await setting(db, 'partnerDay')) === today,
    affinityOn: (await setting(db, 'display')) !== 'MINIMAL',
    lines: content().relationship.partner.lines,
    talk,
    faces: id && cast ? await partnerFaces(db, id, cast.art) : {},
  };
}

/** Names the partner (null: none). */
export async function setLearningPartner(db: SqlExecutor, player: string | null): Promise<PartnerData> {
  if (player === null) await db.execBatch([{ sql: "DELETE FROM game_settings WHERE key = 'learningPartner'" }]);
  else {
    if (!(await speakers(db)).some((s) => s.id === player)) throw new Error(`${player} cannot be the learning partner`);
    await db.execBatch([{ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('learningPartner', ?)", params: [player] }]);
  }
  return partnerData(db);
}

/**
 * A learning session finished with the partner: her affinity, once a game day, when the
 * character layer is shown (docs/02 §10.8 「設定ON時」).
 * @see docs/02 §10.8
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

