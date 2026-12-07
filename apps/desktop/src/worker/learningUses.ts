/**
 * Learning points used in the game (T5-08, docs/02 §10.6): what can be bought, and the effect of a
 * use, written with its `learning_spends` row in one batch (the second phase of the spend, docs/08
 * §11.1). One kind of points and no weekly limit since T12-19 (ADR-019): only each use's own limits
 * on its target (a staff once a season, chemistry and familiarity to 100, the potential's caps).
 * @see docs/02_gdd.md §10.5–10.6, docs/08_data_model.md §11.1
 */
import type { Menu } from '@etoile/content';
import { growthCost, initialCaps, potentialShift, rankOf, scoutLevel } from '@etoile/core';
import { createRng, parseSeed } from '@etoile/engine';
import { clubArt, leagueClubs, loadDevRows, playerBios, turnState, type SqlExecutor, type SqlStatement } from '@etoile/persistence';
import learningJson from '../../../../content/learning.json';
import type { GrowthUp, LearningSpendJob, LearningUsesData, SpendAction } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { convertNow, startersMean } from './development.ts';
import { knacksReady } from './knacks.ts';
import { ensureStaff } from './staff.ts';
import { startProgram, teachingOptions, type TeachingDef } from './teaching.ts';
import { growthUps } from './week.ts';

/** `content/learning.json` `uses`. */
export const USES = (learningJson as unknown as { uses: { actions: Record<string, UseDef> } }).uses;
export interface UseDef {
  readonly cost: number;
  readonly exp?: number;
  readonly gain?: number;
  readonly weeks?: number;
  readonly prospects?: number;
  readonly chance?: number;
  readonly teaching?: TeachingDef;
}

const n = (v: unknown) => Number(v ?? 0);

async function userTeam(db: SqlExecutor): Promise<number> {
  const [r] = await db.query('SELECT team_id FROM teams WHERE is_user = 1');
  if (!r) throw new Error('no user club');
  return n(r['team_id']);
}

/** Staff trained this season (STAFF_TRAINING once a season each, docs/02 §10.6). */
async function trainedStaff(db: SqlExecutor, seasonId: number): Promise<Set<number>> {
  const rows = await db.query(`SELECT target_json FROM learning_spends WHERE action = 'STAFF_TRAINING' AND season_id = ?`, [seasonId]);
  return new Set(rows.map((r) => n((JSON.parse(String(r['target_json'])) as { staffId?: number }).staffId)));
}

/**
 * What the use screen offers: the user's players (as cards: the face, the number, the OVR), the chemistry units,
 * scheme familiarity, prospects to scout, facilities being built, staff, popularity.
 * @see docs/02 §10.6
 */
export async function learningUsesData(db: SqlExecutor): Promise<LearningUsesData> {
  await ensureStaff(db); // the league's staff are made on first need (T4-11)
  const st = await turnState(db);
  const tid = await userTeam(db);
  const players = await db.query(
    `SELECT player_id, first_name, last_name, position FROM players WHERE team_id = ? AND status IN ('ACTIVE', 'PRACTICE', 'INJURED') ORDER BY position, last_name, player_id`,
    [tid],
  );
  const chem = await db.query(
    `SELECT kind, AVG(value) AS v, COUNT(*) AS pairs FROM chemistry WHERE kind <> 'OTHER' AND player_a_id IN (SELECT player_id FROM players WHERE team_id = ?) GROUP BY kind ORDER BY kind`,
    [tid],
  );
  const [team] = await db.query('SELECT scheme_fam_off, scheme_fam_def, popularity FROM teams WHERE team_id = ?', [tid]);
  const d = content().draft;
  const full = d.scouting.levels.reduce((a, b) => a + b, 0);
  const prospects = await db.query(
    `SELECT p.player_id, p.first_name, p.last_name, p.position, COALESCE(k.points, 0) AS points
       FROM prospects r JOIN players p ON p.player_id = r.player_id
       LEFT JOIN scouting_knowledge k ON k.player_id = p.player_id AND k.team_id = ?
      WHERE r.draft_year = ? AND p.team_id IS NULL ORDER BY p.position, p.last_name, p.player_id`,
    [tid, st.year],
  );
  const building = await db.query('SELECT kind, upgrading_to, complete_turn_index FROM facilities WHERE team_id = ? AND upgrading_to IS NOT NULL ORDER BY kind', [tid]);
  const trained = await trainedStaff(db, st.seasonId);
  const staff = await db.query('SELECT staff_id, first_name, last_name, role, ratings_json FROM staff WHERE team_id = ? ORDER BY role, staff_id', [tid]);
  const teach = USES.actions['COACH_TEACHING']?.teaching;
  const programs = await db.query(
    `SELECT p.first_name, p.last_name, g.ability_id, s.first_name AS s_first, s.last_name AS s_last, g.end_turn_index, g.chance
       FROM learning_programs g JOIN players p ON p.player_id = g.player_id JOIN staff s ON s.staff_id = g.staff_id
      WHERE g.status = 'ACTIVE' AND g.team_id = ? ORDER BY g.program_id`,
    [tid],
  );
  const abilityName = (id: string) => content().abilities.find((a) => a.id === id)?.nameJa ?? id;
  const red = await db.query(
    `SELECT b.player_id, b.ability_id, p.first_name, p.last_name FROM player_abilities b JOIN players p USING (player_id)
      WHERE p.team_id = ? AND p.status IN ('ACTIVE', 'PRACTICE', 'INJURED') ORDER BY p.position, p.last_name, b.player_id, b.slot`,
    [tid],
  );
  const negative = new Set(content().abilities.filter((a) => a.category === 'NEGATIVE').map((a) => a.id));
  // Players with a top-level knack (T6-11): the special training can teach it.
  const readyKnacks = new Set(
    (await db.query('SELECT DISTINCT player_id FROM player_knacks WHERE level >= ?', [content().abilityGrowth.knack.maxLevel])).map((r) => n(r['player_id'])),
  );
  // The special training's preview (T10-07): each skill of a menu, its value, rank, experience and the next points' costs.
  const menus = content().development.practice.menus as Readonly<Record<string, readonly string[]>>;
  const skills = [...new Set(Object.values(menus).flat())].sort();
  const ids = players.map((r) => n(r['player_id']));
  const attrRows = ids.length
    ? await db.query(`SELECT player_id, ${skills.join(', ')} FROM player_attributes WHERE player_id IN (${ids.map(() => '?').join(', ')})`, ids)
    : [];
  const expRows = ids.length ? await db.query(`SELECT player_id, exp_json FROM player_attribute_exp WHERE player_id IN (${ids.map(() => '?').join(', ')})`, ids) : [];
  const expOf = new Map(expRows.map((r) => [n(r['player_id']), JSON.parse(String(r['exp_json'])) as Record<string, number>]));
  const dev = content().development;
  // The player cards (T12-19): the OVR and each skill's caps (the potential; made as the first growth
  // would make them for a player who has none yet, not written here).
  const devRows = new Map([...(await loadDevRows(db)), ...(await loadDevRows(db, 'PRACTICE'))].map((p) => [p.playerId, p]));
  const master = parseSeed(st.masterSeed);
  let shift: number | undefined;
  const capsOf = new Map<number, Readonly<Record<string, number>>>();
  for (const id of ids) {
    const p = devRows.get(id);
    if (!p) continue;
    if (!p.caps) shift ??= potentialShift(await startersMean(db), content().draft);
    capsOf.set(id, p.caps ?? initialCaps(p.attrs, p.ovr, p.potential, dev, createRng(master, `caps-${p.playerId}`), shift ?? 0));
  }
  const [club] = await db.query('SELECT abbr FROM teams WHERE team_id = ?', [tid]);
  const abbr = String(club?.['abbr'] ?? '');
  const bios = await playerBios(db, abbr);
  const arts = await clubArt(db, abbr);
  const training = {
    exp: USES.actions['SPECIAL_TRAINING']?.exp ?? 0,
    menus,
    players: Object.fromEntries(
      attrRows.map((r) => {
        const id = n(r['player_id']);
        const exp = expOf.get(id) ?? {};
        return [
          id,
          Object.fromEntries(
            skills.map((a) => {
              const v = n(r[a]);
              const cap = capsOf.get(id)?.[a];
              return [
                a,
                {
                  value: v,
                  rank: rankOf(v, content().ratings),
                  exp: Math.round((exp[a] ?? 0) * 100) / 100,
                  costs: [0, 1, 2].map((k) => Math.round(growthCost(v + k, dev) * 100) / 100),
                  room: cap === undefined ? 0 : Math.max(0, Math.round(cap) - v),
                },
              ];
            }),
          ),
        ];
      }),
    ),
  };
  return {
    club: { colors: (await leagueClubs(db)).find((x) => x.abbr === abbr)?.colors ?? { primary: '#333333', secondary: '#ffffff' } },
    training,
    actions: Object.fromEntries(Object.entries(USES.actions).map(([k, v]) => [k, { cost: v.cost, ...(v.gain !== undefined ? { gain: v.gain } : {}) }])) as LearningUsesData['actions'],
    players: await Promise.all(
      players.map(async (r) => {
        const id = n(r['player_id']);
        const ready = readyKnacks.has(id) ? await knacksReady(db, `P${id}`) : [];
        const bio = bios.get(`P${id}`);
        const art = arts.get(`P${id}`);
        const o = devRows.get(id)?.ovr ?? 0;
        return {
          id,
          name: `${String(r['first_name'])} ${String(r['last_name'])}`,
          position: String(r['position']),
          ovr: o,
          ovrRank: rankOf(o, content().ratings),
          portrait: { seed: bio?.portraitSeed ?? id, appearance: bio?.appearance ?? ({} as LearningUsesData['players'][number]['portrait']['appearance']) },
          ...(art ? { art } : {}),
          ...(bio?.jersey !== undefined ? { jersey: bio.jersey } : {}),
          ...(ready.length ? { knacks: ready.map((id) => ({ id, name: abilityName(id) })) } : {}),
        };
      }),
    ),
    menus: Object.keys(content().development.practice.menus).sort(),
    chemistry: chem.map((r) => ({ kind: String(r['kind']), value: Math.round(n(r['v']) * 10) / 10 })),
    familiarity: { OFF: n(team?.['scheme_fam_off']), DEF: n(team?.['scheme_fam_def']) },
    prospects: prospects
      .filter((r) => n(r['points']) < full)
      .map((r) => ({ id: n(r['player_id']), name: `${String(r['first_name'])} ${String(r['last_name'])}`, position: String(r['position']), level: scoutLevel(n(r['points']), d) })),
    building: building.map((r) => ({ kind: String(r['kind']), to: n(r['upgrading_to']), weeksLeft: Math.max(0, n(r['complete_turn_index']) - st.turnIndex) })),
    staff: staff.map((r) => ({
      id: n(r['staff_id']),
      name: `${String(r['first_name'])} ${String(r['last_name'])}`,
      role: String(r['role']),
      ratings: Object.fromEntries(Object.entries(JSON.parse(String(r['ratings_json'])) as Record<string, unknown>).filter(([, v]) => typeof v === 'number')) as Record<string, number>,
      trained: trained.has(n(r['staff_id'])),
    })),
    popularity: n(team?.['popularity']),
    teaching: teach
      ? (await teachingOptions(db, tid, teach)).map((o) => ({ staffId: o.staffId, staff: o.staff, abilityId: o.abilityId, ability: o.ability, rarity: o.rarity, players: o.players }))
      : [],
    programs: programs.map((r) => ({
      player: `${String(r['first_name'])} ${String(r['last_name'])}`,
      ability: abilityName(String(r['ability_id'])),
      staff: `${String(r['s_first'])} ${String(r['s_last'])}`,
      weeksLeft: n(r['end_turn_index']) - st.turnIndex + 1,
      chance: n(r['chance']),
    })),
    red: red
      .filter((r) => negative.has(String(r['ability_id'])))
      .map((r) => ({ playerId: n(r['player_id']), player: `${String(r['first_name'])} ${String(r['last_name'])}`, abilityId: String(r['ability_id']), ability: abilityName(String(r['ability_id'])) })),
  };
}

/** Why a use was refused (nothing was written). */
export type SpendRefusal = 'BAD_TARGET' | 'UNKNOWN_ACTION' | 'ALREADY_TRAINED' | 'COST';

/**
 * The second phase of a spend: checks the cost and the target, then writes the effect and
 * the `learning_spends` row (APPLIED) in one batch. A refusal writes nothing (the caller cancels
 * the wallet's PENDING entry).
 * @see docs/02 §10.6, docs/08 §11.1
 */
export async function applyLearningSpend(db: SqlExecutor, job: LearningSpendJob): Promise<{ ok: true; growth?: GrowthUp } | { ok: false; reason: SpendRefusal }> {
  const def = USES.actions[job.action];
  if (!def) return { ok: false, reason: 'UNKNOWN_ACTION' };
  if (job.type !== 'PT' || Math.abs(def.cost - job.amount) > 1e-9) return { ok: false, reason: 'COST' };
  const st = await turnState(db);
  const tid = await userTeam(db);
  const effect = await effectOf(db, job.action, job.target, def, tid, st);
  if (typeof effect === 'string') return { ok: false, reason: effect };
  const record: SqlStatement = {
    sql: `INSERT INTO learning_spends (ref, team_id, season_id, turn_index, point_type, amount, action, target_json, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'APPLIED')`,
    params: [job.ref, tid, st.seasonId, st.turnIndex, 'PT', def.cost, job.action, JSON.stringify(job.target)],
  };
  await db.execBatch([...effect, record]);
  // The special training rises on the spot (T12-05, ADR-016): its experience turns into attributes now.
  if (job.action === 'SPECIAL_TRAINING') {
    const attrs = new Set<string>(content().development.practice.menus[String(job.target['menu']) as Menu] ?? []);
    const line = await convertNow(db, Number(job.target['playerId']), attrs);
    const [u] = await db.query('SELECT abbr FROM teams WHERE team_id = ?', [tid]);
    const [growth] = line && u ? await growthUps(db, String(u['abbr']), [line]) : [];
    if (growth) return { ok: true, growth };
  }
  return { ok: true };
}

type Turn = Awaited<ReturnType<typeof turnState>>;

async function effectOf(db: SqlExecutor, action: SpendAction, target: Record<string, unknown>, def: UseDef, tid: number, st: Turn): Promise<SqlStatement[] | SpendRefusal> {
  const num = (k: string) => (typeof target[k] === 'number' ? (target[k] as number) : NaN);
  const str = (k: string) => (typeof target[k] === 'string' ? (target[k] as string) : '');
  switch (action) {
    case 'SPECIAL_TRAINING': {
      // A skill group (the practice menu) of one of the user's players: + exp to each skill.
      const menu = str('menu') as Menu;
      const id = num('playerId');
      const attrs = content().development.practice.menus[menu];
      const [p] = await db.query('SELECT player_id FROM players WHERE player_id = ? AND team_id = ?', [id, tid]);
      if (!p || !attrs) return 'BAD_TARGET';
      const [row] = await db.query('SELECT exp_json FROM player_attribute_exp WHERE player_id = ?', [id]);
      const exp = row ? (JSON.parse(String(row['exp_json'])) as Record<string, number>) : {};
      for (const a of attrs) exp[a] = (exp[a] ?? 0) + (def.exp ?? 0);
      // A top-level knack (docs/02 §11.10): the training teaches the ability for sure.
      const knack = str('knack');
      const teach: SqlStatement[] = [];
      if (knack) {
        if (!(await knacksReady(db, `P${id}`)).includes(knack)) return 'BAD_TARGET';
        const used = new Set((await db.query('SELECT slot FROM player_abilities WHERE player_id = ?', [id])).map((r) => n(r['slot'])));
        let slot = 1;
        while (used.has(slot)) slot++;
        teach.push(
          {
            sql: `INSERT INTO player_abilities (player_id, ability_id, slot, acquired_season_id, acquired_via) VALUES (?, ?, ?, ?, 'KNACK')`,
            params: [id, knack, slot, st.seasonId],
          },
          { sql: 'DELETE FROM player_knacks WHERE player_id = ? AND ability_id = ?', params: [id, knack] },
        );
      }
      return [
        ...teach,
        {
          sql: `INSERT INTO player_attribute_exp (player_id, exp_json) VALUES (?, ?)
                ON CONFLICT (player_id) DO UPDATE SET exp_json = excluded.exp_json`,
          params: [id, JSON.stringify(Object.fromEntries(Object.entries(exp).sort(([a], [b]) => (a < b ? -1 : 1))))],
        },
      ];
    }
    case 'CHEMISTRY': {
      const kind = str('kind');
      if (kind === 'OTHER') return 'BAD_TARGET';
      // Without the weekly limit (T12-19), a unit already at 100 everywhere is not a target.
      const [has] = await db.query('SELECT MIN(value) AS v FROM chemistry WHERE kind = ? AND player_a_id IN (SELECT player_id FROM players WHERE team_id = ?)', [kind, tid]);
      if (has?.['v'] === null || has?.['v'] === undefined || n(has['v']) >= 100) return 'BAD_TARGET';
      return [
        {
          sql: `UPDATE chemistry SET value = MIN(100, value + ?), updated_turn_index = ?
                 WHERE kind = ? AND player_a_id IN (SELECT player_id FROM players WHERE team_id = ?)`,
          params: [def.gain ?? 0, st.turnIndex, kind, tid],
        },
      ];
    }
    case 'FAMILIARITY': {
      const side = str('side');
      if (side !== 'OFF' && side !== 'DEF') return 'BAD_TARGET';
      const col = side === 'OFF' ? 'scheme_fam_off' : 'scheme_fam_def';
      const [fam] = await db.query(`SELECT ${col} AS v FROM teams WHERE team_id = ?`, [tid]);
      if (n(fam?.['v']) >= 100) return 'BAD_TARGET';
      return [{ sql: `UPDATE teams SET ${col} = MIN(100, ${col} + ?) WHERE team_id = ?`, params: [def.gain ?? 0, tid] }];
    }
    case 'SCOUT_FOCUS': {
      const ids = Array.isArray(target['playerIds']) ? (target['playerIds'] as unknown[]).filter((x): x is number => typeof x === 'number') : [];
      if (ids.length === 0 || ids.length > (def.prospects ?? 0) || new Set(ids).size !== ids.length) return 'BAD_TARGET';
      const d = content().draft;
      const out: SqlStatement[] = [];
      for (const id of [...ids].sort((a, b) => a - b)) {
        const [p] = await db.query('SELECT r.player_id, COALESCE(k.points, 0) AS points FROM prospects r JOIN players p ON p.player_id = r.player_id LEFT JOIN scouting_knowledge k ON k.player_id = r.player_id AND k.team_id = ? WHERE r.player_id = ? AND r.draft_year = ? AND p.team_id IS NULL', [tid, id, st.year]);
        if (!p) return 'BAD_TARGET';
        // One level more: the points to the next level's threshold.
        const level = scoutLevel(n(p['points']), d);
        if (level >= d.scouting.levels.length) return 'BAD_TARGET';
        const points = d.scouting.levels.slice(0, level + 1).reduce((a, b) => a + b, 0);
        out.push({
          sql: `INSERT INTO scouting_knowledge (team_id, player_id, level, points, updated_turn_index) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (team_id, player_id) DO UPDATE SET level = excluded.level, points = MAX(points, excluded.points),
                  updated_turn_index = excluded.updated_turn_index`,
          params: [tid, id, level + 1, points, st.turnIndex],
        });
      }
      return out;
    }
    case 'RUSH_BUILD': {
      const kind = str('kind');
      const [f] = await db.query('SELECT complete_turn_index FROM facilities WHERE team_id = ? AND kind = ? AND upgrading_to IS NOT NULL', [tid, kind]);
      if (!f || n(f['complete_turn_index']) <= st.turnIndex + 1) return 'BAD_TARGET';
      return [{ sql: 'UPDATE facilities SET complete_turn_index = complete_turn_index - ? WHERE team_id = ? AND kind = ?', params: [def.weeks ?? 1, tid, kind] }];
    }
    case 'STAFF_TRAINING': {
      const id = num('staffId');
      const rating = str('rating');
      const [s] = await db.query('SELECT ratings_json FROM staff WHERE staff_id = ? AND team_id = ?', [id, tid]);
      if (!s) return 'BAD_TARGET';
      const ratings = JSON.parse(String(s['ratings_json'])) as Record<string, unknown>;
      if (typeof ratings[rating] !== 'number' || (ratings[rating] as number) >= 100) return 'BAD_TARGET';
      if ((await trainedStaff(db, st.seasonId)).has(id)) return 'ALREADY_TRAINED';
      ratings[rating] = Math.min(100, (ratings[rating] as number) + (def.gain ?? 0));
      return [{ sql: 'UPDATE staff SET ratings_json = ? WHERE staff_id = ?', params: [JSON.stringify(ratings), id] }];
    }
    case 'COACH_TEACHING': {
      // A coach of the club teaches one of her abilities to a player (four weeks, docs/04 §12 ③).
      if (!def.teaching) return 'UNKNOWN_ACTION';
      const staffId = num('staffId');
      const playerId = num('playerId');
      const abilityId = str('abilityId');
      const o = (await teachingOptions(db, tid, def.teaching)).find((x) => x.staffId === staffId && x.abilityId === abilityId);
      const to = o?.players.find((p) => p.id === playerId);
      if (!o || !to) return 'BAD_TARGET';
      return [startProgram({ teamId: tid, playerId, staffId, abilityId, seasonId: st.seasonId, turnIndex: st.turnIndex, weeks: def.weeks ?? 1, chance: to.chance })];
    }
    case 'OVERCOME': {
      // One more roll this week to lose a red ability (docs/02 §10.6); the week's end rolls it.
      const playerId = num('playerId');
      const abilityId = str('abilityId');
      const red = content().abilities.find((a) => a.id === abilityId && a.category === 'NEGATIVE');
      const [p] = await db.query(
        'SELECT 1 AS x FROM player_abilities b JOIN players p USING (player_id) WHERE b.player_id = ? AND b.ability_id = ? AND p.team_id = ?',
        [playerId, abilityId, tid],
      );
      if (!red || !p) return 'BAD_TARGET';
      return [];
    }
    case 'FAN_EVENT': {
      const [team] = await db.query('SELECT popularity FROM teams WHERE team_id = ?', [tid]);
      if (n(team?.['popularity']) >= 100) return 'BAD_TARGET';
      return [{ sql: 'UPDATE teams SET popularity = MIN(100, popularity + ?) WHERE team_id = ?', params: [def.gain ?? 0, tid] }];
    }
    default:
      return 'UNKNOWN_ACTION';
  }
}
