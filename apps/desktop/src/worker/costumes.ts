/**
 * Outfits (docs/02 §11.3, T6-15): the MAIN variants (docs/11 §3.2) a player of the user's club may
 * wear. Unlocked from the start, at an affinity level, by playing in a won Étoile Bowl, by an event,
 * or with étoiles (the learning wallet's overflow, spent like the other learning points:
 * docs/08 §11.1). A new outfit raises her popularity. The GM picks what she wears off duty.
 * Outfits never touch the game's abilities (docs/02 §11.3 【方針】).
 * @see docs/02_gdd.md §11.3, docs/11_art_pipeline.md §3.2
 */
import { turnState, type SqlExecutor, type SqlStatement } from '@etoile/persistence';
import type { WardrobeData } from '../ipc/protocol.ts';
import { content } from './content.ts';

const num = (id: string) => Number(id.slice(1));
const outfits = () => content().costumes.outfits;

/** The outfits a player has: those of the start and those unlocked. */
export async function unlockedOutfits(db: SqlExecutor, playerId: number): Promise<Set<string>> {
  const out = new Set(
    outfits()
      .filter((o) => o.unlock.type === 'BASE')
      .map((o) => o.id),
  );
  for (const r of await db.query('SELECT outfit FROM player_costumes WHERE player_id = ?', [
    playerId,
  ]))
    out.add(String(r['outfit']));
  // An affinity level's outfits are hers as soon as she reaches it (recorded with the next slot).
  const [r] = await db.query('SELECT level FROM relationships WHERE player_id = ?', [playerId]);
  const level = Number(r?.['level'] ?? 1);
  for (const o of outfits())
    if (o.unlock.type === 'LEVEL' && level >= o.unlock.level) out.add(o.id);
  return out;
}

/** The statements of new outfits (and their popularity). */
function unlock(
  rows: readonly { player: number; outfit: string; source: string }[],
  date: string,
): SqlStatement[] {
  const pop = content().costumes.popularity;
  return rows.flatMap((r) => [
    {
      sql: 'INSERT OR IGNORE INTO player_costumes (player_id, outfit, source, date) VALUES (?, ?, ?, ?)',
      params: [r.player, r.outfit, r.source, date],
    },
    {
      sql: 'UPDATE players SET popularity = MIN(100, popularity + ?) WHERE player_id = ?',
      params: [pop, r.player],
    },
  ]);
}

/**
 * The outfits reached since the last look: an affinity level, a won Étoile Bowl played in.
 * @see docs/02 §11.3, §11.4
 */
export async function syncCostumes(
  db: SqlExecutor,
  date: string,
  /** Whether a turn was processed (only then can a final have been won; T7-02: not every slot). */
  afterTurn = true,
): Promise<void> {
  const have = new Set(
    (await db.query('SELECT player_id, outfit FROM player_costumes')).map(
      (r) => `${String(r['player_id'])}:${String(r['outfit'])}`,
    ),
  );
  const fresh: { player: number; outfit: string; source: string }[] = [];
  const add = (player: number, outfit: string, source: string) => {
    if (!have.has(`${player}:${outfit}`)) {
      have.add(`${player}:${outfit}`);
      fresh.push({ player, outfit, source });
    }
  };
  const levels = await db.query(
    `SELECT r.player_id, r.level FROM relationships r JOIN players p ON p.player_id = r.player_id JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1
      WHERE p.status = 'ACTIVE' AND r.level >= 2 ORDER BY r.player_id`,
  );
  for (const o of outfits())
    if (o.unlock.type === 'LEVEL')
      for (const r of levels)
        if (Number(r['level']) >= o.unlock.level) add(Number(r['player_id']), o.id, 'LEVEL');
  const champion = outfits().filter((o) => o.unlock.type === 'CHAMPION');
  if (champion.length && afterTurn) {
    // Only the last final (T7-02): the ones before were unlocked when they were won.
    const user = '(SELECT team_id FROM teams WHERE is_user = 1)';
    const rows = await db.query(
      `SELECT DISTINCT s.player_id FROM match_player_stats s
        WHERE s.team_id = ${user} AND s.match_id IN (
          SELECT m.match_id FROM matches m WHERE m.turn_code = 'PO4' AND m.status = 'FINAL'
            AND m.season_id >= (SELECT current_season_id FROM save_meta WHERE id = 1) - 1
            AND ((m.home_team_id = ${user} AND m.home_score > m.away_score) OR (m.away_team_id = ${user} AND m.away_score > m.home_score)))
        ORDER BY s.player_id`,
    );
    for (const o of champion) for (const r of rows) add(Number(r['player_id']), o.id, 'CHAMPION');
  }
  if (fresh.length) await db.execBatch(unlock(fresh, date));
}

/** An event's outfits (`<playerId>:<outfit>`), for the event's batch. */
export function eventCostumes(list: readonly string[], date: string): SqlStatement[] {
  return unlock(
    list.map((x) => {
      const at = x.indexOf(':');
      return { player: num(x.slice(0, at)), outfit: x.slice(at + 1), source: 'EVENT' };
    }),
    date,
  );
}

/** The outfit the GM chose for her days off and nights (if she still has it). */
export async function chosenOutfit(db: SqlExecutor, playerId: number): Promise<string | undefined> {
  const [r] = await db.query('SELECT outfit FROM player_dress WHERE player_id = ?', [playerId]);
  return r ? String(r['outfit']) : undefined;
}

/** A player's wardrobe: every outfit, whether she has it, how to get it, whether a picture exists. @see docs/02 §11.3 */
export async function wardrobeData(db: SqlExecutor, player: string): Promise<WardrobeData> {
  const id = num(player);
  const have = await unlockedOutfits(db, id);
  const pictures = new Set(
    (
      await db.query(
        "SELECT variant FROM player_visual_slots WHERE player_id = ? AND slot = 'MAIN' AND active = 1",
        [id],
      )
    ).map((r) => String(r['variant']).split('.')[0]!),
  );
  const [mine] = await db.query(
    'SELECT 1 AS x FROM players p JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1 WHERE p.player_id = ?',
    [id],
  );
  const dress = await chosenOutfit(db, id);
  return {
    player,
    mine: Boolean(mine),
    ...(dress ? { dress } : {}),
    outfits: outfits().map((o) => ({
      id: o.id,
      name: o.nameJa,
      unlocked: have.has(o.id),
      picture: pictures.has(o.id),
      unlock: o.unlock,
      ...(o.months ? { months: o.months } : {}),
    })),
  };
}

/** Dresses her for days off and nights (null: as the day goes, docs/11 §3.2). */
export async function setDress(
  db: SqlExecutor,
  player: string,
  outfit: string | null,
): Promise<WardrobeData> {
  const id = num(player);
  if (outfit === null)
    await db.execBatch([{ sql: 'DELETE FROM player_dress WHERE player_id = ?', params: [id] }]);
  else {
    if (!(await unlockedOutfits(db, id)).has(outfit)) throw new Error(`${player} has no ${outfit}`);
    await db.execBatch([
      {
        sql: 'INSERT OR REPLACE INTO player_dress (player_id, outfit) VALUES (?, ?)',
        params: [id, outfit],
      },
    ]);
  }
  return wardrobeData(db, player);
}

/**
 * The second phase of buying an outfit with étoiles (docs/08 §11.1): checks the price and the
 * player, then the outfit, its popularity and the `learning_spends` row in one batch.
 * @see docs/02 §11.3, docs/08 §11.1
 */
export async function buyCostume(
  db: SqlExecutor,
  job: {
    readonly ref: string;
    readonly player: string;
    readonly outfit: string;
    readonly amount: number;
  },
): Promise<{ ok: boolean; reason?: string }> {
  const o = outfits().find((x) => x.id === job.outfit);
  if (!o || o.unlock.type !== 'ETOILE') return { ok: false, reason: 'NOT_FOR_SALE' };
  if (Math.abs(o.unlock.cost - job.amount) > 1e-9) return { ok: false, reason: 'COST' };
  const id = num(job.player);
  const [p] = await db.query(
    'SELECT t.team_id FROM players p JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1 WHERE p.player_id = ?',
    [id],
  );
  if (!p) return { ok: false, reason: 'BAD_TARGET' };
  if ((await unlockedOutfits(db, id)).has(job.outfit)) return { ok: false, reason: 'OWNED' };
  const st = await turnState(db);
  const [cal] = await db.query('SELECT date FROM calendar_state WHERE id = 1');
  await db.execBatch([
    ...unlock([{ player: id, outfit: job.outfit, source: 'ETOILE' }], String(cal?.['date'] ?? '')),
    {
      sql: `INSERT INTO learning_spends (ref, team_id, season_id, turn_index, point_type, amount, action, target_json, status)
            VALUES (?, ?, ?, ?, 'ETOILE', ?, 'COSTUME', ?, 'APPLIED')`,
      params: [
        job.ref,
        Number(p['team_id']),
        st.seasonId,
        st.turnIndex,
        o.unlock.cost,
        JSON.stringify({ player: job.player, outfit: job.outfit }),
      ],
    },
  ]);
  return { ok: true };
}
