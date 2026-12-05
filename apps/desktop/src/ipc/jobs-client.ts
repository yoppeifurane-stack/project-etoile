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

/** A worker port that also tells when its script cannot load or a message cannot be read (T10-01). */
export type WorkerPort = Port<FromWorker, ToWorker> & {
  addEventListener(type: 'error' | 'messageerror', listener: (e: Event) => void): void;
};

/** The message of a worker that cannot run (its jobs failed and no more are taken). */
export class WorkerBrokenError extends Error {
  constructor(detail: string) {
    super(`worker: ${detail}`);
    this.name = 'WorkerBrokenError';
  }
}

/**
 * `onBroken` is called once when the worker fails to load or a message cannot be read: every job
 * waiting fails with `WorkerBrokenError`, and so does every job asked after it (T10-01: the screen
 * says so instead of waiting for ever).
 */
export function jobClient(worker: WorkerPort, onBroken?: (e: WorkerBrokenError) => void): JobClient {
  let next = 1;
  let broken: WorkerBrokenError | null = null;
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
  const breakDown = (detail: string) => {
    if (broken) return;
    broken = new WorkerBrokenError(detail);
    for (const w of waiting.values()) w.reject(broken);
    waiting.clear();
    onBroken?.(broken);
  };
  worker.addEventListener('error', (e) => breakDown((e as ErrorEvent).message || 'error'));
  worker.addEventListener('messageerror', () => breakDown('messageerror'));
  return {
    run: (job) =>
      new Promise((resolve, reject) => {
        if (broken) return reject(broken);
        const id = next++;
        waiting.set(id, { resolve: resolve as (r: JobResult) => void, reject });
        worker.postMessage({ type: 'job', id, job });
      }),
  };
}
