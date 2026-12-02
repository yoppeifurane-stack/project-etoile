/**
 * A pool of match workers (T2-17, ADR-004): the matches of a week are independent, so they can
 * be played at once on several cores. Each match depends only on its setup, so the results are
 * the same as playing them one by one. The setups must come from the content the pool loaded
 * (same rules, balance, plays and abilities): only the seed, teams and options are sent.
 * @see docs/07_tech_architecture.md §10, docs/adr/ADR-004-32-team-league.md
 */
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { LoadedContent } from '../../packages/content/src/index.ts';
import type { MatchResult, MatchSetup } from '../../packages/engine/src/index.ts';

export interface MatchPool {
  /** Plays the setups; results in the same order. */
  readonly simulateMany: (setups: readonly MatchSetup[]) => Promise<MatchResult[]>;
  readonly size: number;
  readonly close: () => Promise<void>;
}

/** The default number of workers: the cores, at most 8. */
export function defaultWorkers(): number {
  return Math.max(1, Math.min(8, availableParallelism()));
}

/**
 * Starts `size` workers on `contentDir`. `content` is the main thread's copy of the same folder:
 * every setup must use its balance (checked), so the workers play the same matches.
 */
export function createMatchPool(
  contentDir: string,
  content: LoadedContent,
  size = defaultWorkers(),
): MatchPool {
  const workers = Array.from(
    { length: size },
    () => new Worker(new URL('./match-worker.ts', import.meta.url), { workerData: { contentDir } }),
  );
  let next = 0;
  const waiting = new Map<number, (r: MatchResult) => void>();
  const failed = new Map<number, (e: Error) => void>();
  for (const w of workers) {
    w.on('message', (m: { id: number; result: MatchResult }) => {
      waiting.get(m.id)?.(m.result);
      waiting.delete(m.id);
      failed.delete(m.id);
    });
    w.on('error', (e) => {
      for (const reject of failed.values()) reject(e);
      waiting.clear();
      failed.clear();
    });
  }
  /** Each worker takes the next match when its last one is done. */
  const queues = workers.map(() => Promise.resolve());
  const simulateMany = async (setups: readonly MatchSetup[]): Promise<MatchResult[]> => {
    for (const s of setups)
      if (
        s.balance !== content.balance ||
        (s.abilityDefs !== undefined && s.abilityDefs !== content.abilities) ||
        (s.epTable !== undefined && s.epTable !== content.epTable)
      )
        throw new Error('the match pool plays only setups made from its own content');
    return Promise.all(
      setups.map((s, k) => {
        const slot = k % workers.length;
        const run = queues[slot]!.then(
          () =>
            new Promise<MatchResult>((resolve, reject) => {
              const id = next++;
              waiting.set(id, resolve);
              failed.set(id, reject);
              workers[slot]!.postMessage({
                id,
                seed: s.seed,
                home: s.home,
                away: s.away,
                options: s.options,
                abilities: s.abilityDefs !== undefined,
                epTable: s.epTable !== undefined,
              });
            }),
        );
        queues[slot] = run.then(
          () => undefined,
          () => undefined,
        );
        return run;
      }),
    );
  };
  return {
    simulateMany,
    size,
    close: async () => {
      await Promise.all(workers.map((w) => w.terminate()));
    },
  };
}
