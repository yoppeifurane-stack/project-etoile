/**
 * The simulation worker (docs/07 §3.3): runs the jobs (`jobs.ts`) off the UI thread. Database
 * calls go through the UI thread (`workerSqlExecutor`).
 * @see docs/07_tech_architecture.md §3.3
 */
/// <reference lib="webworker" />
import type { FromWorker, ToWorker } from '../ipc/protocol.ts';
import { workerSqlExecutor } from '../ipc/relay.ts';
import { runJob } from './jobs.ts';

declare const self: DedicatedWorkerGlobalScope;

const post = (m: FromWorker) => self.postMessage(m);
const db = workerSqlExecutor(self);

self.addEventListener('message', (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type !== 'job') return;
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
