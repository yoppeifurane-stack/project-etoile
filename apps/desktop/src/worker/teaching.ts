/**
 * Coach teaching and overcoming bought with learning points (T5-09, docs/04 §12 ③⑦, docs/02
 * §10.6). A coach teaches one of her abilities one rarity down (`staff.teachable_json`, T4-11) in
 * four weeks; the player then holds it as inherited (`player_abilities.inherited`, the engine scales
 * its effects by `abilities.inheritedScale`). Overcoming rolls the removal of a red ability once
 * more in the week it was bought.
 * @see docs/04_players_abilities.md §12, docs/02_gdd.md §10.6
 */
import { createRng } from '@etoile/engine';
import type { SqlExecutor, SqlStatement, TurnState } from '@etoile/persistence';
import { content } from './content.ts';
import type { AbilityEvent } from './development.ts';

/** `content/learning.json` `uses.actions.COACH_TEACHING.teaching`. */
export interface TeachingDef {
  readonly min: number;
  readonly max: number;
  readonly devLow: number;
  readonly devHigh: number;
  readonly fastLearner: number;
}

/** The fast learner's ability (docs/04 §12 ③「Fast Learner」). */
export const FAST_LEARNER = 'GEN_FAST_LEARNER';

/**
 * The chance of a teaching: from `min` to `max` with the coach's development, + the fast
 * learner's bonus, at most `max` (40–70%, docs/04 §12 ③).
 */
export function teachingChance(development: number, fastLearner: boolean, t: TeachingDef): number {
  const k = Math.max(0, Math.min(1, (development - t.devLow) / Math.max(1e-9, t.devHigh - t.devLow)));
  return Math.min(t.max, t.min + (t.max - t.min) * k + (fastLearner ? t.fastLearner : 0));
}

/** The rarities a coach may teach: U–R, the head coach up to E (docs/04 §12 ③). */
export const teachableRarity = (role: string, rarity: string) =>
  rarity === 'UNCOMMON' || rarity === 'RARE' || (role === 'HC' && rarity === 'ELITE');

export interface TeachOption {
  readonly staffId: number;
  readonly staff: string;
  readonly development: number;
  readonly abilityId: string;
  readonly ability: string;
  readonly rarity: string;
  readonly players: readonly { readonly id: number; readonly chance: number }[];
}

const n = (v: unknown) => Number(v ?? 0);

/**
 * What the club's coaches can teach now, and to whom: a coach of the club (HC, OC, DC) not
 * already teaching; a player of the club at one of the ability's positions, without it, under the
 * positive abilities' limit, not already in a programme.
 * @see docs/04 §12 ③
 */
export async function teachingOptions(db: SqlExecutor, tid: number, t: TeachingDef): Promise<TeachOption[]> {
  const c = content();
  const defs = new Map(c.abilities.map((a) => [a.id, a]));
  const busy = await db.query(`SELECT player_id, staff_id FROM learning_programs WHERE status = 'ACTIVE' AND team_id = ?`, [tid]);
  const busyPlayers = new Set(busy.map((r) => n(r['player_id'])));
  const busyStaff = new Set(busy.map((r) => n(r['staff_id'])));
  const staff = await db.query(
    `SELECT staff_id, first_name, last_name, role, ratings_json, teachable_json FROM staff
      WHERE team_id = ? AND status = 'EMPLOYED' AND role IN ('HC', 'OC', 'DC') ORDER BY staff_id`,
    [tid],
  );
  const players = await db.query(
    `SELECT player_id, position FROM players WHERE team_id = ? AND status IN ('ACTIVE', 'PRACTICE', 'INJURED') ORDER BY player_id`,
    [tid],
  );
  const held = new Map<number, string[]>();
  for (const r of await db.query(
    `SELECT b.player_id, b.ability_id FROM player_abilities b JOIN players p USING (player_id) WHERE p.team_id = ? ORDER BY b.player_id, b.slot`,
    [tid],
  ))
    held.set(n(r['player_id']), [...(held.get(n(r['player_id'])) ?? []), String(r['ability_id'])]);
  const positives = (id: number) => (held.get(id) ?? []).filter((a) => defs.get(a)?.category === 'POSITIVE').length;
  const out: TeachOption[] = [];
  for (const s of staff) {
    const sid = n(s['staff_id']);
    if (busyStaff.has(sid)) continue;
    const development = n((JSON.parse(String(s['ratings_json'])) as { development?: number }).development);
    const teachable = JSON.parse(String(s['teachable_json'])) as { id: string; rarity: string }[];
    for (const a of teachable) {
      const def = defs.get(a.id);
      if (!def || !teachableRarity(String(s['role']), a.rarity)) continue;
      const to = players
        .filter((p) => {
          const id = n(p['player_id']);
          const mine = held.get(id) ?? [];
          return (
            (def.positions as readonly string[]).includes(String(p['position'])) &&
            !busyPlayers.has(id) &&
            !mine.includes(a.id) &&
            positives(id) < c.abilityGrowth.maxPositive
          );
        })
        .map((p) => {
          const id = n(p['player_id']);
          return { id, chance: teachingChance(development, (held.get(id) ?? []).includes(FAST_LEARNER), t) };
        });
      if (to.length === 0) continue;
      out.push({
        staffId: sid,
        staff: `${String(s['first_name'])} ${String(s['last_name'])}`,
        development,
        abilityId: a.id,
        ability: def.nameJa,
        rarity: a.rarity,
        players: to,
      });
    }
  }
  return out;
}

/** The statement that starts a programme (ends after `weeks` game weeks, this one counted). */
export function startProgram(o: {
  teamId: number;
  playerId: number;
  staffId: number;
  abilityId: string;
  seasonId: number;
  turnIndex: number;
  weeks: number;
  chance: number;
}): SqlStatement {
  return {
    sql: `INSERT INTO learning_programs (kind, team_id, player_id, staff_id, ability_id, season_id, start_turn_index, end_turn_index, chance, status)
          VALUES ('TEACHING', ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
    params: [o.teamId, o.playerId, o.staffId, o.abilityId, o.seasonId, o.turnIndex, o.turnIndex + o.weeks - 1, o.chance],
  };
}

/**
 * The week's end for the programmes ending this turn: the roll with the chance set at the start.
 * A programme whose player or coach left the club, or whose player can no longer learn it, fails.
 * `held` (each player's abilities by slot) takes the taught ability, so the week's epiphany sees it.
 * @see docs/04 §12 ③
 */
export async function resolveTeaching(
  db: SqlExecutor,
  st: TurnState,
  master: bigint,
  held: Map<number, { id: string; slot: number }[]>,
): Promise<{ statements: SqlStatement[]; events: AbilityEvent[] }> {
  const c = content();
  const defs = new Map(c.abilities.map((a) => [a.id, a]));
  const rows = await db.query(
    `SELECT g.program_id, g.player_id, g.staff_id, g.ability_id, g.chance, g.team_id,
            p.team_id AS p_team, p.first_name, p.last_name, s.team_id AS s_team, s.status AS s_status, t.abbr
       FROM learning_programs g JOIN players p ON p.player_id = g.player_id JOIN staff s ON s.staff_id = g.staff_id
       JOIN teams t ON t.team_id = g.team_id
      WHERE g.status = 'ACTIVE' AND g.end_turn_index <= ? ORDER BY g.program_id`,
    [st.turnIndex],
  );
  const statements: SqlStatement[] = [];
  const events: AbilityEvent[] = [];
  for (const r of rows) {
    const pid = n(r['player_id']);
    const ability = String(r['ability_id']);
    const mine = held.get(pid) ?? [];
    const positives = mine.filter((x) => defs.get(x.id)?.category === 'POSITIVE').length;
    const stays =
      n(r['p_team']) === n(r['team_id']) &&
      n(r['s_team']) === n(r['team_id']) &&
      r['s_status'] === 'EMPLOYED' &&
      !mine.some((x) => x.id === ability) &&
      positives < c.abilityGrowth.maxPositive;
    const ok = stays && createRng(master, `teaching-${n(r['program_id'])}`).chance(n(r['chance']));
    statements.push({ sql: 'UPDATE learning_programs SET status = ? WHERE program_id = ?', params: [ok ? 'SUCCESS' : 'FAILED', n(r['program_id'])] });
    const name = `${String(r['first_name'])} ${String(r['last_name'])}`;
    events.push({ team: String(r['abbr']), playerId: pid, name, kind: ok ? 'TAUGHT' : 'TEACH_FAILED', ability });
    if (!ok) continue;
    const used = new Set(mine.map((x) => x.slot));
    let slot = 1;
    while (used.has(slot)) slot++;
    statements.push({
      sql: `INSERT INTO player_abilities (player_id, ability_id, slot, acquired_season_id, acquired_via, inherited)
            VALUES (?, ?, ?, ?, 'TEACHING', 1)`,
      params: [pid, ability, slot, st.seasonId],
    });
    held.set(pid, [...mine, { id: ability, slot }]);
  }
  return { statements, events };
}

/** The red abilities with an overcoming bought this turn, by player (OVERCOME, docs/02 §10.6). */
export async function overcomeThisTurn(db: SqlExecutor, st: TurnState): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  for (const r of await db.query(
    `SELECT target_json FROM learning_spends WHERE action = 'OVERCOME' AND status = 'APPLIED' AND season_id = ? AND turn_index = ? ORDER BY spend_id`,
    [st.seasonId, st.turnIndex],
  )) {
    const t = JSON.parse(String(r['target_json'])) as { playerId?: number; abilityId?: string };
    if (typeof t.playerId === 'number' && typeof t.abilityId === 'string') out.set(t.playerId, [...(out.get(t.playerId) ?? []), t.abilityId]);
  }
  return out;
}
