/**
 * Scouting and the draft in the worker (T4-08, docs/02 §7.2–7.3): the yearly class (made when the
 * last draft is done), the user's scouts' weekly points, the combine at O5, the draft order (D-15),
 * the AI clubs' picks, the user's picks, rookie contracts, and the undrafted going to free agency
 * (unsigned by P1, they leave the game).
 * @see docs/02_gdd.md §7.2–7.3, docs/06_ui_ux.md §4.11
 */
import { rosterGroup, type PotentialGrade } from '@etoile/content';
import {
  gmEyeSd,
  abilityThermostat,
  aiBoardScore,
  boardNoiseOf,
  facilityEffect,
  scoutingFactor,
  scoutPointsOf,
  ageIn,
  classShift,
  declineStart,
  draftOrder,
  draftYearOf,
  generateClass,
  initialProficiency,
  ovrRange,
  pointsToNext,
  potentialRange,
  rookieSalary,
  rosterNeeds,
  scoutLevel,
  scoutPoints,
  teamMode,
  type DraftOrderRow,
} from '@etoile/core';
import { createRng, type Position } from '@etoile/engine';
import {
  activeContracts,
  loadDevRows,
  newPlayerStatements,
  seasonGames,
  signStatement,
  turnState,
  yearsLeft,
  type SqlExecutor,
  type SqlStatement,
  type TurnState,
} from '@etoile/persistence';
import type { DraftData, DraftPickView, ProspectView, ScoutTarget, ScoutingData } from '../ipc/protocol.ts';
import { ensureHistory } from './history.ts';
import { content, economy } from './content.ts';
import { delegated, delegateNews, takeBack } from './delegate.ts';
import { facilityLevels, scoutingBudgets } from './finance.ts';
import { scoutsOf } from './staff.ts';
import { teamIds, userAbbr } from './contracts.ts';
import { gmModes, gmProfiles } from './gm.ts';
import { winShares } from './trade.ts';
import { leagueAbilityShares, startersMean } from './development.ts';

const PHYSICAL = ['SPD', 'ACC', 'AGI', 'STR', 'JMP'] as const;
const REGIONS = ['US', 'FR', 'BE', 'QC'] as const;

/** The position groups a scout can cover (the roster groups of docs/02 §9.1). */
export const SCOUT_GROUPS = (): string[] => Object.keys(economy().roster.ideal).sort();

/** The number of rounds and clubs: picks of a draft. */
async function clubs(db: SqlExecutor): Promise<string[]> {
  return [...(await teamIds(db)).keys()].sort();
}

/** The league's need by position: players at or past their decline age, and contracts ending. */
async function demand(db: SqlExecutor, st: TurnState): Promise<Partial<Record<Position, number>>> {
  const dev = content().development;
  const ending = new Set(
    (await activeContracts(db)).filter((c) => yearsLeft(c, st.year) <= 1).map((c) => c.playerId),
  );
  const out: Partial<Record<Position, number>> = {};
  for (const p of await loadDevRows(db))
    if (ageIn(p.birthYear, st.year) >= declineStart(p.position, p.growthType, dev) || ending.has(p.playerId))
      out[p.position] = (out[p.position] ?? 0) + 1;
  return out;
}

/**
 * The class of the draft this turn scouts for, made the first time it is needed (a new game, the
 * turn after a draft), with the picks of that draft (every club its own, order open).
 * @see docs/02 §7.3, docs/05 §7.1
 */
export async function ensureDraftClass(db: SqlExecutor): Promise<void> {
  const st = await turnState(db);
  const year = draftYearOf(st.turnCode, st.year);
  const [n] = await db.query('SELECT COUNT(*) AS n FROM prospects WHERE draft_year = ?', [year]);
  if (Number(n!['n']) > 0) return;
  const c = content();
  const gen = { ratings: c.ratings, archetypes: c.archetypes, abilities: c.abilities, generation: c.generation };
  const master = BigInt(st.masterSeed);
  const cls = generateClass(
    {
      year,
      demand: await demand(db, st),
      shift: classShift(await startersMean(db), c.draft),
      // The ability thermostat (docs/05 §7.2).
      rarityScale: abilityThermostat(await leagueAbilityShares(db), c.abilityGrowth).rarityScale,
    },
    gen,
    c.draft,
    master,
  );
  const [m] = await db.query('SELECT COALESCE(MAX(player_id), 0) AS m FROM players');
  let pid = Number(m!['m']);
  const statements: SqlStatement[] = [];
  const fitRng = createRng(master, `draft-fit-${year}`);
  // Age: the draft is in `year`; the class is made a year before for O7 on (age at the draft).
  for (const p of cls) {
    pid++;
    const player = { ...p.player, fit: initialProficiency(p.player.position, c.positions, fitRng) };
    statements.push(
      ...newPlayerStatements(
        {
          playerId: pid,
          player,
          profile: p.profile,
          year,
          status: 'PROSPECT',
          teamId: null,
          jersey: null,
          seasonId: st.seasonId,
          turnIndex: st.turnIndex,
        },
        c,
      ),
      {
        sql: 'INSERT INTO prospects (player_id, draft_year, udfa, combine) VALUES (?, ?, ?, ?)',
        params: [pid, year, p.udfa ? 1 : 0, p.combine ? 1 : 0],
      },
    );
  }
  const ids = await teamIds(db);
  for (let r = 1; r <= c.draft.rounds; r++)
    for (const t of [...ids.keys()].sort())
      statements.push({
        sql: 'INSERT INTO draft_picks (year, round, original_team_id, current_team_id) VALUES (?, ?, ?, ?)',
        params: [year, r, ids.get(t)!, ids.get(t)!],
      });
  await db.execBatch(statements);
}

interface ProspectRow {
  readonly id: number;
  readonly name: string;
  readonly position: Position;
  readonly region: string;
  readonly age: number;
  readonly heightCm: number;
  readonly weightKg: number;
  readonly ovr: number;
  readonly potential: PotentialGrade;
  readonly growthType: string;
  readonly personality: string;
  readonly udfa: boolean;
  readonly combine: boolean;
  readonly attrs: Readonly<Record<string, number>>;
}

async function prospectRows(db: SqlExecutor, year: number): Promise<ProspectRow[]> {
  const rows = await db.query(
    `SELECT p.player_id, p.first_name, p.last_name, p.position, p.region, p.birth_year, p.height_cm,
            p.weight_kg, p.potential_grade, p.growth_type, p.personality, x.udfa, x.combine, a.*
       FROM prospects x JOIN players p USING (player_id) JOIN player_attributes a USING (player_id)
      WHERE x.draft_year = ? AND p.status = 'PROSPECT' ORDER BY p.player_id`,
    [year],
  );
  return rows.map((r) => ({
    id: Number(r['player_id']),
    name: `${String(r['first_name'])} ${String(r['last_name'])}`,
    position: String(r['position']) as Position,
    region: String(r['region']),
    age: year - Number(r['birth_year']),
    heightCm: Number(r['height_cm']),
    weightKg: Number(r['weight_kg']),
    ovr: Number(r['ovr']),
    potential: String(r['potential_grade']) as PotentialGrade,
    growthType: String(r['growth_type']),
    personality: String(r['personality']),
    udfa: Number(r['udfa']) === 1,
    combine: Number(r['combine']) === 1,
    attrs: Object.fromEntries(PHYSICAL.map((a) => [a, Number(r[a])])),
  }));
}

/**
 * The club's points on each prospect: the scouts' work, at least the academy's start (docs/02
 * §8.5 ユースアカデミー, T4-10).
 */
async function knowledge(db: SqlExecutor, teamId: number): Promise<(id: number) => number> {
  const [lv] = await db.query("SELECT level FROM facilities WHERE team_id = ? AND kind = 'ACADEMY'", [teamId]);
  const base = facilityEffect('ACADEMY', Number(lv?.['level'] ?? 1), content().finance);
  const m = new Map(
    (await db.query('SELECT player_id, points FROM scouting_knowledge WHERE team_id = ?', [teamId])).map((r) => [
      Number(r['player_id']),
      Number(r['points']),
    ]),
  );
  return (id) => Math.max(base, m.get(id) ?? 0);
}

async function abilitiesOf(db: SqlExecutor, ids: readonly number[]): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  if (ids.length === 0) return out;
  for (const r of await db.query(
    `SELECT player_id, ability_id FROM player_abilities WHERE player_id IN (${ids.map(() => '?').join(',')}) ORDER BY player_id, slot`,
    [...ids],
  ))
    out.set(Number(r['player_id']), [...(out.get(Number(r['player_id'])) ?? []), String(r['ability_id'])]);
  return out;
}

const keyOf = (st: TurnState, id: number) => BigInt(st.masterSeed) + BigInt(id) * 1_000_003n;

/** What the user's club knows of a prospect at its level. @see docs/02 §7.2 */
function view(
  p: ProspectRow,
  points: number,
  st: TurnState,
  year: number,
  abilities: readonly string[],
  board: ReadonlyMap<number, number>,
): ProspectView {
  const d = content().draft;
  const level = scoutLevel(points, d);
  const key = keyOf(st, p.id);
  const ovr = ovrRange(p.ovr, level, key, d);
  const pot = potentialRange(p.potential, level, key);
  const byId = new Map(content().abilities.map((a) => [a.id, a]));
  const combineOut = p.combine && st.year === year && (st.turnCode === 'O5' || st.turnCode === 'O6');
  const slots =
    level >= 3
      ? abilities.map((a) => ({ rarity: byId.get(a)?.rarity ?? '', category: byId.get(a)?.category ?? '', id: a, name: byId.get(a)?.nameJa ?? a }))
      : level === 2
        ? abilities.map((a, i) =>
            i < Math.ceil(abilities.length / 2)
              ? { rarity: byId.get(a)?.rarity ?? '', category: byId.get(a)?.category ?? '' }
              : {},
          )
        : undefined;
  return {
    id: p.id,
    name: p.name,
    position: p.position,
    region: p.region,
    age: p.age,
    heightCm: p.heightCm,
    weightKg: p.weightKg,
    level,
    toNext: pointsToNext(points, d),
    udfa: p.udfa,
    ...(ovr ? { ovr } : {}),
    ...(pot ? { potential: pot } : {}),
    ...(level >= 2 ? { personality: p.personality, growth: p.growthType } : {}),
    ...(slots ? { abilities: slots } : {}),
    ...(combineOut ? { physical: p.attrs } : {}),
    ...(board.has(p.id) ? { board: board.get(p.id)! } : {}),
  };
}

/** The user's estimate of a prospect for sorting and the auto pick: the range's middle, else its OVR band. */
function estimate(v: ProspectView): number {
  return v.ovr ? (v.ovr[0] + v.ovr[1]) / 2 : v.udfa ? 45 : 50;
}

async function scoutTargets(db: SqlExecutor, teamId: number): Promise<Map<number, ScoutTarget>> {
  return new Map(
    (await db.query('SELECT slot, target_type, target_value FROM scout_assignments WHERE team_id = ? ORDER BY slot', [teamId])).map(
      (r) => [Number(r['slot']), { type: String(r['target_type']) as ScoutTarget['type'], value: String(r['target_value']) }],
    ),
  );
}

/** An unassigned scout covers the group of the user's weakest starter. */
async function autoGroup(db: SqlExecutor, user: string): Promise<string> {
  const eco = economy();
  const mine = (await loadDevRows(db)).filter((p) => p.team === user);
  const need = rosterNeeds(mine.map((p) => p.position), eco)[0];
  if (need) return need;
  const best = (g: string) => Math.max(0, ...mine.filter((p) => rosterGroup(p.position) === g).map((p) => p.ovr));
  return SCOUT_GROUPS().sort((a, b) => best(a) - best(b) || (a < b ? -1 : 1))[0]!;
}

async function boardOf(db: SqlExecutor, teamId: number, year: number): Promise<Map<number, number>> {
  return new Map(
    (await db.query('SELECT player_id, rank FROM draft_board WHERE team_id = ? AND year = ? ORDER BY rank', [teamId, year])).map(
      (r) => [Number(r['player_id']), Number(r['rank'])],
    ),
  );
}

/** The scouting screen. @see docs/06 §4.11 */
export async function scoutingData(db: SqlExecutor): Promise<ScoutingData> {
  await ensureDraftClass(db);
  const st = await turnState(db);
  const year = draftYearOf(st.turnCode, st.year);
  const user = await userAbbr(db);
  const uid = (await teamIds(db)).get(user)!;
  const d = content().draft;
  const rows = await prospectRows(db, year);
  const know = await knowledge(db, uid);
  const ab = await abilitiesOf(db, rows.filter((p) => know(p.id) >= d.scouting.levels[0] + d.scouting.levels[1]).map((p) => p.id));
  const board = await boardOf(db, uid, year);
  const targets = await scoutTargets(db, uid);
  const auto = await autoGroup(db, user);
  const prospects = rows
    .map((p) => view(p, know(p.id), st, year, ab.get(p.id) ?? [], board))
    .sort((a, b) => (a.board ?? 1e9) - (b.board ?? 1e9) || b.level - a.level || estimate(b) - estimate(a) || a.id - b.id);
  return {
    turnCode: st.turnCode,
    year,
    perScout: scoutPoints(d),
    scouts: (await scoutsOf(db, user)).map((sc, i) => {
      const t = targets.get(i + 1);
      return {
        slot: i + 1,
        target: t ?? { type: 'AUTO', value: auto },
        name: sc.name,
        ability: sc.ratings.scouting,
        ...(sc.ratings.specialty ? { specialty: sc.ratings.specialty } : {}),
        points: Math.round(scoutPointsOf(sc.ratings.scouting, false, d, content().staff) * 10) / 10,
      };
    }),
    groups: SCOUT_GROUPS(),
    regions: [...REGIONS],
    prospects,
  };
}

/** Saves the scouts' assignments (AUTO removes one). */
export async function saveScouts(db: SqlExecutor, scouts: readonly { readonly slot: number; readonly target: ScoutTarget }[]): Promise<ScoutingData> {
  const uid = (await teamIds(db)).get(await userAbbr(db))!;
  const max = (await scoutsOf(db, await userAbbr(db))).length;
  await db.execBatch(
    scouts
      .filter((s) => s.slot >= 1 && s.slot <= max)
      .map((s) =>
        s.target.type === 'AUTO'
          ? { sql: 'DELETE FROM scout_assignments WHERE team_id = ? AND slot = ?', params: [uid, s.slot] }
          : {
              sql: `INSERT INTO scout_assignments (team_id, slot, target_type, target_value) VALUES (?, ?, ?, ?)
                    ON CONFLICT (team_id, slot) DO UPDATE SET target_type = excluded.target_type, target_value = excluded.target_value`,
              params: [uid, s.slot, s.target.type, s.target.value],
            },
      ),
  );
  return scoutingData(db);
}

/** The user's board: the given order replaces it. */
export async function saveBoard(db: SqlExecutor, players: readonly number[]): Promise<ScoutingData> {
  const st = await turnState(db);
  const year = draftYearOf(st.turnCode, st.year);
  const uid = (await teamIds(db)).get(await userAbbr(db))!;
  await db.execBatch([
    { sql: 'DELETE FROM draft_board WHERE team_id = ? AND year = ?', params: [uid, year] },
    ...players.map((id, i) => ({
      sql: 'INSERT INTO draft_board (team_id, year, player_id, rank) VALUES (?, ?, ?, ?)',
      params: [uid, year, id, i + 1],
    })),
  ]);
  return scoutingData(db);
}

/**
 * The week's scouting points (every turn but the draft's): each scout's points go to its target —
 * one prospect, or split evenly over the group's or region's prospects not yet at L3.
 * @see docs/02 §7.2
 */
export async function scoutingStatements(db: SqlExecutor, st: TurnState): Promise<SqlStatement[]> {
  if (st.turnCode === 'O6') return [];
  const year = draftYearOf(st.turnCode, st.year);
  const user = await userAbbr(db);
  if (!user) return []; // The league-sim's autopilot: no user's scouts.
  const uid = (await teamIds(db)).get(user)!;
  const d = content().draft;
  const rows = await prospectRows(db, year);
  if (rows.length === 0) return [];
  const know = await knowledge(db, uid);
  const full = d.scouting.levels.reduce((t, x) => t + x, 0);
  const targets = await scoutTargets(db, uid);
  const auto = await autoGroup(db, user);
  // The analytics department and the scouting budget (docs/02 §8.3, §8.5, T4-10).
  const factor = scoutingFactor(
    (await facilityLevels(db)).get(user)?.ANALYTICS ?? 1,
    (await scoutingBudgets(db)).get(user) ?? content().finance.expense.scouting.default,
    content().finance,
  );
  const add = new Map<number, number>();
  // The club's scouts (T4-11): each one's ability, × the specialist on her group or region.
  const staff = await scoutsOf(db, user);
  for (let s = 1; s <= staff.length; s++) {
    const t = targets.get(s) ?? { type: 'GROUP' as const, value: auto };
    const sc = staff[s - 1]!;
    const spec = sc.ratings.specialty;
    const onSpec = (p: ProspectRow) => spec !== undefined && (rosterGroup(p.position) === spec || p.region === spec);
    const open = (p: ProspectRow) => know(p.id) + (add.get(p.id) ?? 0) < full;
    const pool =
      t.type === 'PLAYER'
        ? rows.filter((p) => String(p.id) === t.value)
        : rows.filter((p) => open(p) && (t.type === 'REGION' ? p.region === t.value : rosterGroup(p.position) === t.value));
    if (pool.length === 0) continue;
    for (const p of pool)
      add.set(p.id, (add.get(p.id) ?? 0) + (scoutPointsOf(sc.ratings.scouting, onSpec(p), d, content().staff) * factor) / pool.length);
  }
  return [...add].map(([id, x]) => {
    const points = Math.min(full, know(id) + x);
    return {
      sql: `INSERT INTO scouting_knowledge (team_id, player_id, level, points, updated_turn_index) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (team_id, player_id) DO UPDATE SET level = excluded.level, points = excluded.points,
              updated_turn_index = excluded.updated_turn_index`,
      params: [uid, id, scoutLevel(points, d), Math.round(points * 100) / 100, st.turnIndex],
    };
  });
}

/** Last season's records for the order: win share, SOS, the round each club went out in. */
async function orderRows(db: SqlExecutor, seasonId: number, teams: readonly string[]): Promise<DraftOrderRow[]> {
  const games = await seasonGames(db, seasonId);
  const pct = await winShares(db, seasonId);
  const opp = new Map<string, string[]>();
  for (const g of games)
    if (g.kind === 'REGULAR' && g.status === 'FINAL') {
      opp.set(g.home, [...(opp.get(g.home) ?? []), g.away]);
      opp.set(g.away, [...(opp.get(g.away) ?? []), g.home]);
    }
  const exit = new Map<string, number>();
  for (const g of games)
    if (g.kind !== 'REGULAR' && g.status === 'FINAL') {
      const round = Number(/^PO(\d)$/.exec(g.turnCode)?.[1] ?? 0);
      const homeWon = (g.homeScore ?? 0) > (g.awayScore ?? 0);
      const [w, l] = homeWon ? [g.home, g.away] : [g.away, g.home];
      exit.set(l, round);
      if (round === 4) exit.set(w, 5);
    }
  // The first year (T6-03, docs/02 §4.3): no games yet; the expansion club picks first, the others
  // by the last generated season's records (worst first).
  if (opp.size === 0) {
    await ensureHistory(db);
    const [u] = await db.query('SELECT abbr FROM teams WHERE is_user = 1');
    const last = new Map(
      (
        await db.query(
          `SELECT t.abbr, h.wins, h.losses, h.ties FROM history_standings h JOIN teams t ON t.team_id = h.team_id
            WHERE h.year = (SELECT MAX(year) FROM history_standings) ORDER BY t.abbr`,
        )
      ).map((r) => [String(r['abbr']), (Number(r['wins']) + Number(r['ties']) / 2) / Math.max(1, Number(r['wins']) + Number(r['losses']) + Number(r['ties']))]),
    );
    if (last.size > 0)
      return teams.map((t) => ({ team: t, pct: u && t === String(u['abbr']) ? -1 : (last.get(t) ?? 0.5), sos: 0.5, exit: 0 }));
  }
  return teams.map((t) => {
    const o = opp.get(t) ?? [];
    return {
      team: t,
      pct: pct.get(t) ?? 0.5,
      sos: o.length ? o.reduce((s, x) => s + (pct.get(x) ?? 0.5), 0) / o.length : 0.5,
      exit: exit.get(t) ?? 0,
    };
  });
}

/** At O6 the order of this year's draft (once). @see docs/02 §7.3 */
async function ensureOrder(db: SqlExecutor, st: TurnState): Promise<void> {
  const [open] = await db.query('SELECT COUNT(*) AS n FROM draft_picks WHERE year = ? AND pick_no IS NULL', [st.year]);
  if (Number(open!['n']) === 0) return;
  const teams = await clubs(db);
  const ids = await teamIds(db);
  const order = draftOrder(await orderRows(db, st.seasonId - 1, teams), BigInt(st.masterSeed), st.year);
  const statements: SqlStatement[] = [];
  const R = content().draft.rounds;
  for (let r = 1; r <= R; r++)
    order.forEach((t, i) =>
      statements.push({
        sql: 'UPDATE draft_picks SET pick_no = ? WHERE year = ? AND round = ? AND original_team_id = ?',
        params: [(r - 1) * order.length + i + 1, st.year, r, ids.get(t)!],
      }),
    );
  await db.execBatch(statements);
}

interface PickRow {
  readonly pickId: number;
  readonly overall: number;
  readonly round: number;
  readonly team: string;
  readonly original: string;
  readonly playerId?: number;
}

async function picksOf(db: SqlExecutor, year: number): Promise<PickRow[]> {
  return (
    await db.query(
      `SELECT d.pick_id, d.pick_no, d.round, c.abbr AS team, o.abbr AS original, d.player_id
         FROM draft_picks d JOIN teams c ON c.team_id = d.current_team_id JOIN teams o ON o.team_id = d.original_team_id
        WHERE d.year = ? ORDER BY d.pick_no, d.round, o.abbr`,
      [year],
    )
  ).map((r) => ({
    pickId: Number(r['pick_id']),
    overall: Number(r['pick_no'] ?? 0),
    round: Number(r['round']),
    team: String(r['team']),
    original: String(r['original']),
    ...(r['player_id'] == null ? {} : { playerId: Number(r['player_id']) }),
  }));
}

/** Signing a pick: the club, the draft columns, a jersey, the rookie contract. */
async function pickStatements(db: SqlExecutor, st: TurnState, pick: PickRow, playerId: number, teamId: number, picks: number): Promise<SqlStatement[]> {
  const eco = economy();
  const taken = new Set(
    (await db.query("SELECT jersey_no FROM players WHERE team_id = ? AND status = 'ACTIVE' AND jersey_no IS NOT NULL", [teamId])).map((r) =>
      Number(r['jersey_no']),
    ),
  );
  let jersey = 1;
  while (taken.has(jersey) && jersey < 99) jersey++;
  return [
    { sql: 'UPDATE draft_picks SET player_id = ? WHERE pick_id = ?', params: [playerId, pick.pickId] },
    {
      sql: `UPDATE players SET status = 'ACTIVE', team_id = ?, jersey_no = ?, draft_season_id = ?, draft_round = ?,
              draft_pick = ?, draft_team_id = ? WHERE player_id = ?`,
      params: [teamId, jersey, st.seasonId, pick.round, pick.overall, teamId, playerId],
    },
    signStatement({
      playerId,
      teamId,
      type: 'ROOKIE',
      seasonId: st.seasonId,
      years: eco.rookie.years,
      salary: rookieSalary(pick.overall, picks, eco),
      guarantee: 100,
      turnIndex: st.turnIndex,
    }),
  ];
}

/** The AI's (and the auto) choice for the club on the clock. */
async function choose(
  db: SqlExecutor,
  st: TurnState,
  team: string,
  available: readonly ProspectRow[],
  rosters: Map<string, string[]>,
  user: string,
  userViews: ReadonlyMap<number, ProspectView>,
): Promise<ProspectRow> {
  const d = content().draft;
  const eco = economy();
  const needs = rosterNeeds(rosters.get(team) ?? [], eco);
  if (team === user) {
    const board = [...userViews.values()].filter((v) => v.board !== undefined).sort((a, b) => a.board! - b.board!);
    const free = new Set(available.map((p) => p.id));
    const top = board.find((v) => free.has(v.id));
    if (top) return available.find((p) => p.id === top.id)!;
    return [...available].sort(
      (a, b) =>
        estimate(userViews.get(b.id)!) + (needs.includes(rosterGroup(b.position)) ? d.ai.needBonus * d.ai.needWeight : 0) -
          (estimate(userViews.get(a.id)!) + (needs.includes(rosterGroup(a.position)) ? d.ai.needBonus * d.ai.needWeight : 0)) ||
        a.id - b.id,
    )[0]!;
  }
  const mode = (await gmModes(db, st)).get(team) ?? teamMode((await winShares(db, st.seasonId - 1)).get(team) ?? 0.5, eco);
  // The GM's eye (T4-15) — a draft-led club's is sharper — narrowed by the academy (docs/02 §8.5, T4-10).
  const profile = (await gmProfiles(db, st)).get(team) ?? { style: 'BALANCED' as const, acumen: 0 };
  const noise = gmEyeSd(profile, 'DRAFT', eco) * boardNoiseOf((await facilityLevels(db)).get(team)?.ACADEMY ?? 1, content().finance);
  const score = (p: ProspectRow) =>
    aiBoardScore(p, { mode, needs }, createRng(BigInt(st.masterSeed), `draft-ai-${team}-${p.id}`).normal(0, noise), d);
  return [...available].map((p) => ({ p, s: score(p) })).sort((a, b) => b.s - a.s || a.p.id - b.p.id)[0]!.p;
}

/**
 * Makes picks in order: AI clubs choose; at the user's pick it stops unless `auto` (the user's
 * board, then the user's estimates). With `playerId`, the user's pick on the clock is that player.
 */
async function runDraft(db: SqlExecutor, o: { readonly auto: boolean; readonly playerId?: number }): Promise<void> {
  const st = await turnState(db);
  if (st.turnCode !== 'O6') throw new Error('the draft is at O6');
  await ensureOrder(db, st);
  const ids = await teamIds(db);
  const user = await userAbbr(db);
  const picks = await picksOf(db, st.year);
  let available = await prospectRows(db, st.year);
  const rosters = new Map<string, string[]>();
  for (const p of await loadDevRows(db)) rosters.set(p.team, [...(rosters.get(p.team) ?? []), p.position]);
  const uid = ids.get(user) ?? -1; // -1: the league-sim's autopilot (no user's club).
  const know = await knowledge(db, uid);
  const board = await boardOf(db, uid, st.year);
  const userViews = new Map(available.map((p) => [p.id, view(p, know(p.id), st, st.year, [], board)]));
  const statements: SqlStatement[] = [];
  let chosen = o.playerId;
  // The draft left to Hélène (T21-05): the user's picks made as an AI club's, never stopping.
  const hers = chosen === undefined && (await delegated(db)).has('DRAFT');
  const herPicks: string[] = [];
  for (const pick of picks) {
    if (pick.playerId !== undefined) continue;
    if (available.length === 0) break;
    let p: ProspectRow | undefined;
    if (pick.team === user && chosen !== undefined) {
      p = available.find((x) => x.id === chosen);
      if (!p) throw new Error('that player is not available');
      chosen = undefined;
    } else if (pick.team === user && hers) {
      p = await choose(db, st, pick.team, available, rosters, '', userViews);
      herPicks.push(`${p.position} ${p.name}`);
    } else if (pick.team === user && !o.auto) break;
    else p = await choose(db, st, pick.team, available, rosters, user, userViews);
    statements.push(...(await pickStatements(db, st, pick, p.id, ids.get(pick.team)!, picks.length)));
    available = available.filter((x) => x.id !== p.id);
    rosters.set(pick.team, [...(rosters.get(pick.team) ?? []), p.position]);
  }
  if (chosen !== undefined) throw new Error('the user is not on the clock');
  if (hers) statements.push(...delegateNews(st, 'DRAFT', herPicks));
  await db.execBatch(statements);
}

/** The draft screen. @see docs/06 §4.11 */
export async function draftData(db: SqlExecutor): Promise<DraftData> {
  await ensureDraftClass(db);
  const st = await turnState(db);
  const live = st.turnCode === 'O6';
  const year = live ? st.year : draftYearOf(st.turnCode, st.year);
  if (live) await ensureOrder(db, st);
  const user = await userAbbr(db);
  const uid = (await teamIds(db)).get(user)!;
  const picks = await picksOf(db, year);
  const names = new Map<number, { name: string; position: string }>();
  const taken = picks.flatMap((p) => (p.playerId === undefined ? [] : [p.playerId]));
  if (taken.length)
    for (const r of await db.query(
      `SELECT player_id, first_name, last_name, position FROM players WHERE player_id IN (${taken.map(() => '?').join(',')})`,
      taken,
    ))
      names.set(Number(r['player_id']), { name: `${String(r['first_name'])} ${String(r['last_name'])}`, position: String(r['position']) });
  const clock = live ? picks.find((p) => p.playerId === undefined) : undefined;
  const scouting = await scoutingData(db);
  const views: DraftPickView[] = picks.map((p) => ({
    overall: p.overall,
    round: p.round,
    team: p.team,
    original: p.original,
    ...(p.playerId !== undefined ? { player: { id: p.playerId, ...names.get(p.playerId)! } } : {}),
  }));
  return {
    year,
    live,
    ...(clock ? { clock: { overall: clock.overall, round: clock.round, team: clock.team } } : {}),
    userOnClock: clock?.team === user,
    user,
    mine: picks.filter((p) => p.team === user && p.playerId === undefined).map((p) => ({ overall: p.overall, round: p.round })),
    picks: live ? views : views.filter((p) => p.team === user),
    available: scouting.prospects,
    done: live && clock === undefined,
    userTeamId: uid,
  };
}

/** AI picks until the user's pick (or the end). */
export async function draftAdvance(db: SqlExecutor): Promise<DraftData> {
  await runDraft(db, { auto: false });
  return draftData(db);
}

/** The user's pick on the clock, then the AI picks up to the next. */
export async function draftPick(db: SqlExecutor, playerId: number): Promise<DraftData> {
  // The GM picked: the draft is no longer Hélène's (T21-05).
  await takeBack(db, 'DRAFT');
  await runDraft(db, { auto: false, playerId });
  await runDraft(db, { auto: false });
  return draftData(db);
}

/**
 * The end of O6: picks left are made (the user's by the board), and the class's undrafted become
 * free agents (UDFA). @see docs/02 §5.1 O6–O7
 */
export async function finishDraft(db: SqlExecutor, st: TurnState): Promise<SqlStatement[]> {
  if (st.turnCode !== 'O6') return [];
  await ensureDraftClass(db);
  await runDraft(db, { auto: true });
  return [
    {
      sql: `UPDATE players SET status = 'FA' WHERE status = 'PROSPECT'
              AND player_id IN (SELECT player_id FROM prospects WHERE draft_year = ?)`,
      params: [st.year],
    },
  ];
}

/** At the end of P1, the class's free agents nobody signed leave the game. */
export function unsignedRookiesStatements(st: TurnState): SqlStatement[] {
  if (st.turnCode !== 'P1') return [];
  return [
    {
      sql: `UPDATE players SET status = 'RETIRED', retired_season_id = ? WHERE status = 'FA'
              AND player_id IN (SELECT player_id FROM prospects WHERE draft_year = ?)
              AND player_id NOT IN (SELECT player_id FROM contracts)`,
      params: [st.seasonId, st.year],
    },
  ];
}

