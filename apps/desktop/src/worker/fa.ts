/**
 * Free agency in the worker (T4-06, docs/02 §7.4): O3 and O4 are sealed-bid turns. The user's
 * offers wait in `fa_offers`; at the end of the turn the AI clubs bid for their needs and each
 * free agent (best first) takes the best offer worth at least `minRatio` of the ask. O4's ask is
 * 5–15% lower. Outside O3–O4 a free agent answers an offer at once, like a re-signing talk.
 * @see docs/02_gdd.md §7.4, docs/08_data_model.md §6
 */
import { rosterGroup } from '@etoile/content';
import {
  ageIn,
  gmEyeSd,
  gmFaBid,
  gmFaScore,
  gmPayrollShare,
  answerOffer,
  bestOffer,
  money,
  rosterNeeds,
  secondTurnDrop,
  turnPhase,
  wantedYears,
  type Answer,
  type Offer,
  type OfferContext,
} from '@etoile/core';
import { createRng } from '@etoile/engine';
import {
  activeContracts,
  deadMoney,
  loadDevRows,
  seasonCap,
  seasonGames,
  signStatement,
  turnState,
  yearsLeft,
  type DevRow,
  type SqlExecutor,
  type SqlStatement,
  type TurnState,
} from '@etoile/persistence';
import type { FreeAgentsData } from '../ipc/protocol.ts';
import { content, economy } from './content.ts';
import { delegated } from './delegate.ts';
import { askOf, draftReserve, ensureContracts, rarities, teamIds, userAbbr } from './contracts.ts';
import { gmModes, gmProfiles } from './gm.ts';
import { crisisClubs, facilityLevels, inCrisis } from './finance.ts';

const bidding = (turnCode: string) => turnCode === 'O3' || turnCode === 'O4';

/** The roster limit of a turn (docs/02 §9.1: 60 in the off-season up to O7, else 46). */
function rosterMax(turnCode: string): number {
  const R = economy().roster;
  return turnPhase(turnCode) === 'OFFSEASON' && turnCode !== 'O8' ? R.offseasonMax : R.max;
}

/** A free agent's ask this turn (O4 and later: lower by the second turn's drop). */
function faAsk(
  p: DevRow,
  st: TurnState,
  master: bigint,
  rar: ReadonlyMap<number, string[]>,
): number {
  const ask = askOf(p, st.year, rar);
  if (st.turnCode === 'O3') return ask;
  const drop = secondTurnDrop(createRng(master, `fa-drop-${st.year}-${p.playerId}`), economy());
  return money(Math.max(economy().minSalary, ask * (1 - drop)));
}

interface Books {
  readonly payroll: Map<string, number>;
  readonly roster: Map<string, DevRow[]>;
  readonly cap: number;
}

async function books(db: SqlExecutor, st: TurnState): Promise<Books> {
  const payroll = new Map<string, number>();
  for (const c of await activeContracts(db))
    if (yearsLeft(c, st.year) > 0) payroll.set(c.team, (payroll.get(c.team) ?? 0) + c.salary);
  for (const [t, m] of await deadMoney(db, st.seasonId)) payroll.set(t, (payroll.get(t) ?? 0) + m);
  const roster = new Map<string, DevRow[]>();
  for (const p of await loadDevRows(db)) roster.set(p.team, [...(roster.get(p.team) ?? []), p]);
  return { payroll, roster, cap: (await seasonCap(db, st.seasonId)).cap };
}

/** How the club looks to the free agent (docs/02 §7.4). */
async function contexts(db: SqlExecutor, st: TurnState, b: Books) {
  const wins = new Map<string, number>();
  const games = new Map<string, number>();
  for (const g of await seasonGames(db, st.seasonId - 1)) {
    if (g.status !== 'FINAL' || g.kind !== 'REGULAR') continue;
    const h = g.homeScore ?? 0;
    const a = g.awayScore ?? 0;
    for (const [t, w] of [
      [g.home, h > a ? 1 : h === a ? 0.5 : 0],
      [g.away, a > h ? 1 : h === a ? 0.5 : 0],
    ] as const) {
      wins.set(t, (wins.get(t) ?? 0) + w);
      games.set(t, (games.get(t) ?? 0) + 1);
    }
  }
  const former = new Map(
    (
      await db.query(
        // Each player's last contract (T7-02: a join on the grouped table, not a subquery a row).
        `SELECT c.player_id, t.abbr FROM contracts c JOIN teams t USING (team_id)
           JOIN (SELECT player_id, MAX(contract_id) AS last_id FROM contracts GROUP BY player_id) x
             ON x.last_id = c.contract_id
          ORDER BY c.player_id`,
      )
    ).map((r) => [Number(r['player_id']), String(r['abbr'])]),
  );
  // The facilities' appeal: their mean level, Lv1 = 0 … Lv5 = 1 (docs/02 §7.4, T4-10).
  const levels = await facilityLevels(db);
  const appeal = (team: string) => {
    const l = levels.get(team);
    return l
      ? (Object.values(l).reduce((t, x) => t + x, 0) / Object.values(l).length - 1) / 4
      : economy().fa.facilities;
  };
  return (team: string, p: DevRow): OfferContext => {
    const better = (b.roster.get(team) ?? []).filter(
      (x) => x.position === p.position && x.ovr > p.ovr,
    ).length;
    return {
      win: games.get(team) ? wins.get(team)! / games.get(team)! : 0.5,
      time: better === 0 ? 1 : better === 1 ? 0.5 : 0.2,
      facilities: appeal(team),
      ties: former.get(p.playerId) === team ? 1 : 0,
    };
  };
}

/** The smallest jersey number free in a club. */
async function freeJersey(db: SqlExecutor, team: string, taken: Set<number>): Promise<number> {
  for (const r of await db.query(
    'SELECT p.jersey_no FROM players p JOIN teams t USING (team_id) WHERE t.abbr = ? AND p.jersey_no IS NOT NULL',
    [team],
  ))
    taken.add(Number(r['jersey_no']));
  for (let n = 1; n <= 99; n++) if (!taken.has(n)) return (taken.add(n), n);
  return 0;
}

async function signFa(
  db: SqlExecutor,
  st: TurnState,
  p: DevRow,
  team: string,
  teamId: number,
  offer: Offer,
  taken: Map<string, Set<number>>,
): Promise<SqlStatement[]> {
  if (!taken.has(team)) taken.set(team, new Set());
  const jersey = await freeJersey(db, team, taken.get(team)!);
  return [
    {
      sql: "UPDATE players SET status = 'ACTIVE', team_id = ?, jersey_no = ? WHERE player_id = ?",
      params: [teamId, jersey, p.playerId],
    },
    signStatement({
      playerId: p.playerId,
      teamId,
      type: offer.salary <= economy().minSalary ? 'MINIMUM' : 'STANDARD',
      seasonId: st.seasonId,
      years: offer.years,
      salary: money(offer.salary),
      guarantee: offer.guarantee,
      turnIndex: st.turnIndex,
    }),
  ];
}

/** The free agents screen. @see docs/02 §7.4 */
export async function freeAgentsData(db: SqlExecutor): Promise<FreeAgentsData> {
  await ensureContracts(db);
  const st = await turnState(db);
  const master = BigInt(st.masterSeed);
  const user = await userAbbr(db);
  const b = await books(db, st);
  const rar = await rarities(db);
  const mine = new Map(
    (
      await db.query(
        `SELECT o.player_id, o.salary_m, o.years, o.guarantee_pct FROM fa_offers o JOIN teams t USING (team_id)
          WHERE t.abbr = ? AND o.season_id = ? AND o.turn_code = ? AND o.status = 'PENDING' ORDER BY o.player_id`,
        [user, st.seasonId, st.turnCode],
      )
    ).map((r) => [
      Number(r['player_id']),
      {
        salary: Number(r['salary_m']),
        years: Number(r['years']),
        guarantee: Number(r['guarantee_pct']),
      },
    ]),
  );
  const pending = [...mine.values()].reduce((t, o) => t + o.salary, 0);
  const fas = (await loadDevRows(db, 'FA')).sort(
    (a, b2) => b2.ovr - a.ovr || a.playerId - b2.playerId,
  );
  return {
    turnCode: st.turnCode,
    bidding: bidding(st.turnCode),
    space: money(b.cap - (b.payroll.get(user) ?? 0) - pending),
    roster: (b.roster.get(user) ?? []).length + mine.size,
    rosterMax: rosterMax(st.turnCode),
    maxYears: economy().negotiation.maxYears,
    players: fas.map((p) => {
      const age = ageIn(p.birthYear, st.year);
      const offer = mine.get(p.playerId);
      return {
        id: p.playerId,
        name: p.name,
        position: p.position,
        age,
        ovr: p.ovr,
        ask: faAsk(p, st, master, rar),
        years: wantedYears(age, economy()),
        ...(offer ? { offer } : {}),
      };
    }),
  };
}

/**
 * The user's offer: in O3–O4 a sealed bid for the end of the turn (replacing an earlier one),
 * else an answer at once (a signing on ACCEPT).
 */
export async function faOffer(
  db: SqlExecutor,
  playerId: number,
  offer: Offer,
): Promise<{ readonly answer?: Answer; readonly data: FreeAgentsData }> {
  const eco = economy();
  const st = await turnState(db);
  const [row] = await db.query('SELECT status FROM players WHERE player_id = ?', [playerId]);
  if (row?.['status'] !== 'FA') throw new Error('not a free agent');
  if (offer.years < 1 || offer.years > eco.negotiation.maxYears)
    throw new Error('years out of range');
  if (offer.salary < eco.minSalary) throw new Error('below the minimum salary');
  if (offer.salary > eco.minSalary + 1e-9 && (await inCrisis(db, await userAbbr(db))))
    throw new Error('crisis');
  const before = await freeAgentsData(db);
  const prior = before.players.find((p) => p.id === playerId)!.offer;
  if (offer.salary - (prior?.salary ?? 0) > before.space + 1e-9) throw new Error('over the cap');
  if (!prior && before.roster >= before.rosterMax) throw new Error('the roster is full');
  const user = await userAbbr(db);
  const ids = await teamIds(db);
  if (bidding(st.turnCode)) {
    await db.execBatch([
      {
        sql: `DELETE FROM fa_offers WHERE player_id = ? AND team_id = ? AND season_id = ? AND turn_code = ? AND status = 'PENDING'`,
        params: [playerId, ids.get(user)!, st.seasonId, st.turnCode],
      },
      {
        sql: `INSERT INTO fa_offers (player_id, team_id, season_id, turn_code, salary_m, years, guarantee_pct, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
        params: [
          playerId,
          ids.get(user)!,
          st.seasonId,
          st.turnCode,
          money(offer.salary),
          offer.years,
          offer.guarantee,
        ],
      },
    ]);
    return { data: await freeAgentsData(db) };
  }
  const p = (await loadDevRows(db, 'FA')).find((x) => x.playerId === playerId)!;
  const ask = before.players.find((x) => x.id === playerId)!.ask;
  const answer = answerOffer(offer, ask, ageIn(p.birthYear, st.year), 1, eco);
  if (answer.kind === 'ACCEPT')
    await db.execBatch(await signFa(db, st, p, user, ids.get(user)!, offer, new Map()));
  return { answer, data: await freeAgentsData(db) };
}

/** Takes back the user's sealed offer. */
export async function faWithdraw(db: SqlExecutor, playerId: number): Promise<FreeAgentsData> {
  const st = await turnState(db);
  const ids = await teamIds(db);
  await db.execBatch([
    {
      sql: `UPDATE fa_offers SET status = 'WITHDRAWN' WHERE player_id = ? AND team_id = ? AND season_id = ?
              AND turn_code = ? AND status = 'PENDING'`,
      params: [playerId, ids.get(await userAbbr(db))!, st.seasonId, st.turnCode],
    },
  ]);
  return freeAgentsData(db);
}

/**
 * The end of O3/O4 (docs/08 §13.1 ②③): the AI clubs' offers for their needs, then each free
 * agent (best first) takes the best offer it accepts; clubs out of cap space or roster room by then
 * are passed over.
 */
export async function faResolution(
  db: SqlExecutor,
  st: TurnState,
): Promise<{
  readonly statements: SqlStatement[];
  readonly signed: readonly { readonly team: string; readonly name: string }[];
}> {
  if (!bidding(st.turnCode)) return { statements: [], signed: [] };
  const eco = economy();
  const master = BigInt(st.masterSeed);
  const user = await userAbbr(db);
  const ids = await teamIds(db);
  const b = await books(db, st);
  const ctxOf = await contexts(db, st, b);
  const rar = await rarities(db);
  const fas = (await loadDevRows(db, 'FA')).sort(
    (a, c) => c.ovr - a.ovr || a.playerId - c.playerId,
  );
  const ask = new Map(fas.map((p) => [p.playerId, faAsk(p, st, master, rar)]));
  type Bid = { team: string; offer: Offer; ctx: OfferContext; order: number; id?: number };
  const bids = new Map<number, Bid[]>();
  const add = (pid: number, bid: Bid) => bids.set(pid, [...(bids.get(pid) ?? []), bid]);
  for (const r of await db.query(
    `SELECT o.offer_id, o.player_id, t.abbr, o.salary_m, o.years, o.guarantee_pct FROM fa_offers o
       JOIN teams t USING (team_id) WHERE o.season_id = ? AND o.turn_code = ? AND o.status = 'PENDING'
      ORDER BY o.offer_id`,
    [st.seasonId, st.turnCode],
  )) {
    const p = fas.find((x) => x.playerId === Number(r['player_id']));
    if (!p) continue;
    const team = String(r['abbr']);
    add(p.playerId, {
      team,
      offer: {
        salary: Number(r['salary_m']),
        years: Number(r['years']),
        guarantee: Number(r['guarantee_pct']),
      },
      ctx: ctxOf(team, p),
      order: ids.get(team)!,
      id: Number(r['offer_id']),
    });
  }
  // The AI clubs: the best free agents of their most needed groups, within 95% of the cap; a
  // contender leans to veterans, a rebuilding club to youth (T4-09).
  const rng = createRng(master, `fa-ai-${st.turnIndex}`);
  const modes = await gmModes(db, st);
  const profiles = await gmProfiles(db, st);
  const crisis = await crisisClubs(db);
  const reserve = await draftReserve(db, st);
  // Free agency left to Hélène (T21-05): the user's club bids as an AI club does.
  const herFa = (await delegated(db)).has('FA');
  for (const team of [...ids.keys()].sort()) {
    if (team === user && !herFa) continue;
    const mode = modes.get(team) ?? 'MIDDLE';
    const profile = profiles.get(team) ?? { style: 'BALANCED' as const, acumen: 0 };
    // The GM's eye (T4-15): its misjudgement of each free agent's OVR this year.
    const sd = gmEyeSd(profile, 'FA', eco);
    const seen = new Map(
      fas.map((p) => [
        p.playerId,
        p.ovr + createRng(master, `fa-eye-${team}-${p.playerId}-${st.year}`).normal(0, sd),
      ]),
    );
    const appeal = (p: DevRow) =>
      gmFaScore({ ovr: seen.get(p.playerId)!, age: ageIn(p.birthYear, st.year) }, mode, eco);
    const roster = b.roster.get(team) ?? [];
    const needs = rosterNeeds(
      roster.map((p) => p.position),
      eco,
    );
    const bid = gmFaBid(mode, profile.style, eco);
    let room =
      gmPayrollShare(mode, profile.style, eco, profile.acumen) * b.cap -
      (b.payroll.get(team) ?? 0) -
      (reserve.get(team) ?? 0);
    let n = 0;
    for (const p of [...fas].sort((a, c) => appeal(c) - appeal(a) || a.playerId - c.playerId)) {
      if (n >= eco.fa.aiOffers || roster.length + n >= rosterMax(st.turnCode)) break;
      if (p.ovr < eco.fa.aiMinOvr || !needs.includes(rosterGroup(p.position))) continue;
      // It prices the player it sees (T4-15): an overrated free agent is overpaid.
      const misjudged =
        askOf({ ...p, ovr: seen.get(p.playerId)! }, st.year, rar) /
        Math.max(eco.minSalary, askOf(p, st.year, rar));
      const over = Math.min(
        eco.fa.aiMaxOverAsk,
        misjudged * bid * rng.uniform(eco.fa.aiOverAsk[0], eco.fa.aiOverAsk[1]),
      );
      const salary = money(Math.max(eco.minSalary, ask.get(p.playerId)! * over));
      if (salary > room) continue;
      // The crisis: only minimum contracts (docs/02 §8.3).
      if (crisis.has(team) && salary > eco.minSalary) continue;
      add(p.playerId, {
        team,
        offer: {
          salary,
          years: wantedYears(ageIn(p.birthYear, st.year), eco),
          guarantee: eco.negotiation.guaranteeBase,
        },
        ctx: ctxOf(team, p),
        order: ids.get(team)!,
      });
      room -= salary;
      n++;
    }
  }
  const statements: SqlStatement[] = [];
  const signed: { team: string; name: string }[] = [];
  const taken = new Map<string, Set<number>>();
  const payroll = new Map(b.payroll);
  const size = new Map([...b.roster].map(([t, r]) => [t, r.length]));
  for (const p of fas) {
    const list = (bids.get(p.playerId) ?? []).filter(
      (x) =>
        (payroll.get(x.team) ?? 0) + x.offer.salary <= b.cap + 1e-9 &&
        (size.get(x.team) ?? 0) < rosterMax(st.turnCode),
    );
    const win = bestOffer(list, ask.get(p.playerId)!, eco);
    for (const x of bids.get(p.playerId) ?? [])
      if (x.id !== undefined)
        statements.push({
          sql: 'UPDATE fa_offers SET status = ?, score = ? WHERE offer_id = ?',
          params: [x === win ? 'WON' : 'LOST', null, x.id],
        });
    if (!win) continue;
    statements.push(...(await signFa(db, st, p, win.team, ids.get(win.team)!, win.offer, taken)));
    payroll.set(win.team, (payroll.get(win.team) ?? 0) + win.offer.salary);
    size.set(win.team, (size.get(win.team) ?? 0) + 1);
    signed.push({ team: win.team, name: p.name });
  }
  return { statements, signed };
}
