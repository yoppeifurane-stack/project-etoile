/**
 * The AI GM in the worker (T4-09, docs/02 §7.6): the clubs' modes, the AI's signing of undrafted
 * rookies at O7, filling a group below its minimum during the year, the O8 cutdown to 46 plus the
 * practice squad (D-17; the user's club too when it is over), the user's practice squad moves, and
 * keeping the AI clubs' depth charts in step with their rosters.
 * @see docs/02_gdd.md §7.6, §9.1
 */
import { rosterGroup, type Economy } from '@etoile/content';
import { createRng, type Position } from '@etoile/engine';
import {
  ageIn,
  autoDepth,
  gmCutdown,
  gmFaScore,
  gmMode,
  generatePlayer,
  gmProfile,
  nextGmCycle,
  turnPhase,
  type GmCycle,
  type GmProfile,
  wantedYears,
  type GmPlayer,
  type TeamMode,
} from '@etoile/core';
import {
  activeContracts,
  deadMoney,
  loadDevRows,
  loadLeagueRows,
  loadTeam,
  newPlayerStatements,
  saveDepth,
  seasonCap,
  signStatement,
  turnState,
  yearsLeft,
  type DevRow,
  type SqlExecutor,
  type SqlStatement,
  type TurnState,
} from '@etoile/persistence';
import { content, economy } from './content.ts';
import { delegated, delegateNews } from './delegate.ts';
import { askOf, rarities, releaseStatements, teamIds, userAbbr } from './contracts.ts';
import { winShares } from './trade.ts';
import { crisisClubs } from './finance.ts';

/** The starters' (depth chart 1st) mean age by club in `year`. */
async function startersAge(db: SqlExecutor, year: number): Promise<Map<string, number>> {
  const ages = new Map<string, number>();
  for (const r of await db.query(
    `SELECT t.abbr, AVG(? - p.birth_year) AS age FROM (SELECT DISTINCT team_id, player_id FROM depth_charts WHERE depth = 1) d
       JOIN players p USING (player_id) JOIN teams t ON t.team_id = d.team_id GROUP BY t.abbr ORDER BY t.abbr`,
    [year],
  ))
    ages.set(String(r['abbr']), Number(r['age']));
  return ages;
}

/** The stored cycles (T4-15); none before a club's first O1. */
async function storedCycles(db: SqlExecutor): Promise<Map<string, GmCycle>> {
  const out = new Map<string, GmCycle>();
  for (const r of await db.query('SELECT abbr, ai_mode, ai_mode_since FROM teams WHERE ai_mode_since IS NOT NULL ORDER BY abbr'))
    out.set(String(r['abbr']), { mode: String(r['ai_mode']) as TeamMode, since: Number(r['ai_mode_since']) });
  return out;
}

/**
 * Each club's mode this turn: its cycle (T4-15, set at O1); before the first O1, last season's
 * record (this season's once games are played) and the starters' age.
 */
export async function gmModes(db: SqlExecutor, st: TurnState): Promise<Map<string, TeamMode>> {
  const cycles = await storedCycles(db);
  const phase = turnPhase(st.turnCode);
  const shares = await winShares(db, phase === 'REGULAR' || phase === 'PLAYOFF' ? st.seasonId : st.seasonId - 1);
  const ages = await startersAge(db, st.year);
  const eco = economy();
  return new Map(
    [...(await teamIds(db)).keys()].map((t) => [t, cycles.get(t)?.mode ?? gmMode(shares.get(t) ?? 0.5, ages.get(t) ?? 27, eco)]),
  );
}

/**
 * The clubs' colours (T4-15): the style from the personality (else by lot) and the GM's eye, from
 * the save's seed, so they last the save. @see docs/02 §7.6
 */
export async function gmProfiles(db: SqlExecutor, st: TurnState): Promise<Map<string, GmProfile>> {
  const eco = economy();
  const personality = new Map(content().league.teams.map((t) => [t.id, t.personality]));
  return new Map(
    [...(await teamIds(db)).keys()].map((t) => [t, gmProfile(personality.get(t) ?? '', createRng(BigInt(st.masterSeed), `gm-profile-${t}`), eco)]),
  );
}

/** O1: every club's cycle from last season's record and its starters' age (T4-15). @see docs/02 §7.6 */
export async function gmCycleStatements(db: SqlExecutor, st: TurnState): Promise<SqlStatement[]> {
  if (st.turnCode !== 'O1') return [];
  const eco = economy();
  const cycles = await storedCycles(db);
  const shares = await winShares(db, st.seasonId - 1);
  const ages = await startersAge(db, st.year);
  return [...(await teamIds(db)).keys()].sort().map((t) => {
    const c = nextGmCycle(cycles.get(t), { winShare: shares.get(t) ?? 0.5, startersAge: ages.get(t) ?? 27, year: st.year }, eco);
    return { sql: 'UPDATE teams SET ai_mode = ?, ai_mode_since = ? WHERE abbr = ?', params: [c.mode, c.since, t] };
  });
}

const gp = (p: DevRow, year: number): GmPlayer => ({ id: p.playerId, position: p.position, ovr: p.ovr, age: ageIn(p.birthYear, year) });

async function freeJerseys(db: SqlExecutor): Promise<Map<number, Set<number>>> {
  const out = new Map<number, Set<number>>();
  for (const r of await db.query("SELECT team_id, jersey_no FROM players WHERE jersey_no IS NOT NULL AND status IN ('ACTIVE', 'PRACTICE')")) {
    const t = Number(r['team_id']);
    if (!out.has(t)) out.set(t, new Set());
    out.get(t)!.add(Number(r['jersey_no']));
  }
  return out;
}

function nextJersey(taken: Map<number, Set<number>>, teamId: number): number {
  if (!taken.has(teamId)) taken.set(teamId, new Set());
  const s = taken.get(teamId)!;
  let n = 1;
  while (s.has(n) && n < 99) n++;
  s.add(n);
  return n;
}

/**
 * AI clubs sign free agents: at O7 the undrafted rookies for groups below the ideal (up to the
 * off-season limit); every other turn but O3/O4 (FA bidding) the best free agent of a group below
 * its minimum, if the cap has room (a practice squad player of the group is promoted first).
 * @see docs/02 §7.6 「FA：キャップ内で需要を埋める」
 */
export async function gmSigningStatements(
  db: SqlExecutor,
  st: TurnState,
): Promise<{ statements: SqlStatement[]; signed: number; userSigned: string[] }> {
  if (st.turnCode === 'O3' || st.turnCode === 'O4' || st.turnCode === 'O6') return { statements: [], signed: 0, userSigned: [] };
  const eco = economy();
  const user = await userAbbr(db);
  const ids = await teamIds(db);
  const modes = await gmModes(db, st);
  const rar = await rarities(db);
  const active = await loadDevRows(db);
  const practice = await loadDevRows(db, 'PRACTICE');
  let fas = (await loadDevRows(db, 'FA')).sort((a, b) => b.ovr - a.ovr || a.playerId - b.playerId);
  const udfa = new Set(
    st.turnCode === 'O7'
      ? (await db.query('SELECT player_id FROM prospects WHERE draft_year = ?', [st.year])).map((r) => Number(r['player_id']))
      : [],
  );
  const { cap } = await seasonCap(db, st.seasonId);
  const payroll = new Map<string, number>();
  for (const c of await activeContracts(db)) if (yearsLeft(c, st.year) > 0) payroll.set(c.team, (payroll.get(c.team) ?? 0) + c.salary);
  for (const [t, m] of await deadMoney(db, st.seasonId)) payroll.set(t, (payroll.get(t) ?? 0) + m);
  const jerseys = await freeJerseys(db);
  const crisis = await crisisClubs(db);
  const max = turnPhase(st.turnCode) === 'OFFSEASON' && st.turnCode !== 'O8' ? eco.roster.offseasonMax : eco.roster.max;
  const statements: SqlStatement[] = [];
  let signed = 0;
  let lastId: number | undefined;
  const userSigned: string[] = [];
  // The user's club is filled only from P1 on, and only up to the minimum (docs/02 §9.1): the
  // off-season is the user's to manage, but a game needs every position.
  // Free agency left to Hélène (T21-05): the user's club is filled as an AI club is, all year.
  const herFa = (await delegated(db)).has('FA');
  const userFill = turnPhase(st.turnCode) !== 'OFFSEASON' || herFa;
  for (const team of [...ids.keys()].sort()) {
    if (team === user && !userFill) continue;
    const tid = ids.get(team)!;
    const roster = active.filter((p) => p.team === team);
    const count = (g: string) => roster.filter((p) => rosterGroup(p.position) === g).length;
    const target = st.turnCode === 'O7' && (team !== user || herFa) ? eco.roster.ideal : eco.roster.minimum;
    for (const [g, n] of Object.entries(target).sort(([a], [b]) => (a < b ? -1 : 1))) {
      let short = n - count(g);
      while (short > 0 && roster.length < max) {
        const ps = practice.find((p) => p.team === team && rosterGroup(p.position) === g);
        if (ps && st.turnCode !== 'O7') {
          statements.push({ sql: "UPDATE players SET status = 'ACTIVE' WHERE player_id = ?", params: [ps.playerId] });
          practice.splice(practice.indexOf(ps), 1);
          roster.push(ps);
          short--;
          if (team === user) userSigned.push(ps.name);
          continue;
        }
        const room = cap - (payroll.get(team) ?? 0);
        const broke = crisis.has(team);
        const pool = fas
          .filter((p) => rosterGroup(p.position) === g && (st.turnCode !== 'O7' || udfa.has(p.playerId)))
          .map((p) => ({ p, ask: askOf(p, st.year, rar) }))
          // Below the minimum a club may always sign at the minimum salary, over the cap if need be.
          .filter((x) => x.ask <= Math.max(room, eco.minSalary))
          .sort((a, b) => gmFaScore(gp(b.p, st.year), modes.get(team)!, eco) - gmFaScore(gp(a.p, st.year), modes.get(team)!, eco) || a.p.playerId - b.p.playerId);
        // In the crisis only minimum contracts (docs/02 §8.3, T4-14): the cheapest free agent of
        // the group, who takes the minimum to have a job.
        const pick = broke
          ? fas
              .filter((p) => rosterGroup(p.position) === g && (st.turnCode !== 'O7' || udfa.has(p.playerId)))
              .map((p) => ({ p, ask: eco.minSalary, real: askOf(p, st.year, rar) }))
              .sort((a, b) => a.real - b.real || b.p.ovr - a.p.ovr || a.p.playerId - b.p.playerId)[0]
          : pool[0];
        if (!pick) {
          // No free agent of the group anywhere: a street free agent at the minimum (T4-16).
          if (st.turnCode === 'O7' || fas.some((p) => rosterGroup(p.position) === g)) break;
          const street = streetFreeAgent(st, eco, g, tid, nextJersey(jerseys, tid), (lastId = (lastId ?? (await maxPlayerId(db))) + 1));
          statements.push(...street.statements);
          roster.push(street.row);
          short--;
          signed++;
          if (team === user) userSigned.push(street.row.name);
          continue;
        }
        statements.push(
          { sql: "UPDATE players SET status = 'ACTIVE', team_id = ?, jersey_no = ? WHERE player_id = ?", params: [tid, nextJersey(jerseys, tid), pick.p.playerId] },
          signStatement({
            playerId: pick.p.playerId,
            teamId: tid,
            type: pick.ask <= eco.minSalary ? 'MINIMUM' : 'STANDARD',
            seasonId: st.seasonId,
            years: udfa.has(pick.p.playerId) ? eco.gm.udfa.years : Math.min(2, wantedYears(ageIn(pick.p.birthYear, st.year), eco)),
            salary: pick.ask,
            guarantee: eco.negotiation.guaranteeBase,
            turnIndex: st.turnIndex,
          }),
        );
        payroll.set(team, (payroll.get(team) ?? 0) + pick.ask);
        fas = fas.filter((p) => p.playerId !== pick.p.playerId);
        roster.push(pick.p);
        short--;
        signed++;
        if (team === user) userSigned.push(pick.p.name);
      }
    }
  }
  // Hers, not an emergency: told as her news.
  if (herFa) return { statements: [...statements, ...delegateNews(st, 'FA', userSigned)], signed, userSigned: [] };
  return { statements, signed, userSigned };
}

async function maxPlayerId(db: SqlExecutor): Promise<number> {
  const [m] = await db.query('SELECT COALESCE(MAX(player_id), 0) AS m FROM players');
  return Number(m!['m']);
}

/**
 * A street free agent (T4-16): a veteran of the group's position made at `gm.street`'s OVR and age,
 * signed at once at the minimum for one year. @see docs/02 §9.1
 */
function streetFreeAgent(
  st: TurnState,
  eco: Economy,
  group: string,
  teamId: number,
  jersey: number,
  playerId: number,
): { readonly statements: SqlStatement[]; readonly row: DevRow } {
  const c = content();
  const S = eco.gm.street;
  const position = (S.position[group] ?? group) as Position;
  const rng = createRng(BigInt(st.masterSeed), `street-${st.turnIndex}-${playerId}`);
  const g = generatePlayer(
    { id: `S${playerId}`, position, ovr: S.ovr, age: S.age, abilities: false },
    { ratings: c.ratings, archetypes: c.archetypes, abilities: c.abilities, generation: c.generation },
    rng,
  );
  const player = { ...g.player, fit: { [position]: 100 } };
  const statements = [
    ...newPlayerStatements(
      { playerId, player, profile: g.profile, year: st.year, status: 'ACTIVE', teamId, jersey, seasonId: st.seasonId, turnIndex: st.turnIndex },
      c,
    ),
    signStatement({ playerId, teamId, type: 'MINIMUM', seasonId: st.seasonId, years: 1, salary: eco.minSalary, guarantee: eco.negotiation.guaranteeBase, turnIndex: st.turnIndex }),
  ];
  // Only the position and the name are read of the row the fill loop keeps.
  const row = { playerId, position, name: g.player.name, team: '', ovr: S.ovr, birthYear: st.year - S.age } as unknown as DevRow;
  return { statements, row };
}

let keepMains = false;
/**
 * The event-sim's GM (T7-16): under the league-sim's autopilot, the user's club still keeps its
 * main characters at the cutdown, as a player would.
 */
export function setKeepMains(on: boolean): void {
  keepMains = on;
}
/** The user's club's main characters while the event-sim's GM keeps them (else none; T7-16). */
export async function keptMains(db: SqlExecutor): Promise<Set<number>> {
  if (!keepMains) return new Set();
  const rows = await db.query(
    "SELECT c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id WHERE c.role = 'MAIN' AND t.is_user = 1",
  );
  return new Set(rows.map((r) => Number(r['player_id'])));
}

/**
 * The end of O8: every AI club down to 46 with up to 6 on the practice squad; the user's club the
 * same way only when it is still over (the names are reported). @see docs/02 §5.1 O8, §9.1
 */
export async function cutdownStatements(
  db: SqlExecutor,
  st: TurnState,
): Promise<{ statements: SqlStatement[]; released: string[]; practice: string[] }> {
  const none = { statements: [], released: [], practice: [] };
  if (st.turnCode !== 'O8') return none;
  const eco = economy();
  const user = await userAbbr(db);
  const modes = await gmModes(db, st);
  const profiles = await gmProfiles(db, st);
  const rows = [...(await loadDevRows(db)), ...(await loadDevRows(db, 'PRACTICE'))];
  const status = new Map((await db.query("SELECT player_id, status FROM players WHERE status IN ('ACTIVE', 'PRACTICE')")).map((r) => [Number(r['player_id']), String(r['status'])]));
  const contracts = new Map((await activeContracts(db)).map((c) => [c.playerId, c]));
  const mains = new Set((await db.query("SELECT player_id FROM characters WHERE role = 'MAIN'")).map((r) => Number(r['player_id'])));
  const [home] = keepMains && !user ? await db.query('SELECT abbr FROM teams WHERE is_user = 1') : [];
  const mainsClub = user || String(home?.['abbr'] ?? '');
  const statements: SqlStatement[] = [];
  const released: string[] = [];
  const practice: string[] = [];
  for (const team of [...new Set(rows.map((p) => p.team))].filter((t) => t !== '').sort()) {
    const mine = rows.filter((p) => p.team === team);
    const onRoster = mine.filter((p) => status.get(p.playerId) === 'ACTIVE').length;
    const onSquad = mine.length - onRoster;
    if (team === user && onRoster <= eco.roster.max && onSquad <= eco.roster.practiceSquad) continue;
    const style = team === user ? 'BALANCED' : (profiles.get(team)?.style ?? 'BALANCED');
    // The user's main characters stay as they are (T7-16, ADR-011): the automatic cutdown never
    // releases one or sends her to the practice squad (one the user put there stays); the user
    // still can, by hand.
    const main = (p: DevRow) => mainsClub !== '' && team === mainsClub && mains.has(p.playerId);
    const pool = mine.filter((p) => !main(p) || status.get(p.playerId) === 'ACTIVE');
    const always = new Set(pool.filter(main).map((p) => p.playerId));
    const cut = gmCutdown(pool.map((p) => gp(p, st.year)), modes.get(team) ?? 'MIDDLE', eco, eco.roster.max, eco.gm.profile.youthStyle[style] ?? 0, always);
    const name = new Map(mine.map((p) => [p.playerId, p.name]));
    for (const id of cut.keep)
      if (status.get(id) !== 'ACTIVE') statements.push({ sql: "UPDATE players SET status = 'ACTIVE' WHERE player_id = ?", params: [id] });
    for (const id of cut.practice) {
      if (status.get(id) !== 'PRACTICE')
        statements.push(
          { sql: "UPDATE players SET status = 'PRACTICE' WHERE player_id = ?", params: [id] },
          { sql: 'DELETE FROM depth_charts WHERE player_id = ?', params: [id] },
        );
      if (team === user && status.get(id) !== 'PRACTICE') practice.push(name.get(id)!);
    }
    for (const id of cut.release) {
      const c = contracts.get(id);
      if (c) statements.push(...releaseStatements(c, st));
      else statements.push({ sql: "UPDATE players SET status = 'FA', team_id = NULL, jersey_no = NULL WHERE player_id = ?", params: [id] }, { sql: 'DELETE FROM depth_charts WHERE player_id = ?', params: [id] });
      if (team === user) released.push(name.get(id)!);
    }
  }
  return { statements, released, practice };
}

/** The user moves a player to or from the practice squad (D-17). @see docs/02 §9.1 */
export async function setPracticeSquad(db: SqlExecutor, playerId: number, on: boolean): Promise<void> {
  const eco = economy();
  const st = await turnState(db);
  const user = await userAbbr(db);
  const uid = (await teamIds(db)).get(user)!;
  const [p] = await db.query('SELECT status, birth_year FROM players WHERE player_id = ? AND team_id = ?', [playerId, uid]);
  if (!p) throw new Error('not a player of the club');
  const [counts] = await db.query(
    `SELECT SUM(status = 'ACTIVE') AS active, SUM(status = 'PRACTICE') AS practice FROM players WHERE team_id = ?`,
    [uid],
  );
  if (on) {
    if (p['status'] !== 'ACTIVE') throw new Error('not on the roster');
    if (st.year - Number(p['birth_year']) > eco.gm.practiceSquad.maxAge) throw new Error('too old for the practice squad');
    if (Number(counts!['practice']) >= eco.roster.practiceSquad) throw new Error('the practice squad is full');
    await db.execBatch([
      { sql: "UPDATE players SET status = 'PRACTICE' WHERE player_id = ?", params: [playerId] },
      { sql: 'DELETE FROM depth_charts WHERE player_id = ?', params: [playerId] },
    ]);
  } else {
    if (p['status'] !== 'PRACTICE') throw new Error('not on the practice squad');
    const max = turnPhase(st.turnCode) === 'OFFSEASON' && st.turnCode !== 'O8' ? eco.roster.offseasonMax : eco.roster.max;
    if (Number(counts!['active']) >= max) throw new Error('the roster is full');
    await db.execBatch([{ sql: "UPDATE players SET status = 'ACTIVE' WHERE player_id = ?", params: [playerId] }]);
  }
}

/**
 * The AI clubs' depth charts after the turn's moves: a club gets the automatic chart again when a
 * player on it left, when it signed or traded for someone this turn, and every club at O7, O8 and
 * P1 (the draft, the cutdown, the camp). @see docs/02 §7.6, §9.2
 */
export async function refreshAiDepth(db: SqlExecutor, st: TurnState): Promise<number> {
  // The depth chart left to Hélène (T21-05): the user's club is refreshed as an AI club is.
  const herDepth = (await delegated(db)).has('DEPTH');
  const user = herDepth ? '' : await userAbbr(db);
  const all = st.turnCode === 'O7' || st.turnCode === 'O8' || st.turnCode === 'P1';
  const stale = (
    await db.query(
      `SELECT t.abbr FROM teams t WHERE t.abbr <> ? AND (? OR
         EXISTS (SELECT 1 FROM depth_charts d LEFT JOIN players p ON p.player_id = d.player_id
                   WHERE d.team_id = t.team_id AND (p.status IS NOT 'ACTIVE' OR p.team_id IS NOT t.team_id))
         OR EXISTS (SELECT 1 FROM contracts c WHERE c.team_id = t.team_id AND c.signed_turn_index = ?)
         OR EXISTS (SELECT 1 FROM trades r WHERE r.status = 'ACCEPTED' AND r.turn_index = ? AND (r.team_a_id = t.team_id OR r.team_b_id = t.team_id)))
       ORDER BY t.abbr`,
      [user, all ? 1 : 0, st.turnIndex, st.turnIndex],
    )
  ).map((r) => String(r['abbr']));
  const c = content();
  // One read of every club (T7-02); a club's write below touches only its own depth chart.
  const league = stale.length > 1 ? await loadLeagueRows(db) : undefined;
  for (const abbr of stale) {
    const team = await loadTeam(db, abbr, c, league ? { league } : {});
    await saveDepth(db, abbr, autoDepth(team, c));
  }
  // Hers: told as news (the turn already moved on, so the news is the new turn's).
  if (herDepth) {
    const [u] = await db.query('SELECT abbr FROM teams WHERE is_user = 1');
    if (u && stale.includes(String(u['abbr']))) await db.execBatch(delegateNews(await turnState(db), 'DEPTH', []));
  }
  return stale.length;
}
