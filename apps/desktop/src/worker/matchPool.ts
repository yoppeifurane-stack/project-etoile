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
  addEventListener(
    type: 'message',
    f: (e: MessageEvent<{ id: number; result?: MatchResult; error?: string }>) => void,
  ): void;
  addEventListener(type: 'error' | 'messageerror', f: (e: Event) => void): void;
  terminate(): void;
}

/**
 * A simulator over `size` workers made by `spawn` (one game at a time each). Setups must be the
 * bundled content's (setupOf): only the seed, teams and options travel.
 */
export function matchPool(
  spawn: () => WorkerLike,
  size: number,
): MatchSimulator & { close: () => void } {
  const workers = Array.from({ length: size }, spawn);
  interface Task {
    readonly setup: MatchSetup;
    readonly resolve: (r: MatchResult) => void;
    readonly reject: (e: Error) => void;
  }
  /** Games not handed out yet, and each worker's game in progress (T7-02: an idle worker takes the next). */
  const pending: Task[] = [];
  const busy = new Map<number, Task>();
  const working = workers.map(() => -1);
  let next = 0;
  let broken = false;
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
      });
    }
  };
  const failAll = (e: Error) => {
    broken = true;
    for (const t of [...busy.values(), ...pending.splice(0)]) t.reject(e);
    busy.clear();
  };
  workers.forEach((w, slot) => {
    w.addEventListener('message', (e) => {
      const t = busy.get(e.data.id);
      busy.delete(e.data.id);
      working[slot] = -1;
      if (e.data.result) t?.resolve(e.data.result);
      else t?.reject(new Error(e.data.error ?? 'match worker'));
      pump();
    });
    w.addEventListener('error', () => failAll(new Error('match worker failed')));
    // A message the worker cannot read (T10-01): the same, the games are played in place.
    w.addEventListener('messageerror', () => failAll(new Error('match worker message')));
  });
  const run = async (setups: readonly MatchSetup[]): Promise<MatchResult[]> => {
    if (broken) return setups.map((s) => simulateMatch(s));
    try {
      const all = Promise.all(
        setups.map(
          (setup) =>
            new Promise<MatchResult>((resolve, reject) => pending.push({ setup, resolve, reject })),
        ),
      );
      pump();
      return await all;
    } catch {
      // A worker failed: these games in place (the same results), and in place from now on.
      broken = true;
      return setups.map((s) => simulateMatch(s));
    }
  };
  return Object.assign(run, { close: () => workers.forEach((w) => w.terminate()) });
}
