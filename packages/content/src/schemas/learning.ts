/**
 * `content/learning.json` — the numbers of the French learning (Phase 5): the spaced repetition
 * (T5-02) and, from T5-03, the rewards.
 * @see docs/02_gdd.md §10.3–10.7
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';

const Pct = z.number().min(0).max(100);

export const LearningSchema = z.strictObject({
  version: VersionSchema,
  srs: z.strictObject({
    /** FSRS: the wanted chance of recall at the due date, and the longest interval. */
    retention: z.number().min(0.7).max(0.99),
    maxIntervalDays: z.number().int().positive(),
    /**
     * The answer's speed, against the player's own times in the form (the last `window`): at or
     * under the `fast` percentile → Easy, over the `slow` percentile → Hard; with fewer than
     * `minSamples` times, a right answer is Good.
     */
    speed: z.strictObject({
      fast: Pct,
      slow: Pct,
      minSamples: z.number().int().min(1),
      window: z.number().int().min(1),
    }),
  }),
  /** Rewards (T5-03, docs/02 §10.4–10.5). */
  rewards: z.strictObject({
    /** Points by rating; NEW = a new card answered right the first time. */
    base: z.strictObject({
      AGAIN: z.number().min(0),
      HARD: z.number().min(0),
      GOOD: z.number().min(0),
      EASY: z.number().min(0),
      NEW: z.number().min(0),
    }),
    /** × for the typed forms (recall, dictation). */
    typedFactor: z.number().positive(),
    /** The wallet's cap (one kind of points since T12-19); above it, points go into étoiles at overflowRate:1. */
    walletCap: z.number().positive(),
    overflowRate: z.number().positive(),
    /** The setting "learning bonus": × on what is earned (DISPLAY_ONLY 0). */
    strength: z.strictObject({
      STANDARD: z.number().min(0),
      MODEST: z.number().min(0),
      DISPLAY_ONLY: z.number().min(0),
    }),
    /** A date more than this many days past the latest seen earns nothing (docs/05 §8.2). */
  }),
  /**
   * The French rank (ADR-016, T12-07, docs/02 §10.10): a word is learned when its recognition card
   * is in the Review state with at least `minStabilityDays` of stability; the levels by words
   * learned, from A1 (0) up, in order. Only for show: no reward.
   */
  rank: z.strictObject({
    learned: z.strictObject({ minStabilityDays: z.number().min(0) }),
    levels: z
      .array(z.strictObject({ cefr: z.enum(['A1', 'A2', 'B1', 'B2', 'C1']), words: z.number().int().min(0) }))
      .min(2)
      .refine((l) => l[0]!.words === 0 && l.every((x, i) => i === 0 || x.words > l[i - 1]!.words), 'levels start at 0 and rise'),
  }),
  /** Today's goal (T12-07): every card of today; a day with none asks this many answers. */
  goal: z.strictObject({ emptyDayAnswers: z.number().int().positive() }),
  /** Collab tickets (ADR-016, docs/02 §10.11, T12-08): one per this many learning points earned. */
  collab: z.strictObject({ pointsPerTicket: z.number().int().positive() }),
  /**
   * Topics (ADR-021, docs/02 §10.12 の1, T15-01): one per `perTopic` graded right answers of
   * today's cards, at most `cap` held; a topic keeps up to `words` words of its answers. 【仮決定】
   */
  topics: z.strictObject({ perTopic: z.number().int().positive(), cap: z.number().int().positive(), words: z.number().int().positive() }),
  /**
   * The learning's tailwind (T19-05, ADR-025 B, docs/02 §17.2, 【仮決定】): graded right answers kept
   * up to `cap`; a week's practice draws up to `perWeek` and rises by up to `maxPct` %, times the
   * bonus strength's factor (D-09).
   */
  tailwind: z.strictObject({
    perWeek: z.number().int().positive(),
    cap: z.number().int().positive(),
    maxPct: z.number().min(0).max(100),
    strength: z.strictObject({ STANDARD: z.number().min(0).max(1), MODEST: z.number().min(0).max(1), DISPLAY_ONLY: z.number().min(0).max(1) }),
  }),
  /**
   * The new words' pace (T23-02, ADR-026, docs/02 §10.14): one round of the built-in words in the
   * chosen years (the setting's choices; the default), and the days' worth of new words that wait;
   * a study day's questions at most (T23-09). 【仮決定】
   */
  pace: z
    .strictObject({
      years: z.strictObject({ choices: z.array(z.number().int().positive()).min(1), default: z.number().int().positive() }),
      bankDays: z.number().int().positive(),
      /** The questions of a study day at most (T23-09, ADR-028). */
      perDayMax: z.number().int().positive(),
    })
    .refine((p) => p.years.choices.includes(p.years.default), { message: 'the default years must be one of the choices' }),
  /**
   * The forms asked by default (T23-09, ADR-028, docs/02 §10.2) and their version: a learner's
   * settings from an older version are switched once to the default, with a notice. 【仮決定】
   */
  forms: z.strictObject({
    default: z.array(z.enum(['RECOG', 'RECALL', 'LISTEN', 'DICTATION', 'SOUND', 'GENDER', 'CONTEXT'])).min(1),
    version: z.number().int().min(0),
  }),
  /**
   * The courses of the start (T18-02, docs/06 §4.15): minutes and cards each; the longer one is
   * recommended from `recommendLongAt` cards of today left.
   */
  courses: z.strictObject({
    courses: z.array(z.strictObject({ id: z.string().min(1), minutes: z.number().int().positive(), cards: z.number().int().positive() })).min(2),
    recommendLongAt: z.number().int().positive(),
    /** 「今日の分を全部」 (T23-02): the seconds a card, for its minutes. */
    allCardSeconds: z.number().positive(),
  }),
  /**
   * Messages in a session (T15-04, docs/02 §10.12 の3): every `every` scored answers a chance of one,
   * at most `perSession` a session; a share of them read aloud by the device's voice. 【仮決定】
   */
  messages: z.strictObject({ every: z.number().int().positive(), chance: z.number().min(0).max(1), perSession: z.number().int().min(0), voiceShare: z.number().min(0).max(1) }),
  /**
   * The Paris map (ADR-021, docs/02 §10.12 の4, T15-06): an outing spot opens when `share` of its
   * district's words are learned (§10.10); the `initialOpen` ones are open from the start. 【仮決定】
   */
  paris: z.strictObject({ share: z.number().gt(0).max(1), initialOpen: z.array(z.string().min(1)).min(1) }),
  /**
   * Uses in the game (T5-08, docs/02 §10.6): each action's cost (in the one kind of points, no
   * weekly limit since T12-19, ADR-019) and size (`exp` a skill, `gain` points, `weeks` sooner or long, `prospects` at once,
   * `chance` of a roll).
   */
  uses: z.strictObject({
    actions: z.record(
      z.string(),
      z.strictObject({
        cost: z.number().positive(),
        exp: z.number().positive().optional(),
        gain: z.number().positive().optional(),
        weeks: z.number().int().positive().optional(),
        prospects: z.number().int().positive().optional(),
        chance: z.number().min(0).max(1).optional(),
        /**
         * Coach teaching (T5-09, docs/04 §12 ③): the chance from `min` to `max` as the coach's
         * development goes from `devLow` to `devHigh`, + `fastLearner` for GEN_FAST_LEARNER.
         */
        teaching: z
          .strictObject({
            min: z.number().min(0).max(1),
            max: z.number().min(0).max(1),
            devLow: z.number(),
            devHigh: z.number(),
            fastLearner: z.number().min(0).max(1),
          })
          .optional(),
      }),
    ),
  }),
});
export type LearningConfig = z.infer<typeof LearningSchema>;
