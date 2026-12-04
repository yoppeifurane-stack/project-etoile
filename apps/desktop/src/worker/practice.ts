/**
 * Practice in the worker (T4-04): each club's plan and each player's menu as the week uses them
 * (the coach's when set to auto), and the screen's data and saving.
 * @see docs/02_gdd.md §9.6, docs/06_ui_ux.md §4.8
 */
import type { Menu } from '@etoile/content';
import {
  autoMenu,
  autoPlan,
  expectedPractice,
  injuryFactor,
  practiceEffect,
  type PracticeEffect,
  type PracticePlan,
} from '@etoile/core';
import {
  loadDevRows,
  loadMenus,
  loadPlans,
  menuStatement,
  planStatement,
  turnState,
  type DevRow,
  type SqlExecutor,
  type StoredMenu,
} from '@etoile/persistence';
import { content } from './content.ts';
import type { PracticeData } from '../ipc/protocol.ts';

export interface PlayerPractice {
  readonly plan: PracticePlan;
  readonly menu: StoredMenu;
  readonly effect: PracticeEffect;
}

/** Ability ids that carry GRANT_OPTION FAST_LEARNER (data, not a list in code). */
function fastLearnerIds(): ReadonlySet<string> {
  return new Set(
    content()
      .abilities.filter((a) =>
        a.effects.some((e) => e.op === 'GRANT_OPTION' && 'option' in e && e.option === 'FAST_LEARNER'),
      )
      .map((a) => a.id),
  );
}

/** Every active player's practice this week. */
export async function practiceOf(
  db: SqlExecutor,
  rows: readonly DevRow[],
): Promise<Map<number, PlayerPractice>> {
  const dev = content().development;
  const teams = new Map(
    (await db.query('SELECT team_id, abbr FROM teams ORDER BY team_id')).map((r) => [
      String(r['abbr']),
      Number(r['team_id']),
    ]),
  );
  const plans = await loadPlans(db);
  const menus = await loadMenus(db);
  const fast = fastLearnerIds();
  const held = new Map<number, string[]>();
  for (const r of await db.query(
    `SELECT b.player_id, b.ability_id FROM player_abilities b JOIN players p USING (player_id)
      WHERE p.status <> 'RETIRED' ORDER BY b.player_id, b.slot`,
  )) {
    const id = Number(r['player_id']);
    held.set(id, [...(held.get(id) ?? []), String(r['ability_id'])]);
  }
  const fatigue = new Map<string, number[]>();
  for (const p of rows) fatigue.set(p.team, [...(fatigue.get(p.team) ?? []), p.fatigue]);
  const teamPlan = new Map<string, PracticePlan>();
  for (const [abbr, fs] of fatigue) {
    const stored = plans.get(teams.get(abbr)!);
    teamPlan.set(
      abbr,
      stored && !stored.auto ? stored : autoPlan(fs.reduce((a, b) => a + b, 0) / fs.length, dev),
    );
  }
  const out = new Map<number, PlayerPractice>();
  for (const p of rows) {
    const plan = teamPlan.get(p.team)!;
    const stored = menus.get(p.playerId);
    const menu: StoredMenu =
      stored && !stored.auto ? stored : { menu: autoMenu(p, dev), auto: true };
    const fastLearner = (held.get(p.playerId) ?? []).some((a) => fast.has(a));
    out.set(p.playerId, {
      plan,
      menu,
      effect: practiceEffect({ position: p.position, fastLearner }, plan, menu.menu, dev),
    });
  }
  return out;
}

/** The user's practice screen. @see docs/06 §4.8 */
export async function practiceData(db: SqlExecutor): Promise<PracticeData> {
  const c = content();
  const [u] = await db.query('SELECT t.abbr FROM save_meta m JOIN teams t ON t.team_id = m.user_team_id');
  const user = String(u!['abbr']);
  const rows = (await loadDevRows(db)).filter((p) => p.team === user);
  const practice = await practiceOf(db, rows);
  const reds = new Map(
    c.abilities.filter((a) => a.category === 'NEGATIVE').map((a) => [a.id, a.nameJa] as const),
  );
  const held = new Map<number, { id: string; nameJa: string }[]>();
  for (const r of await db.query(
    `SELECT b.player_id, b.ability_id FROM player_abilities b JOIN players p USING (player_id)
       JOIN teams t USING (team_id) WHERE t.abbr = ? ORDER BY b.player_id, b.slot`,
    [user],
  )) {
    const id = Number(r['player_id']);
    const a = String(r['ability_id']);
    const nameJa = reds.get(a);
    if (nameJa !== undefined) held.set(id, [...(held.get(id) ?? []), { id: a, nameJa }]);
  }
  const plan = practice.get(rows[0]?.playerId ?? -1)?.plan ?? autoPlan(0, c.development);
  return {
    plan,
    maxDrills: c.development.practice.maxDrills,
    players: rows.map((p) => {
      const x = practice.get(p.playerId)!;
      return {
        id: p.playerId,
        name: p.name,
        position: p.position,
        ovr: p.ovr,
        fatigue: p.fatigue,
        condition: p.condition,
        menu: x.menu.menu,
        ...(x.menu.target ? { target: x.menu.target } : {}),
        auto: x.menu.auto,
        expected: Math.round(expectedPractice(x.effect, c.development) * 10) / 10,
        injury: Math.round(injuryFactor(p.fatigue, plan.intensity, c.development) * 100) / 100,
        reds: held.get(p.playerId) ?? [],
      };
    }),
  };
}

/** Saves the user's plan and menus (`null` menu = back to the coach's). */
export async function savePractice(
  db: SqlExecutor,
  plan: PracticePlan,
  menus: readonly { readonly id: number; readonly menu: Menu | null; readonly target?: string }[],
): Promise<void> {
  const dev = content().development;
  const st = await turnState(db);
  const [u] = await db.query('SELECT user_team_id FROM save_meta WHERE id = 1');
  const drills = [...new Set(plan.drills)].slice(0, dev.practice.maxDrills);
  await db.execBatch([
    planStatement(Number(u!['user_team_id']), st.seasonId, st.turnIndex, { ...plan, drills }),
    ...menus.map((m) =>
      menuStatement(
        m.id,
        m.menu === null
          ? { menu: 'AUTO', auto: true }
          : { menu: m.menu, ...(m.target ? { target: m.target } : {}), auto: false },
      ),
    ),
  ]);
}
