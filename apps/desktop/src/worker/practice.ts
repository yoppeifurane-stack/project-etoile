/**
 * Practice in the worker (T4-04): each club's plan and each player's menu as the week uses them
 * (the coach's when set to auto), and the screen's data and saving.
 * @see docs/02_gdd.md §9.6, docs/06_ui_ux.md §4.8
 */
import { tailwindView } from './tailwind.ts';
import { FOCUS_UNITS, INTENSITIES, type FocusUnit, type Menu } from '@etoile/content';
import {
  autoMenu,
  autoPlan,
  coachUnit,
  expectedPractice,
  injuryFactor,
  otherFactor,
  practiceEffect,
  levelGrowth,
  practiceLevel,
  unitMeans,
  unitOf,
  type PracticeEffect,
  type PracticePlan,
} from '@etoile/core';
import {
  clubArt,
  leagueClubs,
  loadDevRows,
  playerBios,
  loadMenus,
  loadPlans,
  loadPracticePoints,
  menuStatement,
  planStatement,
  turnState,
  type DevRow,
  type SqlExecutor,
  type StoredMenu,
} from '@etoile/persistence';
import { content } from './content.ts';
import type { PracticeData, PracticeUnitView } from '../ipc/protocol.ts';

export interface PlayerPractice {
  readonly plan: PracticePlan;
  readonly menu: StoredMenu;
  readonly effect: PracticeEffect;
  /** Her club's id (for the practice levels, T12-04); missing for a player without a club. */
  readonly teamId: number | undefined;
}

/** The depth chart's starters (the first of each slot), by club abbreviation. */
async function startersByTeam(db: SqlExecutor): Promise<Map<string, Set<number>>> {
  const out = new Map<string, Set<number>>();
  for (const r of await db.query(
    `SELECT DISTINCT t.abbr, d.player_id FROM depth_charts d JOIN teams t USING (team_id) WHERE d.depth = (
       SELECT MIN(x.depth) FROM depth_charts x WHERE x.team_id = d.team_id AND x.slot = d.slot)
     ORDER BY t.abbr, d.player_id`,
  )) {
    const t = String(r['abbr']);
    out.set(t, (out.get(t) ?? new Set<number>()).add(Number(r['player_id'])));
  }
  return out;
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
  const points = await loadPracticePoints(db);
  const starters = await startersByTeam(db);
  const byTeam = new Map<string, DevRow[]>();
  for (const p of rows) byTeam.set(p.team, [...(byTeam.get(p.team) ?? []), p]);
  // The league's starters by unit, for the coach's pick (`rows` is every club's players).
  const league = unitMeans(rows.filter((p) => starters.get(p.team)?.has(p.playerId)), dev);
  const out = new Map<number, PlayerPractice>();
  for (const [abbr, team] of [...byTeam].sort(([a], [b]) => (a < b ? -1 : 1))) {
    // A player can be left without a club (team ''): the coach's plan, no levels.
    const teamId = teams.get(abbr);
    const stored = teamId === undefined ? undefined : plans.get(teamId);
    const firsts = starters.get(abbr) ?? new Set<number>();
    const plan =
      stored && !stored.auto
        ? stored
        : autoPlan(
            team.reduce((a, p) => a + p.fatigue, 0) / team.length,
            dev,
            coachUnit(team.filter((p) => firsts.has(p.playerId)), dev, league),
          );
    const level = plan.unit === 'REST' || teamId === undefined ? 1 : practiceLevel(points.get(teamId)?.get(plan.unit) ?? 0, dev);
    const members = team.map((p) => {
      const s = menus.get(p.playerId);
      const menu: StoredMenu = s && !s.auto ? s : { menu: autoMenu(p, dev), auto: true };
      return { p, menu, fastLearner: (held.get(p.playerId) ?? []).some((a) => fast.has(a)) };
    });
    const other = otherFactor(
      members.map((m) => ({ position: m.p.position, fastLearner: m.fastLearner, menu: m.menu.menu })),
      plan,
      dev,
      level,
    );
    for (const m of members)
      out.set(m.p.playerId, {
        plan,
        menu: m.menu,
        teamId,
        effect: practiceEffect({ position: m.p.position, fastLearner: m.fastLearner }, plan, m.menu.menu, dev, other, level),
      });
  }
  return out;
}

/** The faces on a unit's button: the club's characters in it (the main ones first), then its starters by OVR. */
const FACES = 3;

/**
 * The user's practice right now, for the practice day's results (T12-13): the focus unit (the
 * coach's when left to him), its level and the squad's stamina (100 − the mean season fatigue).
 * @see docs/06 §4.8
 */
export async function practiceNow(db: SqlExecutor): Promise<{ unit: FocusUnit; level: number; stamina: number }> {
  const dev = content().development;
  const [u] = await db.query('SELECT t.team_id, t.abbr FROM save_meta m JOIN teams t ON t.team_id = m.user_team_id');
  const user = String(u!['abbr']);
  const userId = Number(u!['team_id']);
  const all = await loadDevRows(db);
  const rows = all.filter((p) => p.team === user);
  const practice = await practiceOf(db, all);
  const plan = practice.get(rows[0]?.playerId ?? -1)?.plan ?? autoPlan(0, dev);
  const pts = plan.unit === 'REST' ? 0 : ((await loadPracticePoints(db)).get(userId)?.get(plan.unit) ?? 0);
  const fatigue = rows.reduce((t, p) => t + p.fatigue, 0) / Math.max(1, rows.length);
  return { unit: plan.unit, level: practiceLevel(pts, dev), stamina: Math.round(100 - fatigue) };
}

/** The user's practice screen. @see docs/06 §4.8 */
export async function practiceData(db: SqlExecutor): Promise<PracticeData> {
  const c = content();
  const dev = c.development;
  const [u] = await db.query('SELECT t.team_id, t.abbr FROM save_meta m JOIN teams t ON t.team_id = m.user_team_id');
  const user = String(u!['abbr']);
  const userId = Number(u!['team_id']);
  // Every club's players: the coach compares the units with the league's (`coachUnit`).
  const all = await loadDevRows(db);
  const rows = all.filter((p) => p.team === user);
  const practice = await practiceOf(db, all);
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
  const plan = practice.get(rows[0]?.playerId ?? -1)?.plan ?? autoPlan(0, dev);
  // The units' buttons (T12-04): what each would do this week at each intensity, the level, faces.
  const points = (await loadPracticePoints(db)).get(userId) ?? new Map<string, number>();
  const firsts = (await startersByTeam(db)).get(user) ?? new Set<number>();
  const bios = await playerBios(db, user);
  const arts = await clubArt(db, user);
  const roles = new Map(c.characters.map((d) => [d.id, { role: d.role, name: d.nicknameJa }]));
  const chars = new Map<number, { role: string; name: string }>();
  for (const r of await db.query(
    'SELECT c.content_key, c.player_id FROM characters c JOIN players p USING (player_id) WHERE p.team_id = ? ORDER BY c.player_id',
    [userId],
  )) {
    const d = roles.get(String(r['content_key']));
    if (d) chars.set(Number(r['player_id']), d);
  }
  const fast = fastLearnerIds();
  const abilityOf = new Map<number, boolean>();
  for (const r of await db.query(
    `SELECT b.player_id, b.ability_id FROM player_abilities b JOIN players p USING (player_id) WHERE p.team_id = ? ORDER BY b.player_id`,
    [userId],
  ))
    if (fast.has(String(r['ability_id']))) abilityOf.set(Number(r['player_id']), true);
  const members = rows.map((p) => ({
    p,
    fastLearner: abilityOf.get(p.playerId) ?? false,
    menu: practice.get(p.playerId)!.menu.menu,
  }));
  const meanFatigue = rows.reduce((t, p) => t + p.fatigue, 0) / Math.max(1, rows.length);
  // The week's learning tailwind (T19-05): the same rise the week's practice takes (`applyPractice`).
  const tw = await tailwindView(db);
  const lift = tw && tw.pct > 0 ? 1 + tw.pct / 100 : 1;
  const units = FOCUS_UNITS.map((unit) => {
    const pts = unit === 'REST' ? 0 : (points.get(unit) ?? 0);
    const level = practiceLevel(pts, dev);
    const inUnit = (p: DevRow) => unit !== 'REST' && unitOf(p.position, dev) === unit;
    const byIntensity = Object.fromEntries(
      INTENSITIES.map((intensity) => {
        const pl: PracticePlan = { intensity, unit, auto: false };
        const other = otherFactor(
          members.map((m) => ({ position: m.p.position, fastLearner: m.fastLearner, menu: m.menu })),
          pl,
          dev,
          level,
        );
        const exp = (want: boolean) => {
          const xs = members.filter((m) => inUnit(m.p) === want);
          const sum = xs.reduce(
            (t, m) => t + expectedPractice(practiceEffect({ position: m.p.position, fastLearner: m.fastLearner }, pl, m.menu, dev, other, level), dev),
            0,
          );
          return xs.length ? Math.round((sum / xs.length) * lift) : 0;
        };
        const e = practiceEffect({ position: 'QB', fastLearner: false }, pl, 'AUTO', dev);
        const injury = rows.reduce((t, p) => t + injuryFactor(Math.max(0, p.fatigue + (unit === 'REST' ? e.fatigue : 0)), intensity, dev), 0) / Math.max(1, rows.length);
        return [intensity, { unit: exp(true), others: exp(false), fatigue: e.fatigue, injury: Math.round((unit === 'REST' ? Math.min(1, injury) : injury) * 100) / 100 }];
      }),
    ) as PracticeUnitView['byIntensity'];
    const faces = unit === 'REST'
      ? []
      : rows
          .filter(inUnit)
          .map((p) => ({ p, ch: chars.get(p.playerId) }))
          .sort(
            (a, b) =>
              Number(Boolean(b.ch)) - Number(Boolean(a.ch)) ||
              Number(b.ch?.role === 'MAIN') - Number(a.ch?.role === 'MAIN') ||
              Number(firsts.has(b.p.playerId)) - Number(firsts.has(a.p.playerId)) ||
              b.p.ovr - a.p.ovr ||
              a.p.playerId - b.p.playerId,
          )
          .slice(0, FACES)
          .flatMap(({ p, ch }) => {
            const bio = bios.get(`P${p.playerId}`);
            if (!bio) return [];
            const art = arts.get(`P${p.playerId}`);
            return [{
              playerId: p.playerId,
              name: ch?.name ?? p.name,
              portrait: { seed: bio.portraitSeed, appearance: bio.appearance },
              ...(art ? { art } : {}),
              ...(bio.jersey !== undefined ? { jersey: bio.jersey } : {}),
              ...(ch?.role === 'MAIN' ? { main: true } : {}),
            }];
          });
    const t = dev.practice.level.points;
    return {
      unit,
      attrs: unit === 'REST' ? [] : [...dev.practice.units[unit]!.attrs],
      positions: unit === 'REST' ? [] : [...dev.practice.units[unit]!.positions],
      level,
      points: pts,
      ...(level < t.length ? { next: t[level]! } : {}),
      growth: levelGrowth(level, dev),
      byIntensity,
      faces,
    } satisfies PracticeUnitView;
  });
  return {
    plan,
    club: { colors: (await leagueClubs(db)).find((x) => x.abbr === user)!.colors },
    teamFatigue: Math.round(meanFatigue),
    units,
    ...(tw ? { tailwind: tw } : {}),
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
        expected: Math.round(expectedPractice(x.effect, dev) * lift),
        injury: Math.round(injuryFactor(p.fatigue, plan.intensity, dev) * 100) / 100,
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
  const st = await turnState(db);
  const [u] = await db.query('SELECT user_team_id FROM save_meta WHERE id = 1');
  const unit = (FOCUS_UNITS as readonly string[]).includes(plan.unit) ? plan.unit : 'PASS_GAME';
  await db.execBatch([
    planStatement(Number(u!['user_team_id']), st.seasonId, st.turnIndex, { intensity: plan.intensity, unit, auto: plan.auto }),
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

/**
 * Practice left to Hélène (T21-05, docs/02 §17.6): the coach's plan and every player's coach menu,
 * as an AI club's (the same `autoPlan` / `autoMenu`, chosen each week while `auto`).
 * @see docs/02 §17.6
 */
export async function autoPractice(db: SqlExecutor): Promise<void> {
  const st = await turnState(db);
  const [u] = await db.query('SELECT user_team_id FROM save_meta WHERE id = 1');
  const tid = Number(u!['user_team_id']);
  const ids = (await db.query("SELECT player_id FROM players WHERE team_id = ? AND status IN ('ACTIVE', 'PRACTICE')", [tid])).map((r) => Number(r['player_id']));
  await db.execBatch([
    planStatement(tid, st.seasonId, st.turnIndex, { intensity: 'NORMAL', unit: 'PASS_GAME', auto: true }),
    ...ids.map((id) => menuStatement(id, { menu: 'AUTO', auto: true })),
  ]);
}
