/**
 * Trades in the worker (T4-07, docs/02 §7.5): the trade screen's data, the AI club's evaluation
 * with its reasons, carrying out a deal, and the AI clubs' proposals to the user (one turn to
 * answer). Trades are open in the off-season, the preseason and up to W11.
 * @see docs/02_gdd.md §7.5, docs/06_ui_ux.md §4.12
 */
import {
  ageIn,
  evaluateTrade,
  pickValue,
  rosterNeeds,
  rosterSurplus,
  teamMode,
  tradeValue,
  turnPhase,
  weekOf,
  TRADE_DEADLINE_WEEK,
  type ClubView,
  type TradePlayer,
  type TradeVerdict,
} from '@etoile/core';
import { rosterGroup } from '@etoile/content';
import { createRng } from '@etoile/engine';
import {
  activeContracts,
  deadMoney,
  loadDevRows,
  seasonCap,
  seasonGames,
  turnState,
  yearsLeft,
  type DevRow,
  type SqlExecutor,
  type SqlStatement,
  type TurnState,
} from '@etoile/persistence';
import type { TradeData, TradeProposal, TradeSide } from '../ipc/protocol.ts';
import { content, economy } from './content.ts';
import { ensureContracts, rarities, teamIds, userAbbr } from './contracts.ts';
import { ensureDraftClass } from './draft.ts';
import { gmModes, keptMains } from './gm.ts';

/** @see docs/02 §5.1, §7.5 */
export function tradeWindowOpen(turnCode: string): boolean {
  const phase = turnPhase(turnCode);
  if (phase === 'OFFSEASON' || phase === 'PRESEASON') return true;
  const w = weekOf(turnCode);
  return w !== undefined && w <= TRADE_DEADLINE_WEEK;
}

/** Regular season win shares (ties half) by club. */
export async function winShares(db: SqlExecutor, seasonId: number): Promise<Map<string, number>> {
  const w = new Map<string, number>();
  const n = new Map<string, number>();
  for (const g of await seasonGames(db, seasonId)) {
    if (g.status !== 'FINAL' || g.kind !== 'REGULAR') continue;
    const h = g.homeScore ?? 0;
    const a = g.awayScore ?? 0;
    for (const [t, x] of [
      [g.home, h > a ? 1 : h === a ? 0.5 : 0],
      [g.away, a > h ? 1 : h === a ? 0.5 : 0],
    ] as const) {
      w.set(t, (w.get(t) ?? 0) + x);
      n.set(t, (n.get(t) ?? 0) + 1);
    }
  }
  return new Map([...n].map(([t, k]) => [t, w.get(t)! / k]));
}

interface World {
  readonly st: TurnState;
  readonly user: string;
  readonly ids: Map<string, number>;
  readonly rows: Map<string, DevRow[]>;
  readonly players: Map<number, TradePlayer & { readonly name: string; readonly team: string }>;
  readonly views: Map<string, ClubView>;
  readonly payroll: Map<string, number>;
  readonly cap: number;
  readonly difficulty: string;
  /** Open draft picks by id (T4-08). */
  readonly picks: Map<number, PickAsset>;
  /** Players no AI deal moves: the main characters the event-sim's GM keeps (T7-16). */
  readonly kept: Set<number>;
}

interface PickAsset {
  readonly id: number;
  readonly team: string;
  readonly original: string;
  readonly year: number;
  readonly round: number;
  readonly overall?: number;
}

async function world(db: SqlExecutor): Promise<World> {
  await ensureContracts(db);
  await ensureDraftClass(db);
  const eco = economy();
  const st = await turnState(db);
  const user = await userAbbr(db);
  const ids = await teamIds(db);
  const rar = await rarities(db);
  const contracts = new Map((await activeContracts(db)).map((c) => [c.playerId, c]));
  const rows = new Map<string, DevRow[]>();
  const players = new Map<number, TradePlayer & { name: string; team: string }>();
  for (const p of await loadDevRows(db)) {
    rows.set(p.team, [...(rows.get(p.team) ?? []), p]);
    const c = contracts.get(p.playerId);
    players.set(p.playerId, {
      id: p.playerId,
      name: p.name,
      team: p.team,
      position: p.position,
      ovr: p.ovr,
      age: ageIn(p.birthYear, st.year),
      potential: p.potential,
      rarities: rar.get(p.playerId) ?? [],
      salary: c?.salary ?? eco.minSalary,
      yearsLeft: c ? yearsLeft(c, st.year) : 1,
    });
  }
  // Last season's record (this season's before any game is played in it).
  const shares = await winShares(db, turnPhase(st.turnCode) === 'REGULAR' || turnPhase(st.turnCode) === 'PLAYOFF' ? st.seasonId : st.seasonId - 1);
  const modes = await gmModes(db, st);
  const views = new Map<string, ClubView>();
  for (const [t, r] of rows) {
    const pos = r.map((p) => p.position);
    views.set(t, {
      // The club's cycle (T4-15); the record before its first O1.
      mode: modes.get(t) ?? teamMode(shares.get(t) ?? 0.5, eco),
      needs: rosterNeeds(pos, eco),
      surplus: rosterSurplus(pos, eco),
    });
  }
  const payroll = new Map<string, number>();
  for (const c of contracts.values())
    if (yearsLeft(c, st.year) > 0) payroll.set(c.team, (payroll.get(c.team) ?? 0) + c.salary);
  for (const [t, m] of await deadMoney(db, st.seasonId)) payroll.set(t, (payroll.get(t) ?? 0) + m);
  const [meta] = await db.query('SELECT difficulty FROM save_meta WHERE id = 1');
  const picks = new Map<number, PickAsset>();
  for (const r of await db.query(
    `SELECT d.pick_id, d.year, d.round, d.pick_no, c.abbr AS team, o.abbr AS original FROM draft_picks d
       JOIN teams c ON c.team_id = d.current_team_id JOIN teams o ON o.team_id = d.original_team_id
      WHERE d.player_id IS NULL ORDER BY d.year, d.round, d.pick_no, o.abbr`,
  ))
    picks.set(Number(r['pick_id']), {
      id: Number(r['pick_id']),
      team: String(r['team']),
      original: String(r['original']),
      year: Number(r['year']),
      round: Number(r['round']),
      ...(r['pick_no'] == null ? {} : { overall: Number(r['pick_no']) }),
    });
  return {
    picks,
    kept: await keptMains(db),
    st,
    user,
    ids,
    rows,
    players,
    views,
    payroll,
    cap: (await seasonCap(db, st.seasonId)).cap,
    difficulty: String(meta?.['difficulty'] ?? 'NORMAL'),
  };
}

/** The club's untouchables: its most valuable players. */
function untouchables(w: World, team: string): Set<number> {
  const view = w.views.get(team)!;
  const eco = economy();
  return new Set(
    (w.rows.get(team) ?? [])
      .map((p) => ({ id: p.playerId, v: tradeValue(w.players.get(p.playerId)!, view, eco) }))
      .sort((a, b) => b.v - a.v || a.id - b.id)
      .slice(0, eco.trade.untouchables)
      .map((x) => x.id)
      .concat([...w.kept]),
  );
}

async function tradesThisSeason(db: SqlExecutor, w: World, team: string): Promise<number> {
  const [r] = await db.query(
    `SELECT COUNT(*) AS n FROM trades WHERE season_id = ? AND status = 'ACCEPTED' AND (team_a_id = ? OR team_b_id = ?)`,
    [w.st.seasonId, w.ids.get(team)!, w.ids.get(team)!],
  );
  return Number(r!['n']);
}

async function refusedThisTurn(db: SqlExecutor, w: World, team: string): Promise<number> {
  const [r] = await db.query(
    `SELECT COUNT(*) AS n FROM trades WHERE turn_index = ? AND status = 'REJECTED' AND team_b_id = ? AND proposed_by = ?`,
    [w.st.turnIndex, w.ids.get(team)!, w.ids.get(w.user)!],
  );
  return Number(r!['n']);
}

/** A pick's value to a club. */
function pickWorth(w: World, team: string, id: number): number {
  const eco = economy();
  return pickValue(w.picks.get(id)!.round, w.views.get(team)!.mode, content().draft, { contend: eco.trade.contend.young, rebuild: eco.trade.rebuild.young });
}

function picksOf(w: World, ids: readonly number[], team: string): number[] {
  for (const id of ids) if (w.picks.get(id)?.team !== team) throw new Error(`pick ${id} is not with ${team}`);
  return [...ids];
}

/** The partner's verdict on: the user gives `give` (and picks), gets `get` (and picks). */
async function verdict(
  db: SqlExecutor,
  w: World,
  partner: string,
  give: readonly number[],
  get: readonly number[],
  givePicks: readonly number[] = [],
  getPicks: readonly number[] = [],
): Promise<TradeVerdict> {
  return verdictBetween(db, w, partner, w.user, give, get, givePicks, getPicks, await refusedThisTurn(db, w, partner));
}

/**
 * `partner`'s verdict on a deal with `other`: `other` gives `give` (and picks) and gets `get` (and
 * picks). The cap and the roster are checked for both clubs. @see docs/02 §7.5
 */
async function verdictBetween(
  db: SqlExecutor,
  w: World,
  partner: string,
  other: string,
  give: readonly number[],
  get: readonly number[],
  givePicks: readonly number[],
  getPicks: readonly number[],
  refused: number,
  difficulty = w.difficulty,
): Promise<TradeVerdict> {
  const eco = economy();
  const sum = (ids: readonly number[]) => ids.reduce((t, id) => t + pickWorth(w, partner, id), 0);
  const receivePicks = sum(picksOf(w, givePicks, other));
  const givePickValue = sum(picksOf(w, getPicks, partner));
  const of = (ids: readonly number[], team: string) =>
    ids.map((id) => {
      const p = w.players.get(id);
      if (!p || p.team !== team) throw new Error(`player ${id} is not with ${team}`);
      return p;
    });
  const receives = of(give, other);
  const gives = of(get, partner);
  const delta = (xs: readonly TradePlayer[]) => xs.reduce((t, p) => t + p.salary, 0);
  const max = (code: string) => (turnPhase(code) === 'OFFSEASON' && code !== 'O8' ? eco.roster.offseasonMax : eco.roster.max);
  const capOk =
    (w.payroll.get(partner) ?? 0) + delta(receives) - delta(gives) <= w.cap + 1e-9 &&
    (w.payroll.get(other) ?? 0) + delta(gives) - delta(receives) <= w.cap + 1e-9;
  const size = (t: string) => (w.rows.get(t) ?? []).length;
  // Over the limit only if the deal adds players to a club past it (after the draft rosters can
  // be over until the cutdown at O8, T4-09).
  const fits = (t: string, delta: number) => delta <= 0 || size(t) + delta <= max(w.st.turnCode);
  const rosterOk = fits(partner, receives.length - gives.length) && fits(other, gives.length - receives.length);
  return evaluateTrade(
    {
      receives,
      gives,
      club: w.views.get(partner)!,
      untouchable: untouchables(w, partner),
      tradesThisSeason: await tradesThisSeason(db, w, partner),
      refused,
      capOk,
      rosterOk,
      difficulty,
      receivePicks,
      givePicks: givePickValue,
    },
    eco,
  );
}

/** Moves the players and their contracts (docs/08 §6 trades). */
function moveStatements(w: World, from: string, to: string, ids: readonly number[]): SqlStatement[] {
  return ids.flatMap((id) => [
    { sql: 'UPDATE players SET team_id = ?, jersey_no = NULL WHERE player_id = ?', params: [w.ids.get(to)!, id] },
    { sql: "UPDATE contracts SET team_id = ? WHERE player_id = ? AND status = 'ACTIVE'", params: [w.ids.get(to)!, id] },
    { sql: 'DELETE FROM depth_charts WHERE player_id = ?', params: [id] },
    { sql: 'DELETE FROM player_training WHERE player_id = ?', params: [id] },
  ]);
}

/** A free jersey number for each arriving player (the lowest unused). */
async function jerseyStatements(db: SqlExecutor, w: World, team: string, ids: readonly number[]): Promise<SqlStatement[]> {
  const taken = new Set(
    (
      await db.query('SELECT jersey_no FROM players WHERE team_id = ? AND jersey_no IS NOT NULL', [w.ids.get(team)!])
    ).map((r) => Number(r['jersey_no'])),
  );
  return ids.map((id) => {
    let n = 1;
    while (taken.has(n) && n < 99) n++;
    taken.add(n);
    return { sql: 'UPDATE players SET jersey_no = ? WHERE player_id = ?', params: [n, id] };
  });
}

function movePickStatements(w: World, to: string, ids: readonly number[]): SqlStatement[] {
  return ids.map((id) => ({ sql: 'UPDATE draft_picks SET current_team_id = ? WHERE pick_id = ?', params: [w.ids.get(to)!, id] }));
}

function recordStatements(
  w: World,
  a: string,
  b: string,
  proposer: string,
  status: string,
  aGives: readonly number[],
  bGives: readonly number[],
  v: TradeVerdict,
  turnIndex = w.st.turnIndex,
  aPicks: readonly number[] = [],
  bPicks: readonly number[] = [],
): SqlStatement[] {
  return [
    {
      sql: `INSERT INTO trades (season_id, turn_index, team_a_id, team_b_id, proposed_by, status, ai_eval_json)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [w.st.seasonId, turnIndex, w.ids.get(a)!, w.ids.get(b)!, w.ids.get(proposer)!, status, JSON.stringify(v)],
    },
    ...aGives.map((id) => ({
      sql: "INSERT INTO trade_assets (trade_id, side, asset_type, player_id) VALUES ((SELECT MAX(trade_id) FROM trades), 'A', 'PLAYER', ?)",
      params: [id],
    })),
    ...bGives.map((id) => ({
      sql: "INSERT INTO trade_assets (trade_id, side, asset_type, player_id) VALUES ((SELECT MAX(trade_id) FROM trades), 'B', 'PLAYER', ?)",
      params: [id],
    })),
    ...[...aPicks.map((id) => ['A', id] as const), ...bPicks.map((id) => ['B', id] as const)].map(([sd, id]) => ({
      sql: "INSERT INTO trade_assets (trade_id, side, asset_type, pick_id) VALUES ((SELECT MAX(trade_id) FROM trades), ?, 'PICK', ?)",
      params: [sd, id],
    })),
    ...(status === 'ACCEPTED' ? [tradeNewsStatement(w, '(SELECT MAX(trade_id) FROM trades)', turnIndex)] : []),
  ];
}

/** The news of an accepted trade (T4-16): every trade, the user's or not. `tradeId` is SQL. */
function tradeNewsStatement(w: World, tradeId: string, turnIndex = w.st.turnIndex): SqlStatement {
  return {
    sql: `INSERT INTO news (season_id, turn_index, kind, importance, refs_json)
            VALUES (?, ?, 'TRADE', 2, '{"tradeId":' || ${tradeId} || ',"turnCode":"' || ? || '"}')`,
    params: [w.st.seasonId, turnIndex, w.st.turnCode],
  };
}

const side = (w: World, team: string): TradeSide => {
  const untouch = team === w.user ? new Set<number>() : untouchables(w, team);
  const view = w.views.get(team)!;
  const eco = economy();
  return {
    team,
    mode: view.mode,
    needs: view.needs,
    players: (w.rows.get(team) ?? [])
      .map((p) => w.players.get(p.playerId)!)
      .sort((a, b) => b.ovr - a.ovr || a.id - b.id)
      .map((p) => ({
        id: p.id,
        name: p.name,
        position: p.position,
        age: p.age,
        ovr: p.ovr,
        salary: p.salary,
        yearsLeft: p.yearsLeft,
        value: tradeValue(p, view, eco),
        untouchable: untouch.has(p.id),
      })),
    picks: [...w.picks.values()]
      .filter((k) => k.team === team)
      .map((k) => ({
        id: k.id,
        year: k.year,
        round: k.round,
        ...(k.overall ? { overall: k.overall } : {}),
        original: k.original,
        value: Math.round(pickWorth(w, team, k.id) * 10) / 10,
      })),
  };
};

/** The trade screen: the user's side, a partner's side, the proposals waiting. @see docs/06 §4.12 */
export async function tradeData(db: SqlExecutor, partner?: string): Promise<TradeData> {
  const w = await world(db);
  const clubs = [...w.ids.keys()].filter((t) => t !== w.user).sort();
  const other = partner && clubs.includes(partner) ? partner : clubs[0]!;
  const proposals = await db.query(
    `SELECT tr.trade_id, ta.abbr AS a, tr.ai_eval_json FROM trades tr JOIN teams ta ON ta.team_id = tr.team_a_id
      WHERE tr.status = 'PROPOSED' AND tr.team_b_id = ? AND tr.turn_index = ? ORDER BY tr.trade_id`,
    [w.ids.get(w.user)!, w.st.turnIndex],
  );
  const out: TradeProposal[] = [];
  for (const r of proposals) {
    const assets = await db.query("SELECT side, player_id FROM trade_assets WHERE trade_id = ? AND asset_type = 'PLAYER' ORDER BY asset_id", [Number(r['trade_id'])]);
    const label = (s: string) =>
      assets
        .filter((x) => x['side'] === s)
        .map((x) => w.players.get(Number(x['player_id'])))
        .filter((p) => p !== undefined)
        .map((p) => ({ id: p.id, name: p.name, position: p.position, ovr: p.ovr }));
    out.push({ id: Number(r['trade_id']), from: String(r['a']), give: label('A'), get: label('B') });
  }
  return {
    turnCode: w.st.turnCode,
    open: tradeWindowOpen(w.st.turnCode),
    clubs,
    user: side(w, w.user),
    partner: side(w, other),
    proposals: out,
  };
}

/** The AI's meter for a deal being built (no record). */
export async function tradeEvaluate(
  db: SqlExecutor,
  partner: string,
  give: readonly number[],
  get: readonly number[],
  givePicks: readonly number[] = [],
  getPicks: readonly number[] = [],
): Promise<TradeVerdict> {
  return verdict(db, await world(db), partner, give, get, givePicks, getPicks);
}

/** The user's offer: carried out on a yes, recorded either way (refusals worsen the next offer this turn). */
export async function tradePropose(
  db: SqlExecutor,
  partner: string,
  give: readonly number[],
  get: readonly number[],
  givePicks: readonly number[] = [],
  getPicks: readonly number[] = [],
): Promise<{ readonly verdict: TradeVerdict; readonly data: TradeData }> {
  const w = await world(db);
  if (!tradeWindowOpen(w.st.turnCode)) throw new Error('the trade deadline has passed');
  const v = await verdict(db, w, partner, give, get, givePicks, getPicks);
  const statements = recordStatements(w, w.user, partner, w.user, v.accept ? 'ACCEPTED' : 'REJECTED', give, get, v, w.st.turnIndex, givePicks, getPicks);
  if (v.accept)
    statements.push(
      ...movePickStatements(w, partner, givePicks),
      ...movePickStatements(w, w.user, getPicks),
      ...moveStatements(w, w.user, partner, give),
      ...moveStatements(w, partner, w.user, get),
      ...(await jerseyStatements(db, w, partner, give)),
      ...(await jerseyStatements(db, w, w.user, get)),
    );
  await db.execBatch(statements);
  return { verdict: v, data: await tradeData(db, partner) };
}

/** Answers an AI proposal waiting this turn. */
export async function tradeRespond(db: SqlExecutor, tradeId: number, accept: boolean): Promise<TradeData> {
  const w = await world(db);
  const [t] = await db.query(
    `SELECT ta.abbr AS a FROM trades tr JOIN teams ta ON ta.team_id = tr.team_a_id
      WHERE tr.trade_id = ? AND tr.status = 'PROPOSED' AND tr.team_b_id = ? AND tr.turn_index = ?`,
    [tradeId, w.ids.get(w.user)!, w.st.turnIndex],
  );
  if (!t) throw new Error('no such proposal');
  const from = String(t['a']);
  const assets = await db.query("SELECT side, player_id FROM trade_assets WHERE trade_id = ? AND asset_type = 'PLAYER' ORDER BY asset_id", [tradeId]);
  const aGives = assets.filter((x) => x['side'] === 'A').map((x) => Number(x['player_id']));
  const bGives = assets.filter((x) => x['side'] === 'B').map((x) => Number(x['player_id']));
  const statements: SqlStatement[] = [];
  if (accept) {
    // Still possible? (players still there, cap and roster)
    const v = await verdict(db, w, from, bGives, aGives).catch(() => undefined);
    if (!v || v.reasons.some((r) => r === 'CAP' || r === 'ROSTER')) throw new Error('the deal is no longer possible');
    statements.push(
      ...moveStatements(w, from, w.user, aGives),
      ...moveStatements(w, w.user, from, bGives),
      ...(await jerseyStatements(db, w, w.user, aGives)),
      ...(await jerseyStatements(db, w, from, bGives)),
    );
  }
  statements.push({ sql: 'UPDATE trades SET status = ? WHERE trade_id = ?', params: [accept ? 'ACCEPTED' : 'REJECTED', tradeId] });
  if (accept) statements.push(tradeNewsStatement(w, String(tradeId)));
  await db.execBatch(statements);
  return tradeData(db, from);
}

/**
 * At the end of a turn while trades are open: proposals not answered expire, and each AI club may
 * (by chance) propose a deal for the next turn: one of the user's players in a group it needs, for
 * its own players from groups it has to spare, worth to it at most what it gets ÷ threshold.
 */
export async function aiProposals(
  db: SqlExecutor,
  st: TurnState,
  next: string,
  skip: ReadonlySet<string> = new Set(),
): Promise<{ readonly statements: SqlStatement[]; readonly toUser: number }> {
  let toUser = 0;
  const out: SqlStatement[] = [
    { sql: "UPDATE trades SET status = 'EXPIRED' WHERE status = 'PROPOSED' AND turn_index <= ?", params: [st.turnIndex] },
  ];
  if (!tradeWindowOpen(next)) return { statements: out, toUser };
  const eco = economy();
  const w = await world(db);
  // Autopilot (league-sim): no user club to propose to.
  if (!w.ids.has(w.user)) return { statements: out, toUser };
  const rng = createRng(BigInt(st.masterSeed), `trade-ai-${st.turnIndex}`);
  const threshold = (eco.trade.threshold as Record<string, number>)[w.difficulty] ?? eco.trade.threshold.NORMAL;
  for (const team of [...w.ids.keys()].sort()) {
    if (team === w.user || !rng.chance(eco.trade.proposalChance) || skip.has(team)) continue;
    const view = w.views.get(team)!;
    if ((await tradesThisSeason(db, w, team)) >= eco.trade.maxPerSeason) continue;
    const mine = (w.rows.get(team) ?? []).map((p) => w.players.get(p.playerId)!);
    const starter = (pos: string) => Math.max(0, ...mine.filter((m) => m.position === pos).map((m) => m.ovr));
    // The user's player who would most improve one of its starters.
    const want = (w.rows.get(w.user) ?? [])
      .map((p) => w.players.get(p.playerId)!)
      .map((p) => ({ p, gain: p.ovr - starter(p.position) }))
      .filter((x) => x.gain >= eco.trade.proposalUpgrade)
      .sort((a, b) => b.gain - a.gain || a.p.id - b.p.id)[0]?.p;
    if (!want) continue;
    const target = tradeValue(want, view, eco) / threshold;
    // It offers depth: players behind the group's minimum count, never its untouchables.
    const untouch = untouchables(w, team);
    const depth = new Set<number>();
    for (const [g, n] of Object.entries(eco.roster.minimum))
      mine
        .filter((m) => rosterGroup(m.position) === g)
        .sort((a, b) => b.ovr - a.ovr || a.id - b.id)
        .slice(rosterGroup(want.position) === g ? n - 1 : n)
        .forEach((m) => depth.add(m.id));
    const spare = mine
      .filter((p) => !untouch.has(p.id) && depth.has(p.id))
      .map((p) => ({ p, v: tradeValue(p, view, eco) }))
      .sort((a, b) => b.v - a.v || a.p.id - b.p.id);
    const give: number[] = [];
    let sum = 0;
    for (const x of spare) {
      if (give.length >= 2) break;
      if (sum + x.v <= target) {
        give.push(x.p.id);
        sum += x.v;
      }
    }
    if (give.length === 0 || sum < target * eco.trade.proposalMin) continue;
    const v = await verdict(db, w, team, [want.id], give);
    if (v.reasons.includes('CAP') || v.reasons.includes('ROSTER')) continue;
    out.push(...recordStatements(w, team, w.user, team, 'PROPOSED', give, [want.id], v, st.turnIndex + 1));
    toUser++;
  }
  return { statements: out, toUser };
}

/**
 * What a buying club offers for `target` (T4-16): its young depth (age ≤ youngAge, behind each
 * group's minimum, no untouchables) and its picks, the seller's most wanted first, until the
 * seller's value of the target × the threshold is met; at most `maxAssets`, two players.
 */
function packageFor(
  w: World,
  buyer: string,
  seller: string,
  target: TradePlayer,
): { readonly players: number[]; readonly picks: number[] } | undefined {
  const eco = economy();
  const A = eco.trade.ai;
  const sellerView = w.views.get(seller)!;
  const want = tradeValue(target, sellerView, eco) * eco.trade.threshold.ROOKIE;
  const mine = (w.rows.get(buyer) ?? []).map((p) => w.players.get(p.playerId)!);
  const untouch = untouchables(w, buyer);
  const depth = new Set<number>();
  for (const [g, n] of Object.entries(eco.roster.minimum))
    mine
      .filter((m) => rosterGroup(m.position) === g)
      .sort((a, b) => b.ovr - a.ovr || a.id - b.id)
      .slice(n)
      .forEach((m) => depth.add(m.id));
  const assets = [
    ...mine
      .filter((p) => p.age <= A.youngAge && depth.has(p.id) && !untouch.has(p.id))
      .map((p) => ({ kind: 'PLAYER' as const, id: p.id, v: tradeValue(p, sellerView, eco) })),
    ...[...w.picks.values()]
      .filter((k) => k.team === buyer)
      .map((k) => ({ kind: 'PICK' as const, id: k.id, v: pickWorth(w, seller, k.id) })),
  ].sort((a, b) => b.v - a.v || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id - b.id));
  const players: number[] = [];
  const picks: number[] = [];
  let sum = 0;
  for (const x of assets) {
    if (sum >= want || players.length + picks.length >= A.maxAssets) break;
    if (x.kind === 'PLAYER' && players.length >= 1 + eco.trade.maxExtraPlayers) continue;
    // No overpaying: an asset that alone overshoots by half is skipped unless nothing else fits.
    if (sum + x.v > want * 1.5 && assets.some((y) => y !== x && y.v < x.v && sum + y.v >= want)) continue;
    (x.kind === 'PLAYER' ? players : picks).push(x.id);
    sum += x.v;
  }
  return sum >= want ? { players, picks } : undefined;
}

/**
 * AI–AI trades (T4-16, ADR-007): on the turns before the deadline and around the draft, each AI
 * club may (by its mode's chance) try one deal: a seller's player who clearly upgrades its
 * starter, paid with young depth and picks. Both clubs judge it as they judge the user's offers
 * (with the threshold 1.0: each side gets at least what it gives); a club makes one deal a turn. The trades go to the news. @see docs/02 §7.5
 */
export async function aiTrades(
  db: SqlExecutor,
  st: TurnState,
): Promise<{ readonly statements: SqlStatement[]; readonly teams: ReadonlySet<string> }> {
  const eco = economy();
  const A = eco.trade.ai;
  const busy = new Set<string>();
  if (!A.turns.includes(st.turnCode) || !tradeWindowOpen(st.turnCode)) return { statements: [], teams: busy };
  const w = await world(db);
  const rng = createRng(BigInt(st.masterSeed), `trade-ai-ai-${st.turnIndex}`);
  const out: SqlStatement[] = [];
  const clubs = [...w.ids.keys()].filter((t) => t !== w.user).sort();
  for (const buyer of clubs) {
    const roll = rng.uniform(0, 1);
    const view = w.views.get(buyer);
    if (!view || busy.has(buyer) || roll >= (A.buy[view.mode] ?? 0)) continue;
    if ((await tradesThisSeason(db, w, buyer)) >= eco.trade.maxPerSeason) continue;
    const mine = (w.rows.get(buyer) ?? []).map((p) => w.players.get(p.playerId)!);
    const starter = (pos: string) => Math.max(0, ...mine.filter((m) => m.position === pos).map((m) => m.ovr));
    const targets = clubs
      .filter((s) => s !== buyer && !busy.has(s) && A.sellers.includes(w.views.get(s)?.mode ?? ''))
      .flatMap((s) => {
        const untouch = untouchables(w, s);
        return (w.rows.get(s) ?? [])
          .map((r) => w.players.get(r.playerId)!)
          .filter((p) => !untouch.has(p.id) && p.yearsLeft >= 1)
          .map((p) => ({ p, s, gain: p.ovr - starter(p.position) }));
      })
      .filter((x) => x.gain >= A.upgrade)
      .sort((a, b) => b.gain - a.gain || a.p.id - b.p.id)
      .slice(0, A.candidates);
    for (const { p, s } of targets) {
      const deal = packageFor(w, buyer, s, p);
      if (!deal) continue;
      const sv = await verdictBetween(db, w, s, buyer, deal.players, [p.id], deal.picks, [], 0, 'ROOKIE');
      if (!sv.accept) continue;
      const bv = await verdictBetween(db, w, buyer, s, [p.id], deal.players, [], deal.picks, 0, 'ROOKIE');
      if (!bv.accept) continue;
      out.push(
        ...recordStatements(w, buyer, s, buyer, 'ACCEPTED', deal.players, [p.id], bv, st.turnIndex, deal.picks, []),
        ...movePickStatements(w, s, deal.picks),
        ...moveStatements(w, buyer, s, deal.players),
        ...moveStatements(w, s, buyer, [p.id]),
        ...(await jerseyStatements(db, w, s, deal.players)),
        ...(await jerseyStatements(db, w, buyer, [p.id])),
      );
      busy.add(buyer);
      busy.add(s);
      break;
    }
  }
  return { statements: out, teams: busy };
}
