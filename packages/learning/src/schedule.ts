/**
 * Spaced repetition (T5-02): FSRS through ts-fsrs, the rating from the answer (right or wrong,
 * and the speed against the player's own times), and the day's queue with the new-card cap.
 * Times come in as ISO strings from the caller (no clock in this package).
 * @see docs/02_gdd.md §10.3, docs/08_data_model.md §11
 */
import { createEmptyCard, fsrs, generatorParameters, Rating, type Card, type FSRS } from 'ts-fsrs';
import type { Verdict } from './scoring.ts';
import { MODES, type Mode } from './types.ts';

/** The numbers of `content/learning.json` `srs` (docs/02 §10.3). */
export interface SrsConfig {
  readonly retention: number;
  readonly maxIntervalDays: number;
  readonly newPerDay: { readonly default: number; readonly min: number; readonly max: number };
  readonly speed: { readonly fast: number; readonly slow: number; readonly minSamples: number; readonly window: number };
}

export const RATINGS = ['AGAIN', 'HARD', 'GOOD', 'EASY'] as const;
export type SrsRating = (typeof RATINGS)[number];

/** FSRS states, as stored (docs/08 §11 `vocab_cards.state`). */
export const CARD_STATES = { NEW: 0, LEARNING: 1, REVIEW: 2, RELEARNING: 3 } as const;

/** A card's memory, as stored in `vocab_cards` (times ISO 8601). */
export interface CardMemory {
  readonly due: string;
  readonly stability: number;
  readonly difficulty: number;
  readonly elapsedDays: number;
  readonly scheduledDays: number;
  readonly learningSteps: number;
  readonly reps: number;
  readonly lapses: number;
  readonly state: number;
  readonly lastReview: string | null;
}

const TO_FSRS: Readonly<Record<SrsRating, Rating.Again | Rating.Hard | Rating.Good | Rating.Easy>> = {
  AGAIN: Rating.Again,
  HARD: Rating.Hard,
  GOOD: Rating.Good,
  EASY: Rating.Easy,
};

const toCard = (m: CardMemory): Card => ({
  due: new Date(m.due),
  stability: m.stability,
  difficulty: m.difficulty,
  elapsed_days: m.elapsedDays,
  scheduled_days: m.scheduledDays,
  learning_steps: m.learningSteps,
  reps: m.reps,
  lapses: m.lapses,
  state: m.state,
  ...(m.lastReview === null ? {} : { last_review: new Date(m.lastReview) }),
});

const fromCard = (c: Card): CardMemory => ({
  due: c.due.toISOString(),
  stability: c.stability,
  difficulty: c.difficulty,
  elapsedDays: c.elapsed_days,
  scheduledDays: c.scheduled_days,
  learningSteps: c.learning_steps,
  reps: c.reps,
  lapses: c.lapses,
  state: c.state,
  lastReview: c.last_review ? c.last_review.toISOString() : null,
});

/** A new card, due at once. */
export function newCardMemory(now: string): CardMemory {
  return fromCard(createEmptyCard(new Date(now)));
}

const schedulers = new Map<string, FSRS>();
function scheduler(cfg: SrsConfig): FSRS {
  const key = `${cfg.retention}:${cfg.maxIntervalDays}`;
  let f = schedulers.get(key);
  if (!f) {
    // No fuzz: the same answers give the same schedule (tests, and a reviewed day replayed).
    f = fsrs(generatorParameters({ request_retention: cfg.retention, maximum_interval: cfg.maxIntervalDays, enable_fuzz: false }));
    schedulers.set(key, f);
  }
  return f;
}

/**
 * The card after an answer rated `rating` at `now`.
 * @see docs/02 §10.3
 */
export function reviewCard(m: CardMemory, rating: SrsRating, now: string, cfg: SrsConfig): CardMemory {
  const next = fromCard(scheduler(cfg).next(toCard(m), new Date(now), TO_FSRS[rating]).card);
  // ts-fsrs keeps Easy a day or two beyond Good even at the cap: hold it to the longest interval.
  const latest = Date.parse(now) + cfg.maxIntervalDays * DAY_MS;
  return Date.parse(next.due) > latest ? { ...next, due: new Date(latest).toISOString(), scheduledDays: cfg.maxIntervalDays } : next;
}

const DAY_MS = 86_400_000;

/** The value at percentile `p` (0–100) of the times, nearest rank. */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i]!;
}

/** The player's fast and slow lines in a form, from the last `window` right answers' times (ms). */
export function speedLines(timesMs: readonly number[], cfg: SrsConfig): { fast: number; slow: number } | null {
  const recent = timesMs.slice(-cfg.speed.window);
  if (recent.length < cfg.speed.minSamples) return null;
  const sorted = [...recent].sort((a, b) => a - b);
  return { fast: percentile(sorted, cfg.speed.fast), slow: percentile(sorted, cfg.speed.slow) };
}

/**
 * The rating of an answer (no self-rating, docs/02 §10.3): wrong → Again; right but only the
 * accents (ACCENT) or slower than the player's slow line → Hard; at or under the fast line → Easy;
 * else Good. Without enough past times a right answer is Good.
 */
export function rateAnswer(verdict: Verdict, timeMs: number, lines: { fast: number; slow: number } | null): SrsRating {
  if (verdict === 'WRONG') return 'AGAIN';
  if (verdict === 'ACCENT') return 'HARD';
  if (lines === null) return 'GOOD';
  if (timeMs > lines.slow) return 'HARD';
  if (timeMs <= lines.fast) return 'EASY';
  return 'GOOD';
}

/** A card in the queue: its id, word, form, memory, and the word's place in its deck. */
export interface QueueCard {
  readonly cardId: number;
  readonly itemId: string;
  readonly mode: Mode;
  readonly memory: CardMemory;
  readonly rank: number;
  readonly suspended?: boolean;
}

/** The new-card cap within the setting's range. */
export function newCardCap(setting: number | undefined, cfg: SrsConfig): number {
  const v = setting ?? cfg.newPerDay.default;
  return Math.min(cfg.newPerDay.max, Math.max(cfg.newPerDay.min, Math.round(v)));
}

/**
 * Today's cards: every due card (oldest due first), then new cards up to the cap less those
 * already started today. A word's other forms open once its recognition card has been answered
 * (state no longer New): the word is met first, then practised in the other forms (**判断**).
 * New cards go by the word's rank, then the form's order (docs/02 §10.2).
 * @see docs/02 §10.3
 */
export function dailyQueue(cards: readonly QueueCard[], now: string, cap: number, newStartedToday: number): { due: QueueCard[]; fresh: QueueCard[] } {
  const t = Date.parse(now);
  const live = cards.filter((c) => !c.suspended);
  const due = live
    .filter((c) => c.memory.state !== CARD_STATES.NEW && Date.parse(c.memory.due) <= t)
    .sort((a, b) => Date.parse(a.memory.due) - Date.parse(b.memory.due) || a.cardId - b.cardId);
  const met = new Set(live.filter((c) => c.mode === 'RECOG' && c.memory.state !== CARD_STATES.NEW).map((c) => c.itemId));
  const order = (m: Mode) => MODES.indexOf(m);
  const fresh = live
    .filter((c) => c.memory.state === CARD_STATES.NEW && (c.mode === 'RECOG' || met.has(c.itemId)))
    // Forms of words already met before new words.
    .sort((a, b) => Number(a.mode === 'RECOG') - Number(b.mode === 'RECOG') || a.rank - b.rank || order(a.mode) - order(b.mode) || a.cardId - b.cardId)
    .slice(0, Math.max(0, cap - newStartedToday));
  return { due, fresh };
}
