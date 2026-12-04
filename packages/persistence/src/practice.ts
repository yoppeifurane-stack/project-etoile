/**
 * Practice in the save (T4-04): the team's latest plan and the players' menus.
 * A menu is stored as `MENU` or `MENU:target` (`CONVERT:WR`, `OVERCOME:RED_FUMBLER`).
 * @see docs/08_data_model.md §8, docs/02_gdd.md §9.6
 */
import type { Drill, Focus, Intensity, Menu } from '@etoile/content';
import type { SqlExecutor, SqlStatement } from './index.ts';

export interface StoredPlan {
  readonly intensity: Intensity;
  readonly focus: Focus;
  readonly drills: readonly Drill[];
  readonly auto: boolean;
}

export interface StoredMenu {
  readonly menu: Menu;
  readonly target?: string;
  readonly auto: boolean;
}

/** Each club's latest plan (clubs without one are missing: the coach's). */
export async function loadPlans(db: SqlExecutor): Promise<Map<number, StoredPlan>> {
  const rows = await db.query(
    `SELECT p.team_id, p.intensity, p.focus, p.unit_drills_json, p.auto FROM training_plans p
      WHERE p.turn_index = (SELECT MAX(x.turn_index) FROM training_plans x WHERE x.team_id = p.team_id)
      ORDER BY p.team_id`,
  );
  return new Map(
    rows.map((r) => [
      Number(r['team_id']),
      {
        intensity: String(r['intensity']) as Intensity,
        focus: String(r['focus']) as Focus,
        drills: JSON.parse(String(r['unit_drills_json'])) as Drill[],
        auto: Number(r['auto']) === 1,
      },
    ]),
  );
}

export function planStatement(
  teamId: number,
  seasonId: number,
  turnIndex: number,
  plan: StoredPlan,
): SqlStatement {
  return {
    sql: `INSERT OR REPLACE INTO training_plans (team_id, season_id, turn_index, intensity, focus,
            unit_drills_json, auto) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    params: [
      teamId,
      seasonId,
      turnIndex,
      plan.intensity,
      plan.focus,
      JSON.stringify(plan.drills),
      plan.auto ? 1 : 0,
    ],
  };
}

export function parseMenu(text: string, auto: boolean): StoredMenu {
  const [menu, target] = text.split(':') as [Menu, string | undefined];
  return { menu, ...(target ? { target } : {}), auto };
}

/** The players' menus set by the user (players without one follow the coach). */
export async function loadMenus(db: SqlExecutor): Promise<Map<number, StoredMenu>> {
  const rows = await db.query(
    'SELECT player_id, menu, auto FROM player_training ORDER BY player_id',
  );
  return new Map(
    rows.map((r) => [
      Number(r['player_id']),
      parseMenu(String(r['menu']), Number(r['auto']) === 1),
    ]),
  );
}

export function menuStatement(playerId: number, m: StoredMenu): SqlStatement {
  return {
    sql: 'INSERT OR REPLACE INTO player_training (player_id, menu, auto) VALUES (?, ?, ?)',
    params: [playerId, m.target ? `${m.menu}:${m.target}` : m.menu, m.auto ? 1 : 0],
  };
}
