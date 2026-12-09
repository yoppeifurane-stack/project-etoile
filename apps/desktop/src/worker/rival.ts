/**
 * The rival's ace (T22-03, docs/02 §17.8): a rival club's own character (`role: RIVAL`) on the
 * opponent's active roster, shown by face on 「今日の鍵」, in the main character's line the night
 * before, and in a cut-in for her big plays against the user's club.
 * @see docs/02_gdd.md §17.8
 */
import { clubArt, leagueClubs, playerBios, type SqlExecutor } from '@etoile/persistence';
import type { RivalAce } from '../ipc/protocol.ts';
import { content } from './content.ts';

/**
 * The rival characters on the clubs other than the user's: engine id → content key.
 * @see docs/02_gdd.md §17.8
 */
export async function rivalIdsOf(db: SqlExecutor): Promise<Map<string, string>> {
  const roles = new Map(content().characters.map((x) => [x.id, x.role]));
  const rows = await db.query(
    `SELECT c.content_key, c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id
      WHERE t.is_user = 0 AND p.status = 'ACTIVE' ORDER BY c.player_id`,
  );
  return new Map(rows.filter((r) => roles.get(String(r['content_key'])) === 'RIVAL').map((r) => [`P${Number(r['player_id'])}`, String(r['content_key'])]));
}

/**
 * The opponent's ace: the first (by player id) rival character on its active roster; none when it
 * has no rival character (most clubs) or it is the user's club.
 * @see docs/02_gdd.md §17.8
 */
export async function rivalAceOf(db: SqlExecutor, abbr: string): Promise<RivalAce | undefined> {
  const defs = new Map(content().characters.filter((x) => x.role === 'RIVAL').map((x) => [x.id, x]));
  const [row] = await db.query(
    `SELECT c.content_key, c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id
      WHERE t.abbr = ? AND t.is_user = 0 AND p.status = 'ACTIVE' AND c.content_key IN (${[...defs.keys()].map(() => '?').join(',') || "''"})
      ORDER BY c.player_id LIMIT 1`,
    [abbr, ...defs.keys()],
  );
  if (!row) return undefined;
  const id = `P${Number(row['player_id'])}`;
  const bio = (await playerBios(db, abbr)).get(id);
  const def = defs.get(String(row['content_key']));
  const club = (await leagueClubs(db)).find((x) => x.abbr === abbr);
  if (!bio || !def || !club) return undefined;
  const art = (await clubArt(db, abbr)).get(id);
  return {
    id: def.id,
    playerId: id,
    name: def.nicknameJa,
    position: bio.position,
    club: { abbr: club.abbr, name: club.name, colors: club.colors },
    portrait: { seed: bio.portraitSeed, appearance: bio.appearance },
    ...(art ? { art } : {}),
    ...(bio.jersey !== undefined ? { jersey: bio.jersey } : {}),
  };
}
