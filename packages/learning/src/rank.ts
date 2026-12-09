/**
 * The French rank and today's goal (ADR-016, T12-07): the CEFR step of the words learned, the
 * words still to the next step, and how far today's study has come. Only for show — no points,
 * no change to the scoring, the rewards or the schedule (docs/02 §10.4 stays as it is).
 * @see docs/02_gdd.md §10.10
 */
import { CARD_STATES } from './schedule.ts';
import { answerPoints, type BonusStrength, type RewardConfig } from './rewards.ts';
import type { Mode } from './types.ts';

export type Cefr = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';

/** The numbers of `content/learning.json` `rank`. */
export interface RankConfig {
  readonly learned: { readonly minStabilityDays: number };
  readonly levels: readonly { readonly cefr: Cefr; readonly words: number }[];
}

/**
 * Whether a recognition card counts as a word learned: in the Review state (past the learning
 * steps, not lapsed into relearning) and stable for at least `minStabilityDays`.
 * @see docs/02 §10.10
 */
export function isLearned(card: { readonly state: number; readonly stability: number }, cfg: RankConfig): boolean {
  return card.state === CARD_STATES.REVIEW && card.stability >= cfg.learned.minStabilityDays;
}

export interface FrenchRank {
  readonly cefr: Cefr;
  readonly learned: number;
  /** The next step and the words learned it needs (absent at the top). */
  readonly next?: { readonly cefr: Cefr; readonly words: number };
  /** Words still to learn for the next step (0 at the top). */
  readonly toNext: number;
  /** 0–1 of the way from this step to the next (1 at the top). */
  readonly progress: number;
}

/** The rank of `learned` words. @see docs/02 §10.10 */
export function frenchRank(learned: number, cfg: RankConfig): FrenchRank {
  const levels = cfg.levels;
  let i = 0;
  while (i + 1 < levels.length && learned >= levels[i + 1]!.words) i++;
  const at = levels[i]!;
  const next = levels[i + 1];
  if (!next) return { cefr: at.cefr, learned, toNext: 0, progress: 1 };
  return { cefr: at.cefr, learned, next: { cefr: next.cefr, words: next.words }, toNext: next.words - learned, progress: (learned - at.words) / (next.words - at.words) };
}

/** Whether `now` is a higher step than `before` (a rank-up to celebrate); none before = no. */
export function rankedUp(before: Cefr | null, now: Cefr, cfg: RankConfig): boolean {
  if (before === null) return false;
  const order = cfg.levels.map((l) => l.cefr);
  return order.indexOf(now) > order.indexOf(before);
}

/** Today's goal: answers done of the target, and whether it is met. */
export interface DayGoal {
  readonly done: number;
  readonly target: number;
  readonly met: boolean;
}

/**
 * Today's goal: every card of today (the answers given today plus the cards still waiting); a day
 * that had none asks `emptyDayAnswers` answers.
 * @see docs/02 §10.10
 */
export function dayGoal(answeredToday: number, waiting: number, cfg: { readonly emptyDayAnswers: number }): DayGoal {
  if (waiting === 0 && answeredToday > 0) return { done: answeredToday, target: answeredToday, met: true };
  if (waiting === 0) return { done: 0, target: cfg.emptyDayAnswers, met: false };
  return { done: answeredToday, target: answeredToday + waiting, met: false };
}

/** A form's button (T12-07): its cards today and the points they would bring (one kind since T12-19). */
export interface ModeOffer {
  readonly mode: Mode;
  readonly cards: number;
  /** The points if every card were answered right (Good), within what is left of the day's cap. */
  readonly points: number;
}

/**
 * The forms asked, each with today's cards and the points they would bring if all were answered
 * right — the reward's own calculation (`answerPoints`), cut at what the day's cap leaves and
 * × the bonus strength. An estimate for the button only; nothing is credited here.
 * @see docs/02 §10.4, §10.10
 */
export function modeOffers(
  modes: readonly Mode[],
  cards: readonly { readonly mode: Mode; readonly isNew: boolean }[],
  capLeft: number,
  strength: BonusStrength,
  cfg: RewardConfig,
): ModeOffer[] {
  return modes.map((mode) => {
    const mine = cards.filter((c) => c.mode === mode);
    return { mode, cards: mine.length, points: offerPoints(mine, capLeft, strength, cfg) };
  });
}

/**
 * The points cards would bring if all were answered right (Good): the reward's own calculation
 * (`answerPoints`), cut at what the day's cap leaves and × the bonus strength. Shared by the forms'
 * buttons and the courses (T18-02), so a preview is never an estimate of its own.
 * @see docs/02 §10.4
 */
export function offerPoints(cards: readonly { readonly mode: Mode; readonly isNew: boolean }[], capLeft: number, strength: BonusStrength, cfg: RewardConfig): number {
  const raw = cards.reduce((s, c) => s + answerPoints({ mode: c.mode, rating: 'GOOD', wasDue: !c.isNew, wasNew: c.isNew }, cfg), 0);
  return Math.round(Math.min(raw, Math.max(0, capLeft)) * cfg.strength[strength]);
}

/** A course of the start (T18-02): its minutes, the cards it takes and what it would bring. */
export interface CourseOffer {
  readonly id: string;
  /** The course's minutes; for 「今日の分を全部」 an estimate from its cards. */
  readonly minutes: number;
  /** 「今日の分を全部」 (T23-02): every card of today. */
  readonly all?: boolean;
  /** The cards of the course: the first of today's queue, at most the course's count. */
  readonly cards: number;
  readonly points: number;
  /** Topics it would make (all right, from the count now; within the cap). */
  readonly topics: number;
  /** The one recommended (the main button). */
  readonly recommended: boolean;
}

/** The courses of `content/learning.json` (T18-02). */
export interface CourseConfig {
  readonly courses: readonly { readonly id: string; readonly minutes: number; readonly cards: number }[];
  /** Today's cards left from which the longer course is recommended. */
  readonly recommendLongAt: number;
  /** 「今日の分を全部」 (T23-02): the seconds a card, for its minutes. */
  readonly allCardSeconds: number;
}

/**
 * The courses offered (T18-02, docs/06 §4.15): each takes the first cards of today's queue; its
 * points are `offerPoints` of those cards, its topics the topics those right answers would make
 * (`perTopic` each, from the count toward the next, within the cap). The longer course is
 * recommended when today's cards left reach `recommendLongAt`, else the shorter. Last, 「今日の分を全部」
 * (T23-02): every card of today, its minutes an estimate (`allCardSeconds` a card).
 * @see docs/06_ui_ux.md §4.15, docs/02 §10.4, §10.12
 */
export function courseOffers(
  queue: readonly { readonly mode: Mode; readonly isNew: boolean }[],
  capLeft: number,
  strength: BonusStrength,
  cfg: RewardConfig,
  courses: CourseConfig,
  topics: { readonly progress: number; readonly held: number; readonly perTopic: number; readonly cap: number },
): CourseOffer[] {
  const sorted = [...courses.courses].sort((a, b) => a.cards - b.cards);
  const long = queue.length >= courses.recommendLongAt;
  const offer = (mine: typeof queue) => {
    const made = Math.floor((topics.progress + mine.length) / topics.perTopic);
    return { cards: mine.length, points: offerPoints(mine, capLeft, strength, cfg), topics: Math.max(0, Math.min(made, topics.cap - topics.held)) };
  };
  return [
    ...sorted.map((c, i) => ({ id: c.id, minutes: c.minutes, ...offer(queue.slice(0, c.cards)), recommended: long ? i === sorted.length - 1 : i === 0 })),
    // Every card of today (T23-02, docs/02 §10.14), after the timed ones; not the recommended one.
    { id: 'all', all: true, minutes: Math.max(1, Math.round((queue.length * courses.allCardSeconds) / 60)), ...offer(queue), recommended: false },
  ];
}
