/**
 * The players' life cycle in the save (T4-03): the active players with their hidden caps and
 * experience, the week's snaps and touchdowns, and the statements that write growth, condition,
 * season fatigue, morale, popularity, the O1 history and retirements.
 * @see docs/02_gdd.md §6, docs/08_data_model.md §4, §13.1
 */
import type { GrowthType, Personality, PotentialGrade } from '@etoile/content';
import { ATTR_CODES, type AttrCode, type Attrs, type Condition, type Position } from '@etoile/engine';
import type { SqlExecutor, SqlStatement } from './index.ts';

export interface DevRow {
  readonly playerId: number;
  readonly team: string;
  readonly name: string;
  readonly position: Position;
  readonly birthYear: number;
  readonly growthType: GrowthType;
  readonly potential: PotentialGrade;
  readonly personality: Personality;
  readonly condition: Condition;
  readonly fatigue: number;
  readonly morale: number;
  readonly popularity: number;
  readonly archetype: string;
  readonly ovr: number;
  readonly attrs: Attrs;
  /** Missing on players of saves made before T4-03. */
  readonly caps?: Attrs;
  readonly exp: Readonly<Partial<Record<AttrCode, number>>>;
}

/** Every active player of a club (or every player of a status, e.g. `FA`), by id. */
export async function loadDevRows(db: SqlExecutor, status = 'ACTIVE'): Promise<DevRow[]> {
  const rows = await db.query(
    `SELECT p.player_id, t.abbr, p.first_name, p.last_name, p.position, p.birth_year, p.growth_type,
            p.potential_grade, p.personality, p.condition, p.season_fatigue, p.morale,
            p.popularity, p.archetype, a.*, c.caps_json, e.exp_json
       FROM players p LEFT JOIN teams t USING (team_id) JOIN player_attributes a USING (player_id)
       LEFT JOIN player_attribute_caps c USING (player_id)
       LEFT JOIN player_attribute_exp e USING (player_id)
      WHERE p.status = ? ORDER BY p.player_id`,
    [status],
  );
  return rows.map((r) => ({
    playerId: Number(r['player_id']),
    team: r['abbr'] === null ? '' : String(r['abbr']),
    name: `${String(r['first_name'])} ${String(r['last_name'])}`,
    position: String(r['position']) as Position,
    birthYear: Number(r['birth_year']),
    growthType: String(r['growth_type']) as GrowthType,
    potential: String(r['potential_grade']) as PotentialGrade,
    personality: String(r['personality']) as Personality,
    condition: String(r['condition']) as Condition,
    fatigue: Number(r['season_fatigue']),
    morale: Number(r['morale']),
    popularity: Number(r['popularity']),
    archetype: String(r['archetype']),
    ovr: Number(r['ovr']),
    attrs: Object.fromEntries(ATTR_CODES.map((a) => [a, Number(r[a])])) as Attrs,
    ...(r['caps_json'] ? { caps: JSON.parse(String(r['caps_json'])) as Attrs } : {}),
    exp: r['exp_json'] ? (JSON.parse(String(r['exp_json'])) as Record<AttrCode, number>) : {},
  }));
}

export interface WeekLine {
  readonly snaps: number;
  readonly snapsOff: number;
  readonly snapsDef: number;
  readonly touchdowns: number;
  readonly matchId: number;
}

/** Each player's snaps and touchdowns in the turn's games. */
export async function turnLines(
  db: SqlExecutor,
  seasonId: number,
  turnCode: string,
): Promise<Map<number, WeekLine>> {
  const rows = await db.query(
    `SELECT s.player_id, s.match_id, s.snaps_off, s.snaps_def, s.snaps_st,
            s.pass_td + s.rush_td + s.rec_td + s.def_td AS td
       FROM match_player_stats s JOIN matches m USING (match_id)
      WHERE m.season_id = ? AND m.turn_code = ? AND m.status = 'FINAL' ORDER BY s.player_id`,
    [seasonId, turnCode],
  );
  const out = new Map<number, WeekLine>();
  for (const r of rows) {
    const off = Number(r['snaps_off'] ?? 0);
    const def = Number(r['snaps_def'] ?? 0);
    out.set(Number(r['player_id']), {
      snaps: off + def + Number(r['snaps_st'] ?? 0),
      snapsOff: off,
      snapsDef: def,
      touchdowns: Number(r['td'] ?? 0),
      matchId: Number(r['match_id']),
    });
  }
  return out;
}

export interface DevUpdate {
  readonly playerId: number;
  readonly attrs: Attrs;
  readonly ovr: number;
  readonly archetype: string;
  readonly caps: Attrs;
  readonly exp: Readonly<Partial<Record<AttrCode, number>>>;
  readonly condition: Condition;
  readonly fatigue: number;
  readonly morale: number;
  readonly popularity: number;
}

/**
 * Writes a player's week: the attributes and experience only when they grew (`grew`), the caps
 * only when new (`newCaps`).
 */
export function devStatements(
  u: DevUpdate,
  turnIndex: number,
  changed: { readonly grew: boolean; readonly newCaps: boolean },
): SqlStatement[] {
  const out: SqlStatement[] = [
    {
      sql: `UPDATE players SET archetype = ?, condition = ?, season_fatigue = ?, morale = ?,
              popularity = ? WHERE player_id = ?`,
      params: [u.archetype, u.condition, u.fatigue, u.morale, u.popularity, u.playerId],
    },
  ];
  if (changed.newCaps)
    out.push({
      sql: `INSERT INTO player_attribute_caps (player_id, caps_json) VALUES (?, ?)
              ON CONFLICT (player_id) DO UPDATE SET caps_json = excluded.caps_json`,
      params: [u.playerId, JSON.stringify(u.caps)],
    });
  if (!changed.grew) return out;
  out.push(
    {
      sql: `UPDATE player_attributes SET ${ATTR_CODES.map((a) => `${a} = ?`).join(', ')}, ovr = ?,
              updated_turn_index = ? WHERE player_id = ?`,
      params: [...ATTR_CODES.map((a) => u.attrs[a]), u.ovr, turnIndex, u.playerId],
    },
    {
      sql: `INSERT INTO player_attribute_exp (player_id, exp_json) VALUES (?, ?)
              ON CONFLICT (player_id) DO UPDATE SET exp_json = excluded.exp_json`,
      params: [u.playerId, JSON.stringify(u.exp)],
    },
  );
  return out;
}

/**
 * The attributes and experience after growth outside the week's processing (T12-05: a practice
 * day, a special training), and the caps when they were just made.
 * @see docs/02_gdd.md §9.6
 */
export function growthStatements(
  playerId: number,
  attrs: Attrs,
  ovr: number,
  exp: Readonly<Record<string, number>>,
  turnIndex: number,
  caps?: Attrs,
): SqlStatement[] {
  return [
    ...(caps
      ? [
          {
            sql: `INSERT INTO player_attribute_caps (player_id, caps_json) VALUES (?, ?)
                    ON CONFLICT (player_id) DO UPDATE SET caps_json = excluded.caps_json`,
            params: [playerId, JSON.stringify(caps)],
          },
        ]
      : []),
    {
      sql: `UPDATE player_attributes SET ${ATTR_CODES.map((a) => `${a} = ?`).join(', ')}, ovr = ?,
              updated_turn_index = ? WHERE player_id = ?`,
      params: [...ATTR_CODES.map((a) => attrs[a]), ovr, turnIndex, playerId],
    },
    {
      sql: `INSERT INTO player_attribute_exp (player_id, exp_json) VALUES (?, ?)
              ON CONFLICT (player_id) DO UPDATE SET exp_json = excluded.exp_json`,
      params: [playerId, JSON.stringify(exp)],
    },
  ];
}

/** The attributes kept for the history (docs/08 §4 player_attribute_history). */
export function historyStatement(
  playerId: number,
  seasonId: number,
  turnCode: string,
  attrs: Attrs,
  ovr: number,
): SqlStatement {
  return {
    sql: `INSERT OR REPLACE INTO player_attribute_history (player_id, season_id, turn_code, attrs_json, ovr)
            VALUES (?, ?, ?, ?, ?)`,
    params: [playerId, seasonId, turnCode, JSON.stringify(attrs), ovr],
  };
}

/** A player retires (docs/02 §6.7): off the club and its depth chart. */
export function retireStatements(playerId: number, seasonId: number): SqlStatement[] {
  return [
    {
      sql: `UPDATE players SET status = 'RETIRED', team_id = NULL, jersey_no = NULL,
              retired_season_id = ? WHERE player_id = ?`,
      params: [seasonId, playerId],
    },
    { sql: 'DELETE FROM depth_charts WHERE player_id = ?', params: [playerId] },
    {
      sql: "UPDATE contracts SET status = 'RETIRED' WHERE player_id = ? AND status = 'ACTIVE'",
      params: [playerId],
    },
  ];
}

/** Players with a serious injury (at least `weeks`) in a season. */
export async function seriouslyInjured(
  db: SqlExecutor,
  seasonId: number,
  weeks: number,
): Promise<Set<number>> {
  const rows = await db.query(
    'SELECT DISTINCT player_id FROM injuries WHERE season_id = ? AND weeks_out >= ? ORDER BY player_id',
    [seasonId, weeks],
  );
  return new Set(rows.map((r) => Number(r['player_id'])));
}
