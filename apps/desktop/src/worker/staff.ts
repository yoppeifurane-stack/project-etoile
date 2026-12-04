/**
 * The staff in the worker (T4-11, docs/02 §8.6): the league's coaches and scouts (made once), the
 * yearly market, retired players who become coaches (D-06), contracts ending at O2, the AI's
 * hiring, the user's hiring, firing and extensions, and what the staff do: the match engine's
 * coach ratings (docs/03 §11.7), the growth factor (docs/02 §6.2) and the scouts' points (§7.2).
 * @see docs/02_gdd.md §8.6, docs/08_data_model.md §6
 */
import { rosterGroup, STAFF_ROLES, type StaffRole } from '@etoile/content';
import {
  coachRatingsOf,
  formerPlayerStaff,
  generateStaff,
  growthFactorOf,
  isCrisis,
  overallOf,
  staffSalary,
  type StaffRatings,
} from '@etoile/core';
import { createRng, parseSeed, type TeamSnapshot } from '@etoile/engine';
import { turnState, type SqlExecutor, type SqlStatement, type TurnState } from '@etoile/persistence';
import type { StaffData, StaffView } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { teamIds, userAbbr } from './contracts.ts';
import { ensureFinance, facilityLevels, scaleOf } from './finance.ts';

export interface StaffRow {
  readonly id: number;
  readonly name: string;
  readonly age: number;
  readonly role: StaffRole;
  readonly team?: string;
  readonly ratings: StaffRatings;
  readonly teachable: readonly { readonly id: string; readonly rarity: string }[];
  readonly personality: string;
  readonly salary: number;
  /** Seasons left including this one (0: ended last season). */
  readonly yearsLeft: number;
  readonly former: boolean;
}

const REGIONS = ['US', 'FR', 'BE', 'QC'];
const specialties = () => [...Object.keys(content().economy.roster.ideal).sort(), ...REGIONS];
const personalities = () => Object.keys(content().generation.profile.personalities).sort();

function insertStatement(
  n: { firstName: string; lastName: string; age: number; role: StaffRole; ratings: StaffRatings; personality: string; years: number; salary: number },
  o: { teamId: number | null; year: number; seasonId: number; status: string; former?: number; teachable?: unknown },
): SqlStatement {
  return {
    sql: `INSERT INTO staff (first_name, last_name, birth_year, role, team_id, former_player_id, ratings_json,
            teachable_json, personality, salary_m, contract_years, contract_start_season_id, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      n.firstName,
      n.lastName,
      o.year - n.age,
      n.role,
      o.teamId,
      o.former ?? null,
      JSON.stringify(n.ratings),
      JSON.stringify(o.teachable ?? []),
      n.personality,
      n.salary,
      n.years,
      o.seasonId,
      o.status,
    ],
  };
}

/** The market's new staff of a year. */
function marketStatements(st: TurnState, salt: string): SqlStatement[] {
  const s = content().staff;
  const rng = createRng(parseSeed(st.masterSeed), `staff-market-${st.year}-${salt}`);
  const out: SqlStatement[] = [];
  for (let i = 0; i < s.generate.market; i++) {
    const role = STAFF_ROLES[i % STAFF_ROLES.length]!;
    const level = rng.uniform(s.generate.marketLevel[0], s.generate.marketLevel[1]);
    const n = generateStaff(role, level, rng, s, { personalities: personalities(), specialties: specialties() });
    out.push(insertStatement(n, { teamId: null, year: st.year, seasonId: st.seasonId, status: 'AVAILABLE' }));
  }
  return out;
}

/** The league's staff and the first market, made once for a save. @see docs/02 §8.6 */
export async function ensureStaff(db: SqlExecutor): Promise<void> {
  const [n] = await db.query('SELECT COUNT(*) AS n FROM staff');
  if (Number(n?.['n'] ?? 0) > 0) return;
  const st = await turnState(db);
  const s = content().staff;
  const coach = new Map(content().league.teams.map((t) => [t.id, t.coach]));
  const rng = createRng(parseSeed(st.masterSeed), 'staff-league');
  const out: SqlStatement[] = [];
  for (const [abbr, id] of [...(await teamIds(db))].sort(([a], [b]) => (a < b ? -1 : 1)))
    for (const role of STAFF_ROLES)
      for (let i = 0; i < (role === 'SCOUT' ? s.ai.scoutCount : s.roles[role].min); i++) {
        const level = role === 'SCOUT' ? s.generate.scoutLevel : (coach.get(abbr) ?? 50);
        const g = generateStaff(role, level, rng, s, { personalities: personalities(), specialties: specialties() });
        out.push(insertStatement(g, { teamId: id, year: st.year, seasonId: st.seasonId, status: 'EMPLOYED' }));
      }
  out.push(...marketStatements(st, 'start'));
  await db.execBatch(out);
}

/** Every staff member not retired, with the club and the contract's years left. */
export async function staffRows(db: SqlExecutor): Promise<StaffRow[]> {
  await ensureStaff(db);
  const st = await turnState(db);
  return (
    await db.query(
      `SELECT s.*, t.abbr, c.year AS start_year FROM staff s LEFT JOIN teams t ON t.team_id = s.team_id
         LEFT JOIN seasons c ON c.season_id = s.contract_start_season_id
        WHERE s.status <> 'RETIRED' ORDER BY s.staff_id`,
    )
  ).map((r) => ({
    id: Number(r['staff_id']),
    name: `${String(r['first_name'])} ${String(r['last_name'])}`,
    age: st.year - Number(r['birth_year']),
    role: String(r['role']) as StaffRole,
    ...(r['abbr'] !== null && r['abbr'] !== undefined && r['status'] === 'EMPLOYED' ? { team: String(r['abbr']) } : {}),
    ratings: JSON.parse(String(r['ratings_json'])) as StaffRatings,
    teachable: JSON.parse(String(r['teachable_json'])) as StaffRow['teachable'],
    personality: String(r['personality']),
    salary: Number(r['salary_m']),
    yearsLeft: Number(r['start_year'] ?? st.year) + Number(r['contract_years']) - st.year,
    former: r['former_player_id'] !== null,
  }));
}

/** A club's staff by role. */
function byClub(rows: readonly StaffRow[]) {
  const out = new Map<string, Partial<Record<StaffRole, StaffRow[]>>>();
  for (const r of rows) {
    if (!r.team) continue;
    const m = out.get(r.team) ?? {};
    (m[r.role] ??= []).push(r);
    out.set(r.team, m);
  }
  return out;
}

/**
 * A game's team with its staff and facilities: the coach ratings (HC, OC, DC; the analytics
 * department's bonus) and the medical centre's injury rate. @see docs/03 §11.7, docs/02 §8.5
 */
export async function withClub(db: SqlExecutor, team: TeamSnapshot): Promise<TeamSnapshot> {
  const c = content();
  const staff = byClub(await staffRows(db)).get(team.id) ?? {};
  const levels = (await facilityLevels(db)).get(team.id);
  const coach = coachRatingsOf(
    { ...(staff.HC?.[0] ? { HC: staff.HC[0].ratings } : {}), ...(staff.OC?.[0] ? { OC: staff.OC[0].ratings } : {}), ...(staff.DC?.[0] ? { DC: staff.DC[0].ratings } : {}) },
    levels?.ANALYTICS ?? 1,
    c.staff,
  );
  const rate = c.finance.facilities.MEDICAL.injury?.[(levels?.MEDICAL ?? 1) - 1] ?? 1;
  return { ...team, coach, ...(rate === 1 ? {} : { injuryRate: rate }) };
}

const OFFENSE = new Set(['QB', 'RB', 'WR', 'TE', 'OL']);
const DEFENSE = new Set(['DL', 'LB', 'CB', 'S']);

/**
 * The coaches' growth factor by club and position: the HC with the unit's coordinator (OC for
 * the offence, DC for the defence; the HC alone for the kickers). @see docs/02 §6.2
 */
export async function growthFactors(db: SqlExecutor): Promise<Map<string, (position: string) => number>> {
  const s = content().staff;
  const base = s.effect.developmentBase;
  const out = new Map<string, (position: string) => number>();
  for (const [team, m] of byClub(await staffRows(db))) {
    const hc = m.HC?.[0]?.ratings.development ?? base;
    const oc = m.OC?.[0]?.ratings.development ?? base;
    const dc = m.DC?.[0]?.ratings.development ?? base;
    out.set(team, (position) => {
      const g = rosterGroup(position);
      const unit = OFFENSE.has(g) ? oc : DEFENSE.has(g) ? dc : hc;
      return growthFactorOf((hc + unit) / 2, s);
    });
  }
  return out;
}

/** The club's scouts in slot order (the scouting assignments' slots, docs/02 §7.2). */
export async function scoutsOf(db: SqlExecutor, abbr: string): Promise<StaffRow[]> {
  return (await staffRows(db)).filter((r) => r.team === abbr && r.role === 'SCOUT');
}

/** The staff's salaries this year by club [$M], with the staff the game does not model. */
export async function staffPayroll(db: SqlExecutor, scale: number): Promise<Map<string, number>> {
  const s = content().staff;
  const out = new Map<string, number>([...(await teamIds(db)).keys()].map((t) => [t, s.salary.otherStaff * scale]));
  // Salaries are kept in $M of the first year's cap and paid × this year's scale (T7-01b).
  for (const r of await staffRows(db)) if (r.team) out.set(r.team, (out.get(r.team) ?? 0) + r.salary * scale);
  return out;
}

const hireStatement = (staffId: number, teamId: number, salary: number, years: number, seasonId: number): SqlStatement => ({
  sql: `UPDATE staff SET team_id = ?, status = 'EMPLOYED', salary_m = ?, contract_years = ?, contract_start_season_id = ?
         WHERE staff_id = ?`,
  params: [teamId, salary, years, seasonId, staffId],
});
const leaveStatement = (staffId: number): SqlStatement => ({
  sql: "UPDATE staff SET team_id = NULL, status = 'AVAILABLE' WHERE staff_id = ?",
  params: [staffId],
});

/**
 * The year of the staff (docs/02 §8.6). O1: the market's staff of last year leave and new ones
 * come, retired players who qualify join it (D-06), staff at the age limit retire. O2: contracts
 * that ended last season: the AI keeps a coach no worse than the market's best for the role,
 * else replaces her; the user's leave (the notice names them). Every turn of the off-season the
 * AI fills empty roles with the best of the market.
 */
export async function staffStatements(
  db: SqlExecutor,
  st: TurnState,
  retired: readonly { readonly playerId: number; readonly position: string; readonly awr: number; readonly prc: number; readonly personality: string }[],
): Promise<{ readonly statements: SqlStatement[]; readonly left: readonly string[] }> {
  const s = content().staff;
  const out: SqlStatement[] = [];
  const left: string[] = [];
  let rows = await staffRows(db);
  const user = await userAbbr(db);
  const ids = await teamIds(db);
  const gone = new Set<number>();
  if (st.turnCode === 'O1') {
    out.push({ sql: "UPDATE staff SET status = 'RETIRED' WHERE status = 'AVAILABLE'" });
    for (const r of rows) if (!r.team || r.age >= s.generate.retireAge) gone.add(r.id);
    out.push(
      ...rows
        .filter((r) => r.team && r.age >= s.generate.retireAge)
        .map((r) => ({ sql: "UPDATE staff SET status = 'RETIRED', team_id = NULL WHERE staff_id = ?", params: [r.id] })),
    );
    out.push(...marketStatements(st, 'o1'));
    // Retired players who qualify (D-06): coaches who teach their abilities one rarity down.
    const rng = createRng(parseSeed(st.masterSeed), `staff-former-${st.year}`);
    const rarity = new Map(content().abilities.map((a) => [a.id, a.rarity]));
    for (const p of [...retired].sort((a, b) => a.playerId - b.playerId)) {
      const abilities = (
        await db.query('SELECT ability_id FROM player_abilities WHERE player_id = ? ORDER BY slot', [p.playerId])
      ).map((r) => ({ id: String(r['ability_id']), rarity: rarity.get(String(r['ability_id'])) ?? '' }));
      const c = formerPlayerStaff({ ...p, abilities }, rng, s, specialties());
      if (!c) continue;
      const [pr] = await db.query('SELECT first_name, last_name, birth_year FROM players WHERE player_id = ?', [p.playerId]);
      const salary = staffSalary(c.role, overallOf(c.role, c.ratings), s);
      out.push(
        insertStatement(
          {
            firstName: String(pr?.['first_name'] ?? ''),
            lastName: String(pr?.['last_name'] ?? ''),
            age: st.year - Number(pr?.['birth_year'] ?? st.year - 35),
            role: c.role,
            ratings: c.ratings,
            personality: p.personality,
            years: 3,
            salary,
          },
          { teamId: null, year: st.year, seasonId: st.seasonId, status: 'AVAILABLE', former: p.playerId, teachable: c.teachable },
        ),
      );
    }
    // The new market is written with this batch: the AI hires from it from O2 on.
    rows = rows.filter((r) => !gone.has(r.id));
  }
  // The market for the AI this turn (the best first); what one club takes, the others cannot.
  const taken = new Set<number>();
  const market = () => rows.filter((r) => !r.team && !gone.has(r.id) && !taken.has(r.id));
  const bestOf = (role: StaffRole) =>
    market()
      .filter((x) => x.role === role)
      .sort((a, b) => overallOf(role, b.ratings) - overallOf(role, a.ratings) || a.id - b.id)[0];
  const years = (id: number) => 1 + ((id + st.year) % s.generate.years[1]);
  const fallback = createRng(parseSeed(st.masterSeed), `staff-fill-${st.turnIndex}`);
  if (st.turnCode === 'O2') {
    for (const r of rows) {
      if (!r.team || r.yearsLeft > 0) continue;
      if (r.team === user) {
        out.push(leaveStatement(r.id));
        gone.add(r.id);
        left.push(r.name);
        continue;
      }
      // The AI keeps her unless the market has someone better for the role.
      const better = bestOf(r.role);
      if (better && overallOf(r.role, better.ratings) > overallOf(r.role, r.ratings) + s.ai.renewMargin) {
        out.push(leaveStatement(r.id));
        gone.add(r.id);
        taken.add(better.id);
        out.push(hireStatement(better.id, ids.get(r.team)!, staffSalary(r.role, overallOf(r.role, better.ratings), s), years(better.id), st.seasonId));
      } else
        out.push(hireStatement(r.id, ids.get(r.team)!, staffSalary(r.role, overallOf(r.role, r.ratings), s), years(r.id), st.seasonId));
    }
  }
  // The AI fills its empty roles (O2 to O8): the market's best, else a new coach from outside.
  if (/^O[2-8]$/.test(st.turnCode)) {
    const clubs = byClub(rows.filter((r) => !gone.has(r.id)));
    for (const [abbr, id] of [...ids].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (abbr === user) continue;
      const m = clubs.get(abbr) ?? {};
      for (const role of STAFF_ROLES) {
        const need = (role === 'SCOUT' ? s.ai.scoutCount : s.roles[role].min) - (m[role]?.length ?? 0);
        for (let i = 0; i < need; i++) {
          const pick = bestOf(role);
          if (pick) {
            taken.add(pick.id);
            out.push(hireStatement(pick.id, id, staffSalary(role, overallOf(role, pick.ratings), s), years(pick.id), st.seasonId));
          } else {
            const g = generateStaff(role, s.generate.marketLevel[0], fallback, s, { personalities: personalities(), specialties: specialties() });
            out.push(insertStatement(g, { teamId: id, year: st.year, seasonId: st.seasonId, status: 'EMPLOYED' }));
          }
        }
      }
    }
  }
  return { statements: out, left };
}

const view = (r: StaffRow, scale = 1): StaffView => ({
  id: r.id,
  name: r.name,
  age: r.age,
  role: r.role,
  overall: overallOf(r.role, r.ratings),
  ratings: r.ratings,
  teachable: r.teachable.map((a) => ({ ...a, name: content().abilities.find((x) => x.id === a.id)?.nameJa ?? a.id })),
  personality: r.personality,
  salary: Math.round(r.salary * scale * 100) / 100,
  yearsLeft: r.yearsLeft,
  former: r.former,
});

/** The staff screen (docs/06 §4.13). */
export async function staffData(db: SqlExecutor): Promise<StaffData> {
  const st = await turnState(db);
  const s = content().staff;
  const user = await userAbbr(db);
  const rows = await staffRows(db);
  const mine = rows.filter((r) => r.team === user);
  // This year's $M (T7-01b): the stored salaries and the asks are in $M of the first year's cap.
  const scale = await scaleOf(db, st.seasonId);
  return {
    year: st.year,
    staff: mine.map((r) => view(r, scale)),
    market: rows
      .filter((r) => !r.team)
      .map((r) => ({ ...view(r, scale), ask: Math.round(staffSalary(r.role, overallOf(r.role, r.ratings), s) * scale * 100) / 100 }))
      .sort((a, b) => STAFF_ROLES.indexOf(a.role) - STAFF_ROLES.indexOf(b.role) || b.overall - a.overall || a.id - b.id),
    roles: Object.fromEntries(STAFF_ROLES.map((r) => [r, { n: mine.filter((x) => x.role === r).length, ...s.roles[r] }])) as StaffData['roles'],
    severance: s.salary.severance,
    contractYears: 3,
  };
}

async function crisis(db: SqlExecutor): Promise<boolean> {
  await ensureFinance(db);
  const [r] = await db.query(
    'SELECT t.cash_m, COALESCE(l.balance_m, 0) AS loan FROM teams t LEFT JOIN loans l USING (team_id) WHERE t.is_user = 1',
  );
  return isCrisis(Number(r?.['cash_m'] ?? 0), Number(r?.['loan'] ?? 0), content().finance);
}

/** Hires a staff member of the market for 3 years at her ask; refused when the role is full or in the crisis. */
export async function hireStaff(db: SqlExecutor, staffId: number): Promise<StaffData> {
  const st = await turnState(db);
  const s = content().staff;
  const user = await userAbbr(db);
  const rows = await staffRows(db);
  const r = rows.find((x) => x.id === staffId && !x.team);
  if (!r) throw new Error('not in the market');
  if (rows.filter((x) => x.team === user && x.role === r.role).length >= s.roles[r.role].max) throw new Error('the role is full');
  if (await crisis(db)) throw new Error('crisis');
  await db.execBatch([hireStatement(r.id, (await teamIds(db)).get(user)!, staffSalary(r.role, overallOf(r.role, r.ratings), s), 3, st.seasonId)]);
  return staffData(db);
}

/** Fires a staff member: she joins the market; `severance` of the rest of her contract is paid now. */
export async function fireStaff(db: SqlExecutor, staffId: number): Promise<StaffData> {
  const st = await turnState(db);
  const s = content().staff;
  const user = await userAbbr(db);
  const r = (await staffRows(db)).find((x) => x.id === staffId && x.team === user);
  if (!r) throw new Error('not on the staff');
  const pay = Math.round(r.salary * (await scaleOf(db, st.seasonId)) * Math.max(0, r.yearsLeft) * s.salary.severance * 100) / 100;
  const tid = (await teamIds(db)).get(user)!;
  await db.execBatch([
    leaveStatement(r.id),
    ...(pay > 0
      ? [
          {
            sql: `INSERT INTO finance_ledger (team_id, season_id, turn_index, category, amount_m, memo) VALUES (?, ?, ?, 'STAFF', ?, ?)`,
            params: [tid, st.seasonId, st.turnIndex, -pay, `SEVERANCE:${r.id}`],
          },
          { sql: 'UPDATE teams SET cash_m = cash_m - ? WHERE team_id = ?', params: [pay, tid] },
        ]
      : []),
  ]);
  return staffData(db);
}

/** Extends a contract with a year or less left by 2 years at her ask now. */
export async function extendStaff(db: SqlExecutor, staffId: number): Promise<StaffData> {
  const st = await turnState(db);
  const s = content().staff;
  const user = await userAbbr(db);
  const r = (await staffRows(db)).find((x) => x.id === staffId && x.team === user);
  if (!r || r.yearsLeft > 1) throw new Error('not yet');
  if (await crisis(db)) throw new Error('crisis');
  const salary = staffSalary(r.role, overallOf(r.role, r.ratings), s);
  // The contract runs from this season: what is left plus two years.
  await db.execBatch([hireStatement(r.id, (await teamIds(db)).get(user)!, salary, Math.max(0, r.yearsLeft) + 2, st.seasonId)]);
  return staffData(db);
}

/** The coach of the year goes to the club's head coach (docs/02 §5.5). */
export function coachOfYearStatements(seasonId: number): SqlStatement[] {
  return [
    {
      sql: `UPDATE awards SET staff_id = (SELECT s.staff_id FROM staff s WHERE s.team_id = awards.team_id
              AND s.role = 'HC' AND s.status = 'EMPLOYED' ORDER BY s.staff_id LIMIT 1)
             WHERE season_id = ? AND type = 'COACH'`,
      params: [seasonId],
    },
  ];
}
