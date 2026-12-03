/**
 * The worker's jobs (docs/07 §3.3): core and engine work off the UI thread. Database calls go
 * through `db` (in the worker: the relay to the UI thread). Kept apart from the worker's message
 * loop so tests can run the jobs in-process.
 * @see docs/07_tech_architecture.md §3.3
 */
import { expectedWinPct, leagueRoster, newGameLeague, nflStandings, ovr } from '@etoile/core';
import { hash64, parseSeed, simulateMatch, teamStrength } from '@etoile/engine';
import {
  leagueClubs,
  loadTeam,
  migrate,
  saveSummary,
  seasonMatches,
  writeNewGame,
  type LeagueClub,
  type SqlExecutor,
} from '@etoile/persistence';
import type {
  ClubRef,
  DashboardData,
  DemoMatchSummary,
  JobResult,
  WorkerJob,
} from '../ipc/protocol.ts';
import { content } from './content.ts';

/** The first season of a new game (docs/02 §4.2). */
export const FIRST_YEAR = 2027;

function demoMatch(job: Extract<WorkerJob, { kind: 'demoMatch' }>): DemoMatchSummary {
  const c = content();
  const seed = parseSeed(job.seed);
  const [home, away] = [c.league.teams[0]!, c.league.teams[1]!];
  const t0 = performance.now();
  const r = simulateMatch({
    seed,
    rules: c.rules,
    balance: c.balance,
    commentary: c.commentary,
    content: c.pack,
    epTable: c.epTable,
    abilityDefs: c.abilities,
    home: leagueRoster(home, hash64(seed, 'roster', home.id), c.positions, c),
    away: leagueRoster(away, hash64(seed, 'roster', away.id), c.positions, c),
    options: { playoff: false },
  });
  return {
    home: home.name,
    away: away.name,
    homeScore: r.finalScore.home,
    awayScore: r.finalScore.away,
    plays: r.plays.length,
    lines: r.plays
      .filter((p) => p.isKeyPlay)
      .slice(0, 8)
      .map((p) => p.text),
    ms: Math.round(performance.now() - t0),
  };
}

/**
 * A new game (docs/02 §4.2, §13): the league with every roster, written into the open (empty)
 * database. @see docs/02 §4.2
 */
async function newGame(job: Extract<WorkerJob, { kind: 'newGame' }>, db: SqlExecutor) {
  const c = content();
  const masterSeed = parseSeed(job.masterSeed);
  const g = newGameLeague({
    content: c,
    masterSeed,
    difficulty: job.difficulty,
    ...(job.nickname !== undefined ? { nickname: job.nickname } : {}),
  });
  await migrate(db);
  await writeNewGame(db, {
    content: c,
    league: g.league,
    year: FIRST_YEAR,
    masterSeed,
    userTeam: g.userTeam,
    difficulty: job.difficulty,
    rosters: g.rosters,
    now: job.now,
    schedule: g.schedule,
  });
  const summary = await saveSummary(db);
  if (!summary) throw new Error('the new game was not written');
  return summary;
}

const ref = (x: LeagueClub): ClubRef => ({ abbr: x.abbr, name: x.name, colors: x.colors });

/** The header and the dashboard (docs/06 §3, §4.1). @see docs/06 §4.1 */
async function dashboard(db: SqlExecutor): Promise<DashboardData> {
  const c = content();
  const summary = await saveSummary(db);
  if (!summary) throw new Error('no game open');
  const clubs = await leagueClubs(db);
  const byAbbr = new Map(clubs.map((x) => [x.abbr, x]));
  const user = clubs.find((x) => x.user)!;
  const games = await seasonMatches(db);
  const finals = games
    .filter((g) => g.kind === 'REGULAR' && g.status === 'FINAL')
    .map((g) => ({
      week: Number(g.turnCode.slice(1)),
      home: g.home,
      away: g.away,
      homeScore: g.homeScore ?? 0,
      awayScore: g.awayScore ?? 0,
    }));
  const table = nflStandings(
    clubs.map((x) => ({ id: x.abbr, division: x.division, conference: x.conference })),
    finals,
    hash64(parseSeed(summary.masterSeed), 'standings'),
  );
  const rowOf = new Map(table.rows.map((r) => [r.team, r]));
  const tsiOf = async (abbr: string) => {
    const team = await loadTeam(db, abbr, c);
    return { team, tsi: teamStrength(team, (p) => ovr(p, c.ratings)) };
  };
  const mine = await tsiOf(user.abbr);
  const me = rowOf.get(user.abbr)!;
  const next = games.find(
    (g) => g.status === 'SCHEDULED' && (g.home === user.abbr || g.away === user.abbr),
  );
  let nextMatch: DashboardData['nextMatch'];
  if (next) {
    const venue = next.home === user.abbr ? 'HOME' : 'AWAY';
    const opp = byAbbr.get(venue === 'HOME' ? next.away : next.home)!;
    const theirs = await tsiOf(opp.abbr);
    nextMatch = {
      turnCode: next.turnCode,
      venue,
      opponent: { ...ref(opp), tsi: round1(theirs.tsi) },
      winPct: expectedWinPct(mine.tsi - theirs.tsi, venue),
    };
  }
  return {
    year: summary.year,
    turnCode: summary.turnCode,
    user: {
      ...ref(user),
      divisionName: user.divisionName,
      wins: me.wins,
      losses: me.losses,
      ties: me.ties,
      place: me.divisionPlace,
      tsi: round1(mine.tsi),
      players: mine.team.players.length,
    },
    ...(nextMatch ? { nextMatch } : {}),
    division: table.rows
      .filter((r) => r.division === user.division)
      .sort((a, b) => a.divisionPlace - b.divisionPlace)
      .map((r) => ({
        ...ref(byAbbr.get(r.team)!),
        wins: r.wins,
        losses: r.losses,
        ties: r.ties,
        pointsFor: r.pointsFor,
        pointsAgainst: r.pointsAgainst,
        place: r.divisionPlace,
        user: r.team === user.abbr,
      })),
  };
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export async function runJob(job: WorkerJob, db: SqlExecutor): Promise<JobResult> {
  switch (job.kind) {
    case 'demoMatch':
      return { kind: 'demoMatch', match: demoMatch(job) };
    case 'newGame':
      return { kind: 'newGame', summary: await newGame(job, db) };
    case 'dashboard':
      return { kind: 'dashboard', data: await dashboard(db) };
  }
}
