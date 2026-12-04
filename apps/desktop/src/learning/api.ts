/**
 * What the learning screen asks of learning.db (T5-07), over the UI thread's executor. The
 * device's clock and local date are read here (the packages take them as arguments).
 * @see docs/06_ui_ux.md §4.15, docs/02_gdd.md §10
 */
import {
  AUDIO_MODES,
  vocabFromCsv,
  type CsvIssue,
  type QueueCard,
  type Verdict,
  type VocabItem,
  type Wallet,
} from '@etoile/learning';
import {
  dayPoints,
  enabledItems,
  learnedItems,
  exchangePoints,
  installDeck,
  learningSettings,
  learningStats,
  listDecks,
  nextUserDeckId,
  recordReview,
  saveLearningSettings,
  setDeckEnabled,
  todaysCards,
  walletBalances,
  type DeckRow,
  type LearningSettings,
  type LearningStats,
  type ReviewOutcome,
  type SqlExecutor,
} from '@etoile/persistence';
import { learningNumbers, prepareLearning } from './setup.ts';

/** The device's local date 'YYYY-MM-DD'. */
export const localDateOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export interface TodayView {
  readonly due: readonly QueueCard[];
  readonly fresh: readonly QueueCard[];
  /** Points counted today against the cap, and the cap. */
  readonly capped: number;
  readonly cap: number;
  readonly wallet: Wallet;
}

export interface LearningApi {
  today(audio: boolean): Promise<TodayView>;
  items(): Promise<VocabItem[]>;
  /** The words answered right, the latest first (the learning partner's lines, T6-14). */
  learned(limit: number): Promise<VocabItem[]>;
  answer(cardId: number, verdict: Verdict, responseMs: number, answerText?: string): Promise<ReviewOutcome>;
  stats(): Promise<LearningStats>;
  decks(): Promise<DeckRow[]>;
  setDeck(deckId: string, enabled: boolean): Promise<void>;
  importCsv(name: string, text: string): Promise<{ added: number; issues: CsvIssue[] }>;
  settings(): Promise<LearningSettings>;
  saveSettings(s: LearningSettings): Promise<void>;
  exchange(from: 'IT' | 'TD' | 'MP', to: 'IT' | 'TD' | 'MP', get: number): Promise<boolean>;
}

/** The API over learning.db; `clock` is injectable for tests. */
export function learningApi(db: SqlExecutor, clock: () => Date = () => new Date()): LearningApi {
  const now = () => clock().toISOString();
  const day = () => localDateOf(clock());
  const ready = () => prepareLearning(db, now());
  const cfg = learningNumbers;
  return {
    today: async (audio) => {
      await ready();
      const q = await todaysCards(db, now(), day(), cfg);
      // Without any voice, audio cards are not asked (they wait, docs/02 §10.9).
      const keep = (c: QueueCard) => audio || !AUDIO_MODES.has(c.mode);
      const p = await dayPoints(db, day());
      return { due: q.due.filter(keep), fresh: q.fresh.filter(keep), capped: p.capped, cap: cfg.rewards.dailyCap, wallet: await walletBalances(db) };
    },
    items: async () => (await ready(), enabledItems(db)),
    learned: async (limit) => (await ready(), learnedItems(db, limit)),
    answer: (cardId, verdict, responseMs, answerText) =>
      recordReview(db, { cardId, verdict, responseMs, ...(answerText !== undefined ? { answerText } : {}), now: now(), localDate: day() }, cfg),
    stats: async () => (await ready(), learningStats(db, now(), day())),
    decks: async () => (await ready(), listDecks(db)),
    setDeck: (id, on) => setDeckEnabled(db, id, on),
    importCsv: async (name, text) => {
      await ready();
      const id = await nextUserDeckId(db);
      const { items, issues } = vocabFromCsv(text, id);
      if (items.length === 0) return { added: 0, issues };
      await installDeck(db, { id, name, source: 'USER', items }, now());
      return { added: items.length, issues };
    },
    settings: async () => (await ready(), learningSettings(db, cfg)),
    saveSettings: (s) => saveLearningSettings(db, s),
    exchange: (from, to, get) => exchangePoints(db, from, to, get, now(), cfg),
  };
}
