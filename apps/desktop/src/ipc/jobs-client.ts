/**
 * The UI side of the worker's jobs (docs/07 §3.3): `run(job)` posts it and resolves with its
 * result; the database calls the job makes meanwhile are answered by `relaySql`.
 * @see docs/07_tech_architecture.md §3.3
 */
import type { FromWorker, JobResult, ToWorker, WorkerJob } from './protocol.ts';
import type { Port } from './relay.ts';

export interface JobClient {
  run<K extends WorkerJob['kind']>(
    job: Extract<WorkerJob, { kind: K }>,
  ): Promise<Extract<JobResult, { kind: K }>>;
}

export function jobClient(worker: Port<FromWorker, ToWorker>): JobClient {
  let next = 1;
  const waiting = new Map<
    number,
    { resolve: (r: JobResult) => void; reject: (e: Error) => void }
  >();
  worker.addEventListener('message', (e) => {
    const m = e.data;
    if (m.type !== 'jobDone' && m.type !== 'jobFailed') return;
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.type === 'jobDone') w.resolve(m.result);
    else w.reject(new Error(m.error));
  });
  return {
    run: (job) =>
      new Promise((resolve, reject) => {
        const id = next++;
        waiting.set(id, { resolve: resolve as (r: JobResult) => void, reject });
        worker.postMessage({ type: 'job', id, job });
      }),
  };
}
