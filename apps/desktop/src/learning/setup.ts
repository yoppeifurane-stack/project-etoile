/**
 * learning.db on start (T5-04): brings it up to date, puts the built-in decks in (their new words
 * too), and settles the open game's pending spends (docs/08 §11.1 step 4).
 * @see docs/08_data_model.md §11, §11.1
 */
import {
  installDeck,
  migrateLearning,
  reconcileSpends,
  type DeckInput,
  type LearningNumbers,
  type SqlExecutor,
} from '@etoile/persistence';
import learningJson from '../../../../content/learning.json';
import coreA1 from '../../../../content/vocab/core_a1.json';

/** The numbers of `content/learning.json`. */
export const learningNumbers = learningJson as unknown as LearningNumbers;

const BUILTIN_DECKS: readonly DeckInput[] = [
  {
    id: coreA1.id,
    name: coreA1.name,
    source: 'BUILTIN',
    cefr: coreA1.cefr,
    dataSource: coreA1.source,
    license: coreA1.license,
    items: coreA1.items as unknown as DeckInput['items'],
  },
];

const ready = new WeakMap<SqlExecutor, Promise<void>>();

/** Migrates learning.db and installs the built-in decks; once per start (the same promise after). */
export function prepareLearning(db: SqlExecutor, now: string): Promise<void> {
  let p = ready.get(db);
  if (!p) {
    p = (async () => {
      await migrateLearning(db);
      for (const d of BUILTIN_DECKS) await installDeck(db, d, now);
    })();
    ready.set(db, p);
  }
  return p;
}

/** After a game is opened: its spends left PENDING by a crash are settled. */
export async function settleSpends(learning: SqlExecutor, save: SqlExecutor, now: string): Promise<void> {
  await prepareLearning(learning, now);
  await reconcileSpends(learning, save);
}
