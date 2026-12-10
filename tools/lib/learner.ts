/**
 * A learner of the learning calendar (T23-04, docs/05 §8): the built-in words' cards in the
 * default forms, the new words' pace (`pace.ts`), today's queue (`todaysQueue`, at most 100 a day
 * since T23-09), FSRS
 * (`reviewCard`), the points (`answerPoints`), the topics' count and the tailwind's answers — the
 * learning package's own pure functions, stepped by study days. A share of the answers is right
 * (Good), the rest wrong (Again), from a seed. Used by `pnpm learn-sim` and the event-sim's model.
 * @see docs/02_gdd.md §10.14, docs/05_balance.md §8, §14
 */
import {
  CARD_STATES,
  answerPoints,
  cardModes,
  dayLimit,
  newCardMemory,
  reviewCard,
  seededRandom,
  todaysQueue,
  wordsNow,
  wordsPerDay,
  wordsWaiting,
  type CardMemory,
  type Mode,
  type PaceConfig,
  type QueueCard,
  type RewardConfig,
  type SrsConfig,
  type VocabItem,
  type WordBank,
} from '../../packages/learning/src/index.ts';

/** The four forms asked by default before T23-09 (docs/02 §10.2): recognition, recall, listening, context. */
export const FOUR_FORMS: readonly Mode[] = ['RECOG', 'RECALL', 'LISTEN', 'CONTEXT'];

/** One study session's numbers. */
export interface SessionResult {
  readonly date: string;
  /** Cards answered: reviews due, new cards (new words and new forms of met words). */
  readonly reviews: number;
  readonly fresh: number;
  /** New words met (their first recognition card). */
  readonly newWords: number;
  readonly right: number;
  /** Points earned (no daily cap since T23-04; STANDARD strength). */
  readonly points: number;
  /** Graded right answers: toward topics (one every `perTopic`) and the tailwind's stock. */
  readonly gradedRight: number;
  /** The due cards left for the next study day (over the day's limit, T23-09). */
  readonly backlog: number;
}

export interface LearnerConfig {
  readonly srs: SrsConfig;
  readonly rewards: RewardConfig;
  readonly pace: PaceConfig;
  /** The forms asked by default (T23-09, `content/learning.json` `forms`). */
  readonly forms: { readonly default: readonly Mode[] };
}

export interface Learner {
  /** A session on `date` (the learning calendar's day, 'YYYY-MM-DD'): today's cards, at most `limit`. */
  study(date: string, limit?: number): SessionResult;
  /** Words met so far, and the built-in words. */
  readonly met: number;
  readonly total: number;
}

/**
 * A new learner of `items` (the built-in decks' words) in `forms`, at one round in `years`.
 * `right`: the share answered right. Deterministic for a seed.
 */
export function createLearner(
  items: readonly VocabItem[],
  cfg: LearnerConfig,
  o: { readonly years: number; readonly right: number; readonly seed: number; readonly forms?: readonly Mode[]; readonly start: string; readonly perDayMax?: number },
): Learner {
  const forms = o.forms ?? cfg.forms.default;
  // A study day's limit (T23-09): the content's, or none with 0.
  const pace = { ...cfg.pace, perDayMax: o.perDayMax ?? cfg.pace.perDayMax };
  const blank = newCardMemory(`${o.start}T00:00:00.000Z`);
  const cards: QueueCard[] = [];
  const sorted = [...items].sort((a, b) => (a.freqRank ?? 1e9) - (b.freqRank ?? 1e9) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const it of sorted) for (const m of cardModes(it)) if (forms.includes(m)) cards.push({ cardId: cards.length + 1, itemId: it.id, mode: m, memory: blank, rank: it.freqRank ?? 1e9 });
  const perDay = wordsPerDay(items.length, o.years);
  const rng = seededRandom(o.seed);
  let bank: WordBank | null = null;
  let met = 0;
  return {
    get met() {
      return met;
    },
    total: items.length,
    study(date, limit) {
      // In the evening of the day: every card due by then.
      const now = `${date}T20:00:00.000Z`;
      const waiting = wordsWaiting(bank, date, perDay, cfg.pace);
      const t = Date.parse(now);
      const dueAll = cards.reduce((a, c) => a + (c.memory.state !== CARD_STATES.NEW && Date.parse(c.memory.due) <= t ? 1 : 0), 0);
      const q = todaysQueue(cards, now, wordsNow(waiting), pace.perDayMax > 0 ? dayLimit(perDay, forms, pace) : undefined);
      const all = [...q.due, ...q.fresh];
      const take = limit === undefined ? all : all.slice(0, limit);
      let reviews = 0;
      let fresh = 0;
      let newWords = 0;
      let right = 0;
      let points = 0;
      let gradedRight = 0;
      for (const c of take) {
        const wasNew = c.memory.state === CARD_STATES.NEW;
        const ok = rng.next() < o.right;
        const rating = ok ? 'GOOD' : 'AGAIN';
        points += answerPoints({ mode: c.mode, rating, wasDue: !wasNew, wasNew }, cfg.rewards);
        if (ok) {
          right++;
          gradedRight++;
        }
        if (wasNew) fresh++;
        else reviews++;
        if (wasNew && c.mode === 'RECOG') newWords++;
        const next: CardMemory = reviewCard(c.memory, rating, now, cfg.srs);
        cards[c.cardId - 1] = { ...c, memory: next };
      }
      met += newWords;
      bank = { words: Math.max(0, waiting - newWords), date };
      return { date, reviews, fresh, newWords, right, points: points * cfg.rewards.strength.STANDARD, gradedRight, backlog: dueAll - reviews };
    },
  };
}

