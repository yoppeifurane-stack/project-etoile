/**
 * The worker's jobs (docs/07 §3.3): core and engine work off the UI thread. Database calls go
 * through `db` (in the worker: the relay to the UI thread). Kept apart from the worker's message
 * loop so tests can run the jobs in-process.
 * @see docs/07_tech_architecture.md §3.3
 */
import { leagueRoster, newGameLeague } from '@etoile/core';
import { hash64, parseSeed, simulateMatch } from '@etoile/engine';
import { migrate, saveSummary, writeNewGame, type SqlExecutor } from '@etoile/persistence';
import type { DemoMatchSummary, JobResult, WorkerJob } from '../ipc/protocol.ts';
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
  });
  const summary = await saveSummary(db);
  if (!summary) throw new Error('the new game was not written');
  return summary;
}

export async function runJob(job: WorkerJob, db: SqlExecutor): Promise<JobResult> {
  switch (job.kind) {
    case 'demoMatch':
      return { kind: 'demoMatch', match: demoMatch(job) };
    case 'newGame':
      return { kind: 'newGame', summary: await newGame(job, db) };
  }
}
