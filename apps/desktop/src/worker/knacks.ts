/**
 * Knacks (docs/02 §11.10, T6-11): an event's knack goes to the ability the GM chose for the player
 * (else her nearest epiphany); at the top level the special training teaches it for sure.
 * @see docs/02_gdd.md §11.10
 */
import { epiphanyCandidates, knackLevel, knackTarget, takesKnack, type EpiphanyChance } from '@etoile/core';
import { loadTeam, type SqlExecutor } from '@etoile/persistence';
import { content } from './content.ts';

const num = (id: string) => Number(id.slice(1));

/** The abilities a player could still learn (the epiphany candidates, at any level). */
export async function knackCandidates(db: SqlExecutor, playerId: string): Promise<EpiphanyChance[]> {
  const c = content();
  const [r] = await db.query(
    'SELECT t.abbr, p.birth_year, (SELECT year FROM seasons s WHERE s.season_id = (SELECT MAX(season_id) FROM seasons)) AS year FROM players p JOIN teams t ON t.team_id = p.team_id WHERE p.player_id = ?',
    [num(playerId)],
  );
  if (!r) return [];
  const team = await loadTeam(db, String(r['abbr']), c);
  const p = team.players.find((x) => x.id === playerId);
  if (!p) return [];
  const age = Number(r['year']) - Number(r['birth_year']);
  const defs = new Map(c.abilities.map((a) => [a.id, a]));
  return epiphanyCandidates({ position: p.position, age, attrs: p.attrs, abilities: p.abilities }, { snapShare: 1, practiced: new Set() }, c.abilities, c.abilityGrowth).filter(
    (x) => defs.get(x.id) !== undefined && takesKnack(defs.get(x.id)!),
  );
}

/** A player's knacks (ability → level) and the chosen ability. */
export async function knacksOf(db: SqlExecutor, playerId: string): Promise<{ knacks: Map<string, number>; focus?: string }> {
  const rows = await db.query('SELECT ability_id, level FROM player_knacks WHERE player_id = ? ORDER BY ability_id', [num(playerId)]);
  const [f] = await db.query('SELECT ability_id FROM knack_focus WHERE player_id = ?', [num(playerId)]);
  return { knacks: new Map(rows.map((x) => [String(x['ability_id']), Number(x['level'])])), ...(f ? { focus: String(f['ability_id']) } : {}) };
}

/**
 * Knack points from an event (its `levels`; T7-01: `knack.pointsPerLevel` points make a level):
 * where they went and her level and points there (none when she can learn nothing more).
 */
export async function addKnack(
  db: SqlExecutor,
  playerId: string,
  points: number,
): Promise<{ ability: string; level: number; points: number } | undefined> {
  const g = content().abilityGrowth;
  const { focus } = await knacksOf(db, playerId);
  const target = knackTarget(await knackCandidates(db, playerId), content().abilities, focus);
  if (!target) return undefined;
  const [r] = await db.query('SELECT points FROM player_knacks WHERE player_id = ? AND ability_id = ?', [num(playerId), target]);
  const pts = Math.min(g.knack.maxLevel * g.knack.pointsPerLevel, Number(r?.['points'] ?? 0) + points);
  const level = knackLevel(pts, g);
  await db.execBatch([
    { sql: 'INSERT OR REPLACE INTO player_knacks (player_id, ability_id, points, level) VALUES (?, ?, ?, ?)', params: [num(playerId), target, pts, level] },
  ]);
  return { ability: target, level, points: pts };
}

/** Points a player's knacks at an ability she can learn (or back to her nearest epiphany). */
export async function setKnackFocus(db: SqlExecutor, playerId: string, ability: string | undefined): Promise<void> {
  if (ability === undefined) {
    await db.execBatch([{ sql: 'DELETE FROM knack_focus WHERE player_id = ?', params: [num(playerId)] }]);
    return;
  }
  if (!(await knackCandidates(db, playerId)).some((x) => x.id === ability)) throw new Error(`${playerId} cannot learn ${ability}`);
  await db.execBatch([{ sql: 'INSERT OR REPLACE INTO knack_focus (player_id, ability_id) VALUES (?, ?)', params: [num(playerId), ability] }]);
}

/** The abilities the special training can teach her now: a top-level knack she can still learn. */
export async function knacksReady(db: SqlExecutor, playerId: string): Promise<string[]> {
  const { knacks } = await knacksOf(db, playerId);
  const max = content().abilityGrowth.knack.maxLevel;
  const can = new Set((await knackCandidates(db, playerId)).map((x) => x.id));
  return [...knacks].filter(([id, lv]) => lv >= max && can.has(id)).map(([id]) => id);
}
