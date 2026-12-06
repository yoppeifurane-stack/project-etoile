/**
 * Practice in the save (T4-04): the team's latest plan and the players' menus.
 * A menu is stored as `MENU` or `MENU:target` (`CONVERT:WR`, `OVERCOME:RED_FUMBLER`).
 * @see docs/08_data_model.md §8, docs/02_gdd.md §9.6
 */
import { FOCUS_UNITS, type FocusUnit, type Intensity, type Menu } from '@etoile/content';
import type { SqlExecutor, SqlStatement } from './index.ts';

export interface StoredPlan {
  readonly intensity: Intensity;
  /** The week's focus unit (T12-04). */
  readonly unit: FocusUnit;
  readonly auto: boolean;
}

export interface StoredMenu {
  readonly menu: Menu;
  readonly target?: string;
  readonly auto: boolean;
}

/** Each club's latest plan (clubs without one are missing: the coach's; a plan from before T12-04 has no unit and is the coach's). */
export async function loadPlans(db: SqlExecutor): Promise<Map<number, StoredPlan>> {
  const rows = await db.query(
    `SELECT p.team_id, p.intensity, p.unit, p.auto FROM training_plans p
      WHERE p.turn_index = (SELECT MAX(x.turn_index) FROM training_plans x WHERE x.team_id = p.team_id)
      ORDER BY p.team_id`,
  );
  return new Map(
    rows.map((r) => {
      const unit = r['unit'] == null ? undefined : (String(r['unit']) as FocusUnit);
      const known = unit !== undefined && (FOCUS_UNITS as readonly string[]).includes(unit);
      return [
        Number(r['team_id']),
        {
          intensity: String(r['intensity']) as Intensity,
          unit: known ? unit : 'PASS_GAME',
          auto: !known || Number(r['auto']) === 1,
        },
      ];
    }),
  );
}

export function planStatement(
  teamId: number,
  seasonId: number,
  turnIndex: number,
  plan: StoredPlan,
): SqlStatement {
  return {
    // `focus` and `unit_drills_json` (before T12-04) stay filled for the table's NOT NULL.
    sql: `INSERT OR REPLACE INTO training_plans (team_id, season_id, turn_index, intensity, focus,
            unit_drills_json, unit, auto) VALUES (?, ?, ?, ?, 'BALANCED', '[]', ?, ?)`,
    params: [teamId, seasonId, turnIndex, plan.intensity, plan.unit, plan.auto ? 1 : 0],
  };
}

/** Each club's practice points by unit (T12-04; a unit without a row has 0). */
export async function loadPracticePoints(db: SqlExecutor): Promise<Map<number, Map<string, number>>> {
  const out = new Map<number, Map<string, number>>();
  for (const r of await db.query('SELECT team_id, unit, points FROM practice_levels ORDER BY team_id, unit')) {
    const id = Number(r['team_id']);
    const m = out.get(id) ?? new Map<string, number>();
    m.set(String(r['unit']), Number(r['points']));
    out.set(id, m);
  }
  return out;
}

export function practicePointsStatement(teamId: number, unit: string, points: number): SqlStatement {
  return {
    sql: 'INSERT OR REPLACE INTO practice_levels (team_id, unit, points) VALUES (?, ?, ?)',
    params: [teamId, unit, points],
  };
}

export function parseMenu(text: string, auto: boolean): StoredMenu {
  const [menu, target] = text.split(':') as [Menu, string | undefined];
  return { menu, ...(target ? { target } : {}), auto };
}

/** The players' menus set by the user (players without one follow the coach). */
export async function loadMenus(db: SqlExecutor): Promise<Map<number, StoredMenu>> {
  const rows = await db.query('SELECT player_id, menu, auto FROM player_training ORDER BY player_id');
  return new Map(
    rows.map((r) => [Number(r['player_id']), parseMenu(String(r['menu']), Number(r['auto']) === 1)]),
  );
}

export function menuStatement(playerId: number, m: StoredMenu): SqlStatement {
  return {
    sql: 'INSERT OR REPLACE INTO player_training (player_id, menu, auto) VALUES (?, ?, ?)',
    params: [playerId, m.target ? `${m.menu}:${m.target}` : m.menu, m.auto ? 1 : 0],
  };
}
