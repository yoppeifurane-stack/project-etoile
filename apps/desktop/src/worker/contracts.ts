/**
 * Contracts in the worker (T4-05): the league's starting contracts, the cap of each season, the
 * user's contracts screen, re-signing talks, releases with dead money, and the expiry at O2.
 * @see docs/02_gdd.md §8.1, §8.4, docs/08_data_model.md §6, §13.1
 */
import {
  ageIn,
  answerOffer,
  askingSalary,
  deadCap,
  frontResign,
  gmPayrollShare,
  gmResign,
  money,
  rookieSalary,
  turnPhase,
  salaryCap,
  wantedYears,
  type Answer,
  type Offer,
} from '@etoile/core';
import { createRng } from '@etoile/engine';
import {
  activeContracts,
  deadCapStatement,
  deadMoney,
  endContractStatement,
  loadDevRows,
  negotiationOf,
  seasonCap,
  signStatement,
  toFreeAgentStatements,
  turnState,
  yearsLeft,
  type ContractRow,
  type DevRow,
  type SqlExecutor,
  type SqlStatement,
  type TurnState,
} from '@etoile/persistence';
import type { ContractsData } from '../ipc/protocol.ts';
import { content, economy } from './content.ts';
import { delegated, delegateNews, userMains } from './delegate.ts';
import { gmModes, gmProfiles } from './gm.ts';
import { crisisClubs, inCrisis } from './finance.ts';

export async function teamIds(db: SqlExecutor): Promise<Map<string, number>> {
  return new Map(
    (await db.query('SELECT team_id, abbr FROM teams ORDER BY team_id')).map((r) => [
      String(r['abbr']),
      Number(r['team_id']),
    ]),
  );
}

/**
 * The money an AI club keeps for its coming draft class before the draft (O1–O5): each of its
 * picks of the year at the rookie salary of the middle of its round (T4-14: the clubs filled the
 * cap in free agency and the class at O6 took them over it). @see docs/02 §7.6
 */
export async function draftReserve(db: SqlExecutor, st: TurnState): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!/^O[1-5]$/.test(st.turnCode)) return out;
  const eco = economy();
  const clubs = (await teamIds(db)).size;
  const picks = await db.query(
    `SELECT t.abbr, d.round FROM draft_picks d JOIN teams t ON t.team_id = d.current_team_id
      WHERE d.year = ? AND d.player_id IS NULL ORDER BY d.pick_id`,
    [st.year],
  );
  const rounds = Math.max(1, ...picks.map((r) => Number(r['round'])));
  for (const r of picks) {
    const mid = (Number(r['round']) - 1) * clubs + Math.ceil(clubs / 2);
    out.set(String(r['abbr']), (out.get(String(r['abbr'])) ?? 0) + rookieSalary(mid, rounds * clubs, eco));
  }
  return out;
}

let autopilot = false;

/**
 * The league-sim's autopilot (docs/05 §11, T4-14): the AI GM runs every club, the user's too
 * (`userAbbr` then names no club). The app never sets it.
 */
export function setAutopilot(on: boolean): void {
  autopilot = on;
}

export async function userAbbr(db: SqlExecutor): Promise<string> {
  if (autopilot) return '';
  const [u] = await db.query(
    'SELECT t.abbr FROM save_meta m JOIN teams t ON t.team_id = m.user_team_id',
  );
  return String(u!['abbr']);
}

/** Rarities of each player's positive abilities. */
export async function rarities(db: SqlExecutor): Promise<Map<number, string[]>> {
  const byId = new Map(content().abilities.map((a) => [a.id, a]));
  const out = new Map<number, string[]>();
  for (const r of await db.query(
    // Not the retired (T7-02): nobody signs or trades them.
    `SELECT b.player_id, b.ability_id FROM player_abilities b JOIN players p USING (player_id)
      WHERE p.status <> 'RETIRED' ORDER BY b.player_id, b.slot`,
  )) {
    const a = byId.get(String(r['ability_id']));
    if (!a || a.category !== 'POSITIVE') continue;
    const id = Number(r['player_id']);
    out.set(id, [...(out.get(id) ?? []), a.rarity]);
  }
  return out;
}

/** The player's ask this year. @see docs/02 §8.4 */
export function askOf(p: DevRow, year: number, rar: ReadonlyMap<number, string[]>): number {
  return askingSalary(
    {
      ovr: p.ovr,
      position: p.position,
      age: ageIn(p.birthYear, year),
      rarities: rar.get(p.playerId) ?? [],
      popularity: p.popularity,
      personality: p.personality,
      morale: p.morale,
    },
    economy(),
  );
}

/**
 * The league's contracts the first time a save needs them (new games and saves from before
 * T4-05): each season's cap from content/economy.json, then every player signed for 1–4 more
 * seasons at the ask ± 15%, each club scaled down to at most `payrollShare` of the cap.
 */
export async function ensureContracts(db: SqlExecutor): Promise<void> {
  const [n] = await db.query('SELECT COUNT(*) AS n FROM contracts');
  if (Number(n!['n']) > 0) return;
  const eco = economy();
  const st = await turnState(db);
  const statements: SqlStatement[] = [];
  const seasons = await db.query('SELECT season_id, year FROM seasons ORDER BY season_id');
  for (const s of seasons) {
    const cap = salaryCap(Number(s['year']) - st.firstYear, eco);
    statements.push({
      sql: 'UPDATE seasons SET salary_cap_m = ?, cap_floor_m = ? WHERE season_id = ?',
      params: [cap, money(cap * eco.cap.floor), Number(s['season_id'])],
    });
  }
  const cap = salaryCap(st.year - st.firstYear, eco);
  const rows = await loadDevRows(db);
  const rar = await rarities(db);
  const ids = await teamIds(db);
  const master = BigInt(st.masterSeed);
  const byTeam = new Map<string, { p: DevRow; salary: number; years: number }[]>();
  for (const p of rows) {
    const rng = createRng(master, `contract-${p.playerId}`);
    const salary = askOf(p, st.year, rar) * rng.uniform(0.85, 1.15);
    const years = rng.int(1, eco.start.maxYears);
    byTeam.set(p.team, [...(byTeam.get(p.team) ?? []), { p, salary, years }]);
  }
  for (const [team, list] of [...byTeam].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const total = list.reduce((t, x) => t + x.salary, 0);
    const k = Math.min(1, (eco.start.payrollShare * cap) / total);
    for (const x of list)
      statements.push(
        signStatement({
          playerId: x.p.playerId,
          teamId: ids.get(team)!,
          type: 'STANDARD',
          seasonId: st.seasonId,
          years: x.years,
          salary: money(Math.max(eco.minSalary, x.salary * k)),
          guarantee: eco.start.guarantee,
          turnIndex: st.turnIndex,
        }),
      );
  }
  await db.execBatch(statements);
}

/** Talks are open in the off-season up to O2 for contracts that ended last season. */
const talksOpen = (turnCode: string) => turnCode === 'O1' || turnCode === 'O2';

/** The user's contracts screen. @see docs/02 §8.4 */
export async function contractsData(db: SqlExecutor): Promise<ContractsData> {
  await ensureContracts(db);
  const st = await turnState(db);
  const user = await userAbbr(db);
  const { cap, floor } = await seasonCap(db, st.seasonId);
  const dead = (await deadMoney(db, st.seasonId)).get(user) ?? 0;
  const contracts = await activeContracts(db, user);
  const active = (await loadDevRows(db)).filter((p) => p.team === user);
  const squad = (await loadDevRows(db, 'PRACTICE')).filter((p) => p.team === user);
  const onSquad = new Set(squad.map((p) => p.playerId));
  const players = new Map([...active, ...squad].map((p) => [p.playerId, p]));
  const firstRound = new Set(
    (await db.query('SELECT player_id FROM players WHERE draft_round = 1')).map((r) => Number(r['player_id'])),
  );
  const rar = await rarities(db);
  const payroll = money(
    contracts.filter((c) => yearsLeft(c, st.year) > 0).reduce((t, c) => t + c.salary, 0),
  );
  const rows: ContractsData['players'][number][] = [];
  for (const c of contracts) {
    const p = players.get(c.playerId);
    if (!p) continue;
    const left = yearsLeft(c, st.year);
    const talk = left === 0 ? await negotiationOf(db, c.playerId, st.turnIndex) : undefined;
    rows.push({
      id: c.playerId,
      name: p.name,
      position: p.position,
      age: ageIn(p.birthYear, st.year),
      ovr: p.ovr,
      salary: c.salary,
      yearsLeft: left,
      guarantee: c.guarantee,
      type: c.type,
      practice: onSquad.has(c.playerId),
      ...(left === 0 && talksOpen(st.turnCode) && c.type === 'ROOKIE' && firstRound.has(c.playerId)
        ? { option: optionSalary(c.salary, askOf(p, st.year, rar)) }
        : {}),
      dead: deadCap({ salary: c.salary, yearsLeft: left, guarantee: c.guarantee }),
      ...(left === 0
        ? {
            ask: talk?.ask ?? askOf(p, st.year, rar),
            canTalk: talksOpen(st.turnCode) && talk?.status !== 'REJECTED' && talk?.status !== 'ACCEPTED',
            round: talk?.round ?? 0,
          }
        : {}),
    });
  }
  rows.sort((a, b) => a.yearsLeft - b.yearsLeft || b.salary - a.salary || a.id - b.id);
  return {
    year: st.year,
    turnCode: st.turnCode,
    cap,
    floor,
    payroll,
    dead,
    space: money(cap - payroll - dead),
    talksOpen: talksOpen(st.turnCode),
    maxYears: economy().negotiation.maxYears,
    roster: {
      n: active.length,
      max: turnPhase(st.turnCode) === 'OFFSEASON' && st.turnCode !== 'O8' ? economy().roster.offseasonMax : economy().roster.max,
      practice: squad.length,
      practiceMax: economy().roster.practiceSquad,
      practiceAge: economy().gm.practiceSquad.maxAge,
    },
    players: rows,
  };
}

/** One offer to an expiring player (docs/02 §8.4: up to `rounds` a turn). */
export async function negotiate(
  db: SqlExecutor,
  playerId: number,
  offer: Offer,
): Promise<{ readonly answer: Answer; readonly data: ContractsData }> {
  const eco = economy();
  const st = await turnState(db);
  if (!talksOpen(st.turnCode)) throw new Error('re-signing talks are open at O1 and O2');
  const user = await userAbbr(db);
  const c = (await activeContracts(db, user)).find((x) => x.playerId === playerId);
  if (!c || yearsLeft(c, st.year) > 0) throw new Error('not an expiring contract of the club');
  if (offer.years < 1 || offer.years > eco.negotiation.maxYears) throw new Error('years out of range');
  if (offer.salary < eco.minSalary) throw new Error('below the minimum salary');
  // The crisis: only minimum contracts (docs/02 §8.3, T4-10).
  if (offer.salary > eco.minSalary + 1e-9 && (await inCrisis(db, user))) throw new Error('crisis');
  const p = (await loadDevRows(db)).find((x) => x.playerId === playerId)!;
  const talk = await negotiationOf(db, playerId, st.turnIndex);
  if (talk && talk.status !== 'OPEN') throw new Error('the talk is over for this turn');
  const ask = talk?.ask ?? askOf(p, st.year, await rarities(db));
  const round = (talk?.round ?? 0) + 1;
  const before = await contractsData(db);
  if (offer.salary > before.space + 1e-9) throw new Error('over the cap');
  const answer = answerOffer(offer, ask, ageIn(p.birthYear, st.year), round, eco);
  const status = answer.kind === 'ACCEPT' ? 'ACCEPTED' : answer.kind === 'REJECT' ? 'REJECTED' : 'OPEN';
  const statements: SqlStatement[] = [
    talk
      ? {
          sql: 'UPDATE negotiations SET round = ?, last_offer_json = ?, status = ? WHERE negotiation_id = ?',
          params: [round, JSON.stringify(offer), status, talk.id],
        }
      : {
          sql: `INSERT INTO negotiations (player_id, team_id, kind, season_id, turn_index, round, ask_json,
                  last_offer_json, status) VALUES (?, ?, 'RESIGN', ?, ?, ?, ?, ?, ?)`,
          params: [playerId, c.teamId, st.seasonId, st.turnIndex, round, JSON.stringify({ salary: ask }), JSON.stringify(offer), status],
        },
  ];
  if (answer.kind === 'ACCEPT')
    statements.push(
      endContractStatement(c.contractId, 'EXPIRED'),
      signStatement({
        playerId,
        teamId: c.teamId,
        type: 'STANDARD',
        seasonId: st.seasonId,
        years: offer.years,
        salary: money(offer.salary),
        guarantee: offer.guarantee,
        turnIndex: st.turnIndex,
      }),
    );
  if (answer.kind === 'REJECT')
    statements.push({
      sql: 'UPDATE players SET morale = MAX(0, morale + ?) WHERE player_id = ?',
      params: [eco.negotiation.rejectMorale, playerId],
    });
  await db.execBatch(statements);
  return { answer, data: await contractsData(db) };
}

/** Releases a player: dead money (guaranteed years) this season and the next; the player is a free agent. */
export async function release(db: SqlExecutor, playerId: number): Promise<ContractsData> {
  const st = await turnState(db);
  const user = await userAbbr(db);
  const c = (await activeContracts(db, user)).find((x) => x.playerId === playerId);
  if (!c) throw new Error('no contract with the club');
  await db.execBatch(releaseStatements(c, st));
  return contractsData(db);
}

/** The user takes a first-round rookie's fifth-year option (O1–O2). @see docs/02 §7.3 */
export async function exerciseOption(db: SqlExecutor, playerId: number): Promise<ContractsData> {
  const st = await turnState(db);
  const data = await contractsData(db);
  const p = data.players.find((x) => x.id === playerId);
  if (!p || p.option === undefined) throw new Error('no option for this player');
  const c = (await activeContracts(db, await userAbbr(db))).find((x) => x.playerId === playerId)!;
  await db.execBatch([
    endContractStatement(c.contractId, 'EXPIRED'),
    signStatement({ playerId, teamId: c.teamId, type: 'OPTION', seasonId: st.seasonId, years: 1, salary: p.option, guarantee: 100, turnIndex: st.turnIndex }),
  ]);
  return contractsData(db);
}

/** The fifth-year option's salary: the rookie salary or the share of the ask, whichever is more. */
export function optionSalary(rookieSalary: number, ask: number): number {
  return money(Math.max(rookieSalary, ask * economy().gm.option.share));
}

/** Releasing a player: the contract ends, dead money this and next season, the player to FA. */
export function releaseStatements(c: ContractRow, st: TurnState): SqlStatement[] {
  const d = deadCap({ salary: c.salary, yearsLeft: yearsLeft(c, st.year), guarantee: c.guarantee });
  const statements: SqlStatement[] = [endContractStatement(c.contractId, 'RELEASED'), ...toFreeAgentStatements(c.playerId)];
  if (d.now > 0) statements.push(deadCapStatement(c.teamId, st.seasonId, c.playerId, d.now, 'RELEASE'));
  if (d.next > 0)
    // On this season's row: next season's does not exist yet (`deadMoney` counts it a season on).
    statements.push(deadCapStatement(c.teamId, st.seasonId, c.playerId, d.next, 'RELEASE_NEXT'));
  return statements;
}

/**
 * O2's step ② (docs/08 §13.1): contracts that ended last season. The user's players not
 * re-signed leave as free agents. AI clubs re-sign the best of theirs whose ask fits the cap
 * (OVR order; AI GM details are T4-09) and let the rest go.
 */
export async function expiryStatements(db: SqlExecutor, st: TurnState): Promise<SqlStatement[]> {
  const eco = economy();
  const user = await userAbbr(db);
  const contracts = await activeContracts(db);
  const rows = [...(await loadDevRows(db)), ...(await loadDevRows(db, 'PRACTICE'))];
  const players = new Map(rows.map((p) => [p.playerId, p]));
  const modes = await gmModes(db, st);
  const profiles = await gmProfiles(db, st);
  const firstRound = new Set(
    (await db.query('SELECT player_id FROM players WHERE draft_round = 1')).map((r) => Number(r['player_id'])),
  );
  const gmOf = (p: DevRow) => ({ id: p.playerId, position: p.position, ovr: p.ovr, age: ageIn(p.birthYear, st.year) });
  const rar = await rarities(db);
  const { cap } = await seasonCap(db, st.seasonId);
  const dead = await deadMoney(db, st.seasonId);
  const payroll = new Map<string, number>();
  for (const c of contracts)
    if (yearsLeft(c, st.year) > 0) payroll.set(c.team, (payroll.get(c.team) ?? 0) + c.salary);
  // Renewals left to Hélène (T21-05): the user's club decided as an AI club is, but never a main character.
  const herCall = (await delegated(db)).has('CONTRACTS');
  const mains = herCall ? await userMains(db) : new Set<number>();
  const kept: string[] = [];
  let letGo = 0;
  const expiring = contracts
    .filter((c) => yearsLeft(c, st.year) === 0)
    .map((c) => ({ c, p: players.get(c.playerId) }))
    .sort((a, b) => (b.p?.ovr ?? 0) - (a.p?.ovr ?? 0) || a.c.playerId - b.c.playerId);
  const out: SqlStatement[] = [];
  const crisis = await crisisClubs(db);
  const reserve = await draftReserve(db, st);
  for (const { c, p } of expiring) {
    out.push(endContractStatement(c.contractId, 'EXPIRED'));
    if (!p) continue;
    const ask = askOf(p, st.year, rar);
    const used = (payroll.get(c.team) ?? 0) + (dead.get(c.team) ?? 0);
    // The fifth-year option of a first-round rookie (T4-09): the AI takes it for a good player.
    if (c.team !== user && !crisis.has(c.team) && c.type === 'ROOKIE' && firstRound.has(c.playerId) && p.ovr >= eco.gm.option.minOvr) {
      const salary = optionSalary(c.salary, ask);
      if (used + salary <= cap) {
        out.push(signStatement({ playerId: c.playerId, teamId: c.teamId, type: 'OPTION', seasonId: st.seasonId, years: 1, salary, guarantee: 100, turnIndex: st.turnIndex }));
        payroll.set(c.team, (payroll.get(c.team) ?? 0) + salary);
        continue;
      }
    }
    // The AI GM (T4-09): the core first, no overpaying the rest, a rebuilding club lets the old go.
    const value = askingSalary({ ovr: p.ovr, position: p.position, age: ageIn(p.birthYear, st.year), rarities: rar.get(p.playerId) ?? [], popularity: 0, personality: 'LEADER', morale: 100 }, eco);
    const roster = rows.filter((x) => x.team === c.team).map(gmOf);
    // The front office (D-21, T6-02): a good one keeps its players for less, a poor one pays more.
    const profile = profiles.get(c.team) ?? { style: 'BALANCED' as const, acumen: 0 };
    const price = c.team === user ? ask : money(Math.max(eco.minSalary, ask * frontResign(profile, eco)));
    const hers = c.team === user && herCall && !mains.has(c.playerId);
    const keep =
      (c.team !== user || hers) &&
      !(crisis.has(c.team) && ask > eco.minSalary) &&
      gmResign({ ...gmOf(p), ask, value }, roster, modes.get(c.team) ?? 'MIDDLE', eco) &&
      used + price + (reserve.get(c.team) ?? 0) <=
        cap * gmPayrollShare(modes.get(c.team) ?? 'MIDDLE', profile.style, eco, profile.acumen);
    if (keep) {
      const age = ageIn(p.birthYear, st.year);
      const years = wantedYears(age, eco);
      out.push(
        signStatement({
          playerId: c.playerId,
          teamId: c.teamId,
          type: 'STANDARD',
          seasonId: st.seasonId,
          years,
          salary: price,
          guarantee: eco.negotiation.guaranteeBase,
          turnIndex: st.turnIndex,
        }),
      );
      payroll.set(c.team, (payroll.get(c.team) ?? 0) + price);
      if (hers) kept.push(p.name);
    } else {
      out.push(...toFreeAgentStatements(c.playerId));
      if (hers) letGo++;
    }
  }
  if (herCall) out.push(...delegateNews(st, 'CONTRACTS', kept, letGo ? { released: letGo } : {}));
  return out;
}
