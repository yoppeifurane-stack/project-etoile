/**
 * The French rank and today's goal (ADR-016, T12-07): the CEFR step of the words learned, the
 * words still to the next step, and how far today's study has come. Only for show — no points,
 * no change to the scoring, the rewards or the schedule (docs/02 §10.4 stays as it is).
 * @see docs/02_gdd.md §10.10
 */
import { CARD_STATES } from './schedule.ts';
import { answerPoints, type BonusStrength, type RewardConfig } from './rewards.ts';
import { MODE_POINTS, type Mode, type PointType } from './types.ts';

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

/** A form's button (T12-07): its cards today, the points' type, and what they would bring. */
export interface ModeOffer {
  readonly mode: Mode;
  readonly cards: number;
  readonly type: PointType;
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
    const raw = mine.reduce((s, c) => s + answerPoints({ mode, rating: 'GOOD', wasDue: !c.isNew, wasNew: c.isNew }, cfg).points, 0);
    return { mode, cards: mine.length, type: MODE_POINTS[mode], points: Math.round(Math.min(raw, Math.max(0, capLeft)) * cfg.strength[strength]) };
  });
}
