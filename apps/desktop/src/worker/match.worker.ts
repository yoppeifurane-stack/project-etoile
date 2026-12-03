/**
 * A match worker (T4-14): plays the matches the game worker sends it. Like the tools' threads
 * (tools/lib/match-worker.ts), only the seed, the teams and the options are sent; the rest of the
 * setup comes from the same bundled content, so a game is the same as when played in place.
 * @see docs/07_tech_architecture.md §10
 */
/// <reference lib="webworker" />
import { simulateMatch } from '@etoile/engine';
import type { MatchPoolRequest } from './matchPool.ts';
import { setupOf } from './match.ts';

declare const self: DedicatedWorkerGlobalScope;

self.addEventListener('message', (e: MessageEvent<MatchPoolRequest>) => {
  const m = e.data;
  try {
    const s = setupOf('0', m.home, m.away);
    self.postMessage({ id: m.id, result: simulateMatch({ ...s, seed: m.seed, options: m.options }) });
  } catch (err) {
    self.postMessage({ id: m.id, error: err instanceof Error ? err.message : String(err) });
  }
});
