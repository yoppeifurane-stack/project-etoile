/**
 * Knacks (docs/02 §11.10, T6-11): an event's knack goes to the ability the GM chose for the player
 * (else her nearest epiphany); at the top level the special training teaches it for sure.
 * @see docs/02_gdd.md §11.10
 */
import { epiphanyCandidates, knackTarget, takesKnack, type EpiphanyChance } from '@etoile/core';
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

/** Knack levels from an event: where they went (none when she can learn nothing more). */
export async function addKnack(db: SqlExecutor, playerId: string, levels: number): Promise<{ ability: string; level: number } | undefined> {
  const { knacks, focus } = await knacksOf(db, playerId);
  const target = knackTarget(await knackCandidates(db, playerId), content().abilities, focus);
  if (!target) return undefined;
  const level = Math.min(content().abilityGrowth.knack.maxLevel, (knacks.get(target) ?? 0) + levels);
  await db.execBatch([{ sql: 'INSERT OR REPLACE INTO player_knacks (player_id, ability_id, level) VALUES (?, ?, ?)', params: [num(playerId), target, level] }]);
  return { ability: target, level };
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
