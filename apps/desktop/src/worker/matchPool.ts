/**
 * The week's games on several cores (T4-14, M4's performance goal): a pool of match workers the
 * game worker hands the turn's other games to. Each game depends only on its setup, so the
 * results are the same as one by one. Where workers cannot start (or one fails), the games are
 * played in place.
 * @see docs/07_tech_architecture.md §10, docs/02_gdd.md §4 (性能)
 */
import { simulateMatch, type MatchResult, type MatchSetup } from '@etoile/engine';
import type { MatchSimulator } from './match.ts';

export interface MatchPoolRequest extends Pick<MatchSetup, 'seed' | 'home' | 'away' | 'options'> {
  readonly id: number;
}

interface WorkerLike {
  postMessage(m: MatchPoolRequest): void;
  addEventListener(type: 'message', f: (e: MessageEvent<{ id: number; result?: MatchResult; error?: string }>) => void): void;
  addEventListener(type: 'error', f: (e: Event) => void): void;
  terminate(): void;
}

/**
 * A simulator over `size` workers made by `spawn` (one game at a time each). Setups must be the
 * bundled content's (setupOf): only the seed, teams and options travel.
 */
export function matchPool(spawn: () => WorkerLike, size: number): MatchSimulator & { close: () => void } {
  const workers = Array.from({ length: size }, spawn);
  const waiting = new Map<number, { resolve: (r: MatchResult) => void; reject: (e: Error) => void }>();
  let next = 0;
  let broken = false;
  for (const w of workers) {
    w.addEventListener('message', (e) => {
      const p = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.result) p?.resolve(e.data.result);
      else p?.reject(new Error(e.data.error ?? 'match worker'));
    });
    w.addEventListener('error', () => {
      broken = true;
      for (const p of waiting.values()) p.reject(new Error('match worker failed'));
      waiting.clear();
    });
  }
  const queues = workers.map(() => Promise.resolve());
  const run = async (setups: readonly MatchSetup[]): Promise<MatchResult[]> => {
    if (broken) return setups.map((s) => simulateMatch(s));
    try {
      return await Promise.all(
        setups.map((s, k) => {
          const slot = k % workers.length;
          const job = queues[slot]!.then(
            () =>
              new Promise<MatchResult>((resolve, reject) => {
                const id = next++;
                waiting.set(id, { resolve, reject });
                workers[slot]!.postMessage({ id, seed: s.seed, home: s.home, away: s.away, options: s.options });
              }),
          );
          queues[slot] = job.then(
            () => undefined,
            () => undefined,
          );
          return job;
        }),
      );
    } catch {
      // A worker failed: these games in place (the same results), and in place from now on.
      broken = true;
      return setups.map((s) => simulateMatch(s));
    }
  };
  return Object.assign(run, { close: () => workers.forEach((w) => w.terminate()) });
}
