/**
 * learning.db on start (T5-04): brings it up to date, puts the built-in decks in (their new words
 * too), and settles the open game's pending spends (docs/08 §11.1 step 4).
 * @see docs/08_data_model.md §11, §11.1
 */
import {
  installDeck,
  migrateLearning,
  reconcileSpends,
  switchForms,
  type DeckInput,
  type LearningNumbers,
  type SqlExecutor,
} from '@etoile/persistence';
import learningJson from '../../../../content/learning.json';
import coreA1 from '../../../../content/vocab/core_a1.json';
import coreA2 from '../../../../content/vocab/core_a2.json';
import coreB1 from '../../../../content/vocab/core_b1.json';
import coreB2 from '../../../../content/vocab/core_b2.json';
import coreC1 from '../../../../content/vocab/core_c1.json';
import paris from '../../../../content/vocab/paris.json';

/** The numbers of `content/learning.json`. */
export const learningNumbers = learningJson as unknown as LearningNumbers;

type DeckFile = typeof coreA1;

/** A deck file as the store takes it. */
const builtin = (d: DeckFile): DeckInput => ({
  id: d.id,
  name: d.name,
  source: 'BUILTIN',
  cefr: d.cefr,
  dataSource: d.source,
  license: d.license,
  items: d.items as unknown as DeckInput['items'],
});

/**
 * Core A1 to C1 (docs/02 §10.1, T7-10): the new cards come in by the rank across them. The Paris deck
 * (T15-06) has ranks among the core's: one of its words about every six new cards.
 */
const BUILTIN_DECKS: readonly DeckInput[] = [coreA1, coreA2, coreB1, coreB2, coreC1, paris as unknown as DeckFile].map((d) => builtin(d as DeckFile));

const ready = new WeakMap<SqlExecutor, Promise<void>>();

/** Migrates learning.db and installs the built-in decks; once per start (the same promise after). */
export function prepareLearning(db: SqlExecutor, now: string): Promise<void> {
  let p = ready.get(db);
  if (!p) {
    p = (async () => {
      await migrateLearning(db);
      // T23-09: the forms' default switched once (a notice tells it).
      await switchForms(db, learningNumbers);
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
