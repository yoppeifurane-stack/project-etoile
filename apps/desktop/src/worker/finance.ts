/**
 * The club's money in the worker (T4-10, docs/02 §8.2–8.5): the ledger of each turn and the cash
 * with the automatic loan, prize money, the cap floor's fine, the clubs' popularity at the year's
 * end, the facilities (orders, completion, the AI's investment) and their effects for the other
 * steps (training, medical, scouting, academy). The finance screen's data and actions.
 * @see docs/02_gdd.md §8, docs/08_data_model.md §8, §13.1 step ⑦
 */
import { FACILITY_KINDS, type FacilityKind } from '@etoile/content';
import {
  aiFacilityChoice,
  capFloorFine,
  completionTurn,
  facilityEffect,
  isCrisis,
  ownerInjection,
  revenueSharing,
  SHARED_CATEGORIES,
  popularityAfter,
  settleCash,
  turnLedger,
  turnOrdinal,
  TURNS_PER_YEAR,
  upgradeOf,
  upkeepOf,
  type FacilityLevels,
  type LedgerEntry,
  type NflStandings,
} from '@etoile/core';
import {
  activeContracts,
  deadMoney,
  seasonCap,
  turnState,
  yearsLeft,
  type SeasonGameRow,
  type SqlExecutor,
  type SqlStatement,
  type TurnState,
} from '@etoile/persistence';
import type { FinanceData } from '../ipc/protocol.ts';
import { recoveryFacility } from './venues.ts';
import { content } from './content.ts';
import { teamIds, userAbbr } from './contracts.ts';
import { gmModes } from './gm.ts';
import { winShares } from './trade.ts';
import { staffPayroll } from './staff.ts';

const r2 = (x: number) => Math.round(x * 100) / 100;

/** cap / the first year's cap: the finance numbers grow with the cap. */
export async function scaleOf(db: SqlExecutor, seasonId: number): Promise<number> {
  const { cap } = await seasonCap(db, seasonId);
  return cap > 0 ? cap / content().economy.cap.first : 1;
}

/**
 * The facilities, the clubs' popularity and market and the starting cash, made once for a save
 * (a new league, or a save from before T4-10). @see docs/02 §8.5
 */
export async function ensureFinance(db: SqlExecutor): Promise<void> {
  const [n] = await db.query('SELECT COUNT(*) AS n FROM facilities');
  if (Number(n?.['n'] ?? 0) > 0) return;
  const f = content().finance;
  const personality = new Map(content().league.teams.map((t) => [t.id, t.personality]));
  const statements: SqlStatement[] = [];
  for (const [abbr, id] of [...(await teamIds(db))].sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (const k of FACILITY_KINDS)
      statements.push({
        sql: 'INSERT INTO facilities (team_id, kind, level) VALUES (?, ?, ?)',
        params: [id, k, f.start.levels[k]],
      });
    statements.push({
      sql: `UPDATE teams SET popularity = ?, market_size = ?, cash_m = ?, stadium_capacity = ?,
              scouting_budget_m = ? WHERE team_id = ?`,
      params: [
        f.start.popularity[personality.get(abbr) ?? ''] ?? 50,
        f.markets[abbr] ?? 3,
        f.start.cash,
        facilityEffect('STADIUM', f.start.levels.STADIUM, f),
        f.expense.scouting.default,
        id,
      ],
    });
  }
  await db.execBatch(statements);
}

/** Facility levels by club abbreviation. */
export async function facilityLevels(db: SqlExecutor): Promise<Map<string, FacilityLevels>> {
  await ensureFinance(db);
  const out = new Map<string, Record<FacilityKind, number>>();
  for (const r of await db.query(
    'SELECT t.abbr, f.kind, f.level FROM facilities f JOIN teams t USING (team_id) ORDER BY t.abbr, f.kind',
  )) {
    const a = String(r['abbr']);
    const m = out.get(a) ?? { TRAINING: 1, MEDICAL: 1, ANALYTICS: 1, STADIUM: 1, ACADEMY: 1 };
    m[String(r['kind']) as FacilityKind] = Number(r['level']);
    out.set(a, m);
  }
  return out;
}

interface ClubBook {
  readonly id: number;
  cash: number;
  loan: number;
  readonly popularity: number;
  readonly market: number;
  readonly budget: number;
}

async function clubBooks(db: SqlExecutor): Promise<Map<string, ClubBook>> {
  const loans = new Map(
    (await db.query('SELECT team_id, balance_m FROM loans')).map((r) => [Number(r['team_id']), Number(r['balance_m'])]),
  );
  return new Map(
    (
      await db.query(
        'SELECT team_id, abbr, cash_m, popularity, market_size, scouting_budget_m FROM teams ORDER BY abbr',
      )
    ).map((r) => [
      String(r['abbr']),
      {
        id: Number(r['team_id']),
        cash: Number(r['cash_m']),
        loan: loans.get(Number(r['team_id'])) ?? 0,
        popularity: Number(r['popularity']),
        market: Number(r['market_size']),
        budget: Number(r['scouting_budget_m']),
      },
    ]),
  );
}

/** This season's salaries and dead money by club. */
async function payrolls(db: SqlExecutor, st: TurnState): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const c of await activeContracts(db))
    if (yearsLeft(c, st.year) > 0) out.set(c.team, (out.get(c.team) ?? 0) + c.salary);
  for (const [t, m] of await deadMoney(db, st.seasonId)) out.set(t, (out.get(t) ?? 0) + m);
  return out;
}

/** Is the club in the crisis (the loan at its limit and still short)? @see docs/02 §8.3 */
export async function inCrisis(db: SqlExecutor, abbr: string): Promise<boolean> {
  await ensureFinance(db);
  const b = (await clubBooks(db)).get(abbr);
  return b ? isCrisis(b.cash, b.loan, content().finance) : false;
}

/** The clubs in the crisis. */
export async function crisisClubs(db: SqlExecutor): Promise<Set<string>> {
  await ensureFinance(db);
  const f = content().finance;
  return new Set([...(await clubBooks(db))].filter(([, b]) => isCrisis(b.cash, b.loan, f)).map(([a]) => a));
}

/**
 * The turn's money (docs/08 §13.1 ⑦): the ledger of every club, the cash and the loan; prize
 * money (W18 the playoff clubs, PO4 the finalists and the champion), the cap floor's fine at W18 (waived for a club in
 * the crisis, which may sign at the minimum only),
 * the clubs' popularity after PO4, the AI's facility orders at O1 and the works done by the next
 * turn. `games` are the season's games after this turn's.
 * @see docs/02 §8.2–8.5
 */
export async function financeStatements(
  db: SqlExecutor,
  st: TurnState,
  games: readonly SeasonGameRow[],
  o: { readonly table?: NflStandings; readonly champion?: string },
): Promise<SqlStatement[]> {
  await ensureFinance(db);
  const f = content().finance;
  const scale = await scaleOf(db, st.seasonId);
  const levels = await facilityLevels(db);
  const books = await clubBooks(db);
  const pay = await payrolls(db, st);
  const staffPay = await staffPayroll(db, scale);
  const shares = await winShares(db, st.seasonId);
  const { floor } = await seasonCap(db, st.seasonId);
  const popularity = new Map<string, number[]>();
  for (const r of await db.query(
    `SELECT t.abbr, p.popularity FROM players p JOIN teams t USING (team_id)
      WHERE p.status IN ('ACTIVE', 'PRACTICE') ORDER BY t.abbr, p.player_id`,
  ))
    popularity.set(String(r['abbr']), [...(popularity.get(String(r['abbr'])) ?? []), Number(r['popularity'])]);
  const home = new Map<string, number>();
  if (st.turnCode !== 'PO4')
    for (const g of games)
      if (g.turnCode === st.turnCode && g.status === 'FINAL') home.set(g.home, (home.get(g.home) ?? 0) + 1);
  const prize = new Map<string, number>();
  const addPrize = (t: string, m: number) => prize.set(t, (prize.get(t) ?? 0) + m * scale);
  const seeded = new Set(o.table?.rows.filter((r) => r.seed !== undefined).map((r) => r.team) ?? []);
  if (st.turnCode === 'W18') for (const t of seeded) addPrize(t, f.income.prize.playoffs);
  const bowl = st.turnCode === 'PO4' ? games.find((g) => g.turnCode === 'PO4' && g.status === 'FINAL') : undefined;
  if (bowl) {
    addPrize(bowl.home, f.income.prize.final);
    addPrize(bowl.away, f.income.prize.final);
    if (o.champion) addPrize(o.champion, f.income.prize.champion);
  }
  const modes = st.turnCode === 'O1' ? await gmModes(db, st) : undefined;
  const user = await userAbbr(db);
  const building = new Set(
    (await db.query('SELECT DISTINCT t.abbr FROM facilities f JOIN teams t USING (team_id) WHERE f.upgrading_to IS NOT NULL')).map(
      (r) => String(r['abbr']),
    ),
  );
  const recoveryUpkeep = content().venues.facility.upkeep[(await recoveryFacility(db)).level - 1] ?? 0;
  const out: SqlStatement[] = [];
  const ledgers = new Map<string, LedgerEntry[]>();
  for (const [abbr, b] of books) {
    const lv = levels.get(abbr) ?? f.start.levels;
    const payroll = pay.get(abbr) ?? 0;
    ledgers.set(abbr, turnLedger(
      {
        turnCode: st.turnCode,
        turnsPerYear: TURNS_PER_YEAR,
        scale,
        market: b.market,
        popularity: b.popularity,
        winShare: shares.get(abbr) ?? 0.5,
        levels: lv,
        homeGames: home.get(abbr) ?? 0,
        payroll,
        playerPopularity: popularity.get(abbr) ?? [],
        // The budget is set in $M of the first year's cap, like the content (T7-01b).
        scoutingBudget: b.budget * scale,
        loan: b.loan,
        prize: prize.get(abbr) ?? 0,
        fine: st.turnCode === 'W18' && !isCrisis(b.cash, b.loan, f) ? capFloorFine(payroll, floor, 1) : 0,
        staff: staffPay.get(abbr) ?? f.expense.staff * scale,
      },
      f,
    ));
  }
  // The league's revenue sharing (T4-17): a share of the gate, sponsors and merchandise, pooled.
  const sharing = revenueSharing(
    new Map(
      [...ledgers].map(([abbr, es]) => [abbr, es.filter((e) => SHARED_CATEGORIES.includes(e.category)).reduce((t, e) => t + e.amount, 0)]),
    ),
    f,
  );
  for (const [abbr, b] of books) {
    const lv = levels.get(abbr) ?? f.start.levels;
    const entries = [...ledgers.get(abbr)!];
    // The recovery facility's upkeep (ADR-018): the user's club only, nothing at level 1.
    if (abbr === user && recoveryUpkeep > 0) entries.push({ category: 'FACILITY_UPKEEP', amount: -(recoveryUpkeep * scale) / TURNS_PER_YEAR });
    const net = sharing.get(abbr) ?? 0;
    if (Math.abs(net) > 1e-9) entries.push({ category: 'SHARING', amount: net });
    // The owner's injection at O1 for a club still in the crisis (T4-17).
    const injection = st.turnCode === 'O1' ? ownerInjection(b.cash, b.loan, f, scale) : 0;
    if (injection > 0) {
      entries.push({ category: 'OWNER', amount: injection });
      out.push(newsStatement(st, 'BAILOUT', { team: abbr, amount: Math.round(injection * 10) / 10, turnCode: st.turnCode }));
    }
    let cash = b.cash + entries.reduce((t, e) => t + e.amount, 0);
    for (const e of entries)
      out.push({
        sql: 'INSERT INTO finance_ledger (team_id, season_id, turn_index, category, amount_m) VALUES (?, ?, ?, ?, ?)',
        params: [b.id, st.seasonId, st.turnIndex, e.category, e.amount],
      });
    // The AI's facility order at O1 (docs/02 §7.6).
    if (modes && abbr !== user) {
      const k = aiFacilityChoice(lv, modes.get(abbr) ?? 'MIDDLE', cash - b.loan, building.has(abbr), f, scale);
      if (k) {
        const up = upgradeOf(k, lv[k], f, scale)!;
        cash -= up.cost;
        out.push(...orderStatements(b.id, st, k, up.to, up.weeks, up.cost));
      }
    }
    const s = settleCash(cash, b.loan, f);
    out.push({ sql: 'UPDATE teams SET cash_m = ? WHERE team_id = ?', params: [s.cash, b.id] });
    out.push({
      sql: `INSERT INTO loans (team_id, balance_m, rate) VALUES (?, ?, ?)
              ON CONFLICT(team_id) DO UPDATE SET balance_m = excluded.balance_m`,
      params: [b.id, s.loan, f.loan.rate],
    });
    // The year's end: the club's popularity (docs/02 §8.2).
    if (st.turnCode === 'PO4')
      out.push({
        sql: 'UPDATE teams SET popularity = ? WHERE team_id = ?',
        params: [
          popularityAfter(b.popularity, { winShare: shares.get(abbr) ?? 0.5, playoffs: seeded.has(abbr) || playedPlayoffs(games, abbr), champion: o.champion === abbr }, f),
          b.id,
        ],
      });
  }
  out.push(...completionStatements(st.turnIndex + 1));
  return out;
}

/** A news item (T4-16's table) whose refs are known in full now. */
function newsStatement(st: TurnState, kind: string, refs: Readonly<Record<string, string | number>>): SqlStatement {
  return {
    sql: 'INSERT INTO news (season_id, turn_index, kind, importance, refs_json) VALUES (?, ?, ?, 2, ?)',
    params: [st.seasonId, st.turnIndex, kind, JSON.stringify(refs)],
  };
}

const playedPlayoffs = (games: readonly SeasonGameRow[], abbr: string) =>
  games.some((g) => g.kind === 'PLAYOFF' && (g.home === abbr || g.away === abbr));

/** An order: the work starts, its cost is booked. */
function orderStatements(teamId: number, st: TurnState, kind: FacilityKind, to: number, weeks: number, cost: number): SqlStatement[] {
  const done = completionTurn(kind, weeks, st.turnIndex, TURNS_PER_YEAR, turnOrdinal('P1'));
  return [
    {
      sql: 'UPDATE facilities SET upgrading_to = ?, complete_turn_index = ? WHERE team_id = ? AND kind = ?',
      params: [to, done, teamId, kind],
    },
    {
      sql: `INSERT INTO finance_ledger (team_id, season_id, turn_index, category, amount_m, memo)
              VALUES (?, ?, ?, 'CONSTRUCTION', ?, ?)`,
      params: [teamId, st.seasonId, st.turnIndex, -r2(cost), `${kind}:${to}`],
    },
  ];
}

/** Works done by `turnIndex`: the new level (the stadium's seats with it). */
function completionStatements(turnIndex: number): SqlStatement[] {
  const f = content().finance;
  return [
    {
      sql: `UPDATE teams SET stadium_capacity = (SELECT CASE f.upgrading_to ${[1, 2, 3, 4, 5]
        .map((l) => `WHEN ${l} THEN ${facilityEffect('STADIUM', l, f)}`)
        .join(' ')} END FROM facilities f WHERE f.team_id = teams.team_id AND f.kind = 'STADIUM')
              WHERE team_id IN (SELECT team_id FROM facilities WHERE kind = 'STADIUM'
                AND upgrading_to IS NOT NULL AND complete_turn_index <= ?)`,
      params: [turnIndex],
    },
    {
      sql: `UPDATE facilities SET level = upgrading_to, upgrading_to = NULL, complete_turn_index = NULL
              WHERE upgrading_to IS NOT NULL AND complete_turn_index <= ?`,
      params: [turnIndex],
    },
  ];
}

/** The finance screen (docs/06 §4.13). */
export async function financeData(db: SqlExecutor): Promise<FinanceData> {
  await ensureFinance(db);
  const st = await turnState(db);
  const f = content().finance;
  const user = await userAbbr(db);
  const b = (await clubBooks(db)).get(user)!;
  const lv = (await facilityLevels(db)).get(user)!;
  const scale = await scaleOf(db, st.seasonId);
  const cap = await seasonCap(db, st.seasonId);
  const rows = (seasonId: number) =>
    db.query(
      `SELECT category, turn_index, SUM(amount_m) AS m FROM finance_ledger
        WHERE team_id = ? AND season_id = ? GROUP BY category, turn_index ORDER BY turn_index, category`,
      [b.id, seasonId],
    );
  const sumBy = (rs: Record<string, unknown>[]) => {
    const m = new Map<string, number>();
    for (const r of rs) m.set(String(r['category']), (m.get(String(r['category'])) ?? 0) + Number(r['m']));
    return [...m].map(([category, amount]) => ({ category, amount: r2(amount) })).sort((a, c) => c.amount - a.amount);
  };
  const now = await rows(st.seasonId);
  const before = st.seasonId > 1 ? await rows(st.seasonId - 1) : [];
  const turns = new Map<number, number>();
  for (const r of now) turns.set(Number(r['turn_index']), (turns.get(Number(r['turn_index'])) ?? 0) + Number(r['m']));
  const firstTurn = st.turnIndex - turnOrdinal(st.turnCode);
  const work = new Map(
    (
      await db.query('SELECT kind, upgrading_to, complete_turn_index FROM facilities WHERE team_id = ? ORDER BY kind', [b.id])
    ).map((r) => [String(r['kind']), r['upgrading_to'] === null ? undefined : { to: Number(r['upgrading_to']), at: Number(r['complete_turn_index']) }]),
  );
  const crisis = isCrisis(b.cash, b.loan, f);
  const net = (xs: { amount: number }[]) => r2(xs.reduce((t, x) => t + x.amount, 0));
  const season = sumBy(now);
  const last = sumBy(before);
  return {
    year: st.year,
    cash: r2(b.cash),
    loan: r2(b.loan),
    loanMax: r2(f.loan.max),
    loanRate: f.loan.rate,
    crisis,
    popularity: b.popularity,
    market: b.market,
    budget: { value: b.budget, min: f.expense.scouting.min, max: f.expense.scouting.max, scale },
    cap: { cap: cap.cap, floor: cap.floor, payroll: r2((await payrolls(db, st)).get(user) ?? 0) },
    season: { rows: season, net: net(season) },
    ...(before.length ? { last: { rows: last, net: net(last) } } : {}),
    turns: [...turns].map(([t, m]) => ({ turn: t - firstTurn, net: r2(m) })),
    upkeep: r2(upkeepOf(lv, f) * scale),
    facilities: FACILITY_KINDS.map((k) => {
      const up = upgradeOf(k, lv[k], f, scale);
      const w = work.get(k);
      return {
        kind: k,
        level: lv[k],
        effect: facilityEffect(k, lv[k], f),
        upkeep: r2(f.facilities[k].upkeep[lv[k] - 1]! * scale),
        ...(up && !w ? { next: { to: up.to, cost: r2(up.cost), weeks: k === 'STADIUM' ? completionTurn(k, up.weeks, st.turnIndex, TURNS_PER_YEAR, turnOrdinal('P1')) - st.turnIndex : up.weeks, effect: facilityEffect(k, up.to, f) } } : {}),
        ...(w ? { upgrading: { to: w.to, turnsLeft: Math.max(0, w.at - st.turnIndex) } } : {}),
      };
    }),
    recovery: await recoveryView(db, st, scale),
  };
}

/** The recovery facility on the finance screen (ADR-018): its level, the spots open, the next level. */
async function recoveryView(db: SqlExecutor, st: TurnState, scale: number): Promise<FinanceData['recovery']> {
  const F = content().venues.facility;
  const rooms = content().venues.venues.filter((v) => v.facilityLevel !== undefined);
  const r = await recoveryFacility(db);
  const max = F.upkeep.length;
  const room = (l: number) => rooms.find((v) => v.facilityLevel === l)?.nameJa ?? '';
  return {
    level: r.level,
    max,
    upkeep: r2(F.upkeep[r.level - 1]! * scale),
    venues: rooms.filter((v) => v.facilityLevel! <= r.level).map((v) => v.nameJa),
    ...(r.upgradingTo === undefined && r.level < max ? { next: { to: r.level + 1, cost: r2(F.cost[r.level - 1]! * scale), weeks: F.weeks[r.level - 1]!, venue: room(r.level + 1) } } : {}),
    ...(r.upgradingTo !== undefined ? { upgrading: { to: r.upgradingTo, turnsLeft: Math.max(0, r.completeTurn! - st.turnIndex) } } : {}),
  };
}

/** Orders the recovery facility's next level (ADR-018): like any facility, the user's club only. */
export async function upgradeRecovery(db: SqlExecutor): Promise<FinanceData> {
  await ensureFinance(db);
  const st = await turnState(db);
  const f = content().finance;
  const F = content().venues.facility;
  const user = await userAbbr(db);
  const b = (await clubBooks(db)).get(user)!;
  const r = await recoveryFacility(db);
  if (r.upgradingTo !== undefined) throw new Error('already under way');
  if (r.level >= F.upkeep.length) throw new Error('at the top level');
  if (isCrisis(b.cash, b.loan, f)) throw new Error('crisis');
  const cost = F.cost[r.level - 1]! * (await scaleOf(db, st.seasonId));
  if (b.cash - cost < -(f.loan.max - b.loan)) throw new Error('not enough cash');
  const s = settleCash(b.cash - cost, b.loan, f);
  await db.execBatch([
    { sql: "INSERT OR IGNORE INTO facilities (team_id, kind, level) VALUES (?, 'RECOVERY', ?)", params: [b.id, r.level] },
    {
      sql: "UPDATE facilities SET upgrading_to = ?, complete_turn_index = ? WHERE team_id = ? AND kind = 'RECOVERY'",
      params: [r.level + 1, st.turnIndex + F.weeks[r.level - 1]!, b.id],
    },
    {
      sql: `INSERT INTO finance_ledger (team_id, season_id, turn_index, category, amount_m, memo)
              VALUES (?, ?, ?, 'CONSTRUCTION', ?, ?)`,
      params: [b.id, st.seasonId, st.turnIndex, -r2(cost), `RECOVERY:${r.level + 1}`],
    },
    { sql: 'UPDATE teams SET cash_m = ? WHERE team_id = ?', params: [s.cash, b.id] },
    {
      sql: `INSERT INTO loans (team_id, balance_m, rate) VALUES (?, ?, ?)
              ON CONFLICT(team_id) DO UPDATE SET balance_m = excluded.balance_m`,
      params: [b.id, s.loan, f.loan.rate],
    },
  ]);
  return financeData(db);
}

/** Orders the next level of a facility; refused in the crisis or without the cash and loan room. */
export async function upgradeFacility(db: SqlExecutor, kind: FacilityKind): Promise<FinanceData> {
  await ensureFinance(db);
  const st = await turnState(db);
  const f = content().finance;
  const user = await userAbbr(db);
  const b = (await clubBooks(db)).get(user)!;
  const lv = (await facilityLevels(db)).get(user)!;
  const [busy] = await db.query('SELECT upgrading_to FROM facilities WHERE team_id = ? AND kind = ?', [b.id, kind]);
  if (busy?.['upgrading_to'] !== null && busy?.['upgrading_to'] !== undefined) throw new Error('already under way');
  if (isCrisis(b.cash, b.loan, f)) throw new Error('crisis');
  const up = upgradeOf(kind, lv[kind], f, await scaleOf(db, st.seasonId));
  if (!up) throw new Error('at the top level');
  if (b.cash - up.cost < -(f.loan.max - b.loan)) throw new Error('not enough cash');
  const s = settleCash(b.cash - up.cost, b.loan, f);
  await db.execBatch([
    ...orderStatements(b.id, st, kind, up.to, up.weeks, up.cost),
    { sql: 'UPDATE teams SET cash_m = ? WHERE team_id = ?', params: [s.cash, b.id] },
    {
      sql: `INSERT INTO loans (team_id, balance_m, rate) VALUES (?, ?, ?)
              ON CONFLICT(team_id) DO UPDATE SET balance_m = excluded.balance_m`,
      params: [b.id, s.loan, f.loan.rate],
    },
  ]);
  return financeData(db);
}

/** Sets the user's scouting budget [$M a year] (docs/02 §8.3). */
export async function setScoutingBudget(db: SqlExecutor, m: number): Promise<FinanceData> {
  await ensureFinance(db);
  const S = content().finance.expense.scouting;
  const v = Math.min(S.max, Math.max(S.min, Math.round(m * 2) / 2));
  await db.execBatch([{ sql: 'UPDATE teams SET scouting_budget_m = ? WHERE is_user = 1', params: [v] }]);
  return financeData(db);
}

/** The scouting budget by club. */
export async function scoutingBudgets(db: SqlExecutor): Promise<Map<string, number>> {
  await ensureFinance(db);
  return new Map((await db.query('SELECT abbr, scouting_budget_m FROM teams')).map((r) => [String(r['abbr']), Number(r['scouting_budget_m'])]));
}
