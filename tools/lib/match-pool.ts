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
  interface Task {
    readonly setup: MatchSetup;
    readonly resolve: (r: MatchResult) => void;
    readonly reject: (e: Error) => void;
  }
  /** Games not handed out yet; each worker's game in progress (T7-02: an idle worker takes the next). */
  const pending: Task[] = [];
  const busy = new Map<number, Task>();
  const working = workers.map(() => -1);
  const pump = () => {
    for (let slot = 0; slot < workers.length && pending.length; slot++) {
      if (working[slot] !== -1) continue;
      const t = pending.shift()!;
      const id = next++;
      working[slot] = id;
      busy.set(id, t);
      const s = t.setup;
      workers[slot]!.postMessage({
        id,
        seed: s.seed,
        home: s.home,
        away: s.away,
        options: s.options,
        abilities: s.abilityDefs !== undefined,
        epTable: s.epTable !== undefined,
      });
    }
  };
  workers.forEach((w, slot) => {
    w.on('message', (m: { id: number; result: MatchResult }) => {
      const t = busy.get(m.id);
      busy.delete(m.id);
      working[slot] = -1;
      t?.resolve(m.result);
      pump();
    });
    w.on('error', (e) => {
      for (const t of [...busy.values(), ...pending.splice(0)]) t.reject(e);
      busy.clear();
    });
  });
  const simulateMany = async (setups: readonly MatchSetup[]): Promise<MatchResult[]> => {
    for (const s of setups)
      if (
        s.balance !== content.balance ||
        (s.abilityDefs !== undefined && s.abilityDefs !== content.abilities) ||
        (s.epTable !== undefined && s.epTable !== content.epTable)
      )
        throw new Error('the match pool plays only setups made from its own content');
    const all = Promise.all(
      setups.map(
        (setup) =>
          new Promise<MatchResult>((resolve, reject) => pending.push({ setup, resolve, reject })),
      ),
    );
    pump();
    return all;
  };
  return {
    simulateMany,
    size,
    close: async () => {
      await Promise.all(workers.map((w) => w.terminate()));
    },
  };
}
