/**
 * The simulation worker (docs/07 §3.3, T3-01): runs core and engine off the UI thread. Database
 * calls go through the UI thread (`workerSqlExecutor`). T3-01 has one job, a demo match between
 * two clubs of the league, to show the round trip.
 * @see docs/07_tech_architecture.md §3.3
 */
/// <reference lib="webworker" />
import { leagueRoster } from '@etoile/core';
import { hash64, parseSeed, simulateMatch } from '@etoile/engine';
import type { FromWorker, ToWorker, WorkerJob, DemoMatchSummary } from '../ipc/protocol.ts';
import { content } from './content.ts';

declare const self: DedicatedWorkerGlobalScope;

const post = (m: FromWorker) => self.postMessage(m);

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

self.addEventListener('message', (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type !== 'job') return;
  try {
    post({ type: 'jobDone', id: m.id, result: demoMatch(m.job) });
  } catch (err) {
    post({ type: 'jobFailed', id: m.id, error: err instanceof Error ? err.message : String(err) });
  }
});

post({ type: 'ready' });
