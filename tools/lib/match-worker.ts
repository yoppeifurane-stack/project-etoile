/**
 * A match worker (T2-17): loads the content once, then plays the matches it is sent. The pool
 * (match-pool.ts) sends only what changes from match to match: the seed, the two teams and the
 * options; the rest of the setup comes from the same content folder.
 * @see docs/07_tech_architecture.md §10
 */
import { parentPort, workerData } from 'node:worker_threads';
import { loadContent } from '../../packages/content/src/index.ts';
import { simulateMatch, type MatchSetup } from '../../packages/engine/src/index.ts';
import { readContentDir } from './content-files.ts';

const c = loadContent(readContentDir((workerData as { contentDir: string }).contentDir));

parentPort!.on(
  'message',
  (
    m: { id: number; abilities: boolean; epTable: boolean } & Pick<
      MatchSetup,
      'seed' | 'home' | 'away' | 'options'
    >,
  ) => {
    const result = simulateMatch({
      seed: m.seed,
      rules: c.rules,
      balance: c.balance,
      commentary: c.commentary,
      content: c.pack,
      ...(m.epTable ? { epTable: c.epTable } : {}),
      ...(m.abilities ? { abilityDefs: c.abilities } : {}),
      home: m.home,
      away: m.away,
      options: m.options,
    });
    parentPort!.postMessage({ id: m.id, result });
  },
);
