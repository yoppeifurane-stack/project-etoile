/**
 * The simulation worker (docs/07 §3.3): runs the jobs (`jobs.ts`) off the UI thread. Database
 * calls go through the UI thread (`workerSqlExecutor`).
 * @see docs/07_tech_architecture.md §3.3
 */
/// <reference lib="webworker" />
import type { FromWorker, ToWorker } from '../ipc/protocol.ts';
import { cachedReads } from '@etoile/persistence';
import { workerSqlExecutor } from '../ipc/relay.ts';
import { runJob } from './jobs.ts';
import { setMatchSimulator } from './match.ts';
import { matchPool } from './matchPool.ts';
import { matchWorkers } from './poolSize.ts';
import { isMobile } from '../platform.ts';

declare const self: DedicatedWorkerGlobalScope;

const post = (m: FromWorker) => self.postMessage(m);
// Repeated reads between writes come from the cache (T7-02, docs/07 §10).
const db = cachedReads(workerSqlExecutor(self));

// The week's other games on the spare cores (T4-14; up to 8 since T7-02, a Mac has 8–12; 2–3 on
// a phone since T8-03). Without nested workers, in place.
const cores = matchWorkers(self.navigator.hardwareConcurrency || 1, isMobile());
if (cores >= 2 && typeof Worker !== 'undefined')
  try {
    setMatchSimulator(
      matchPool(() => new Worker(new URL('./match.worker.ts', import.meta.url), { type: 'module' }), cores),
    );
  } catch {
    // Stay in place.
  }

self.addEventListener('message', (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type !== 'job') return;
  // The database may have been loaded or changed by the UI thread since the last job.
  db.clear();
  runJob(m.job, db).then(
    (result) => post({ type: 'jobDone', id: m.id, result }),
    (err: unknown) =>
      post({
        type: 'jobFailed',
        id: m.id,
        error: err instanceof Error ? err.message : String(err),
      }),
  );
});

post({ type: 'ready' });
