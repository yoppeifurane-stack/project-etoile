/**
 * The new words' pace (ADR-026, T23-02): new words arrive on the learning calendar, a day's share
 * of the built-in words for one round in the chosen years (4: about 4.1 a day), and wait up to
 * `bankDays` days' worth. Only words count (a word's first recognition card); its other forms open
 * once it is met, as before, and are not counted. Pure: dates and numbers come in.
 * @see docs/02_gdd.md §10.14
 */
import { daysBetween } from './calendar.ts';
import { MODES, type Mode } from './types.ts';
import { CARD_STATES, type QueueCard } from './schedule.ts';

/** `content/learning.json` `pace` (【仮決定】). */
export interface PaceConfig {
  /** The years for one round, chosen in the settings; the default. */
  readonly years: { readonly choices: readonly number[]; readonly default: number };
  /** The days' worth of new words that can wait. */
  readonly bankDays: number;
  /** The questions of a study day at most (T23-09, ADR-028): 100. */
  readonly perDayMax: number;
}

/** The words a learning-calendar day brings: the built-in words over the years' days. */
export function wordsPerDay(builtinWords: number, years: number): number {
  return years > 0 ? builtinWords / (years * 365) : 0;
}

/** The chosen years within the choices (the default otherwise). */
export function paceYears(setting: number | undefined, cfg: PaceConfig): number {
  return setting !== undefined && cfg.years.choices.includes(setting) ? setting : cfg.years.default;
}

/** The words waiting and the learning-calendar day they were counted to. */
export interface WordBank {
  readonly words: number;
  readonly date: string;
}

/**
 * The words waiting on `today` (docs/02 §10.14): a day's share for each day since the bank's date,
 * up to `bankDays` days' worth (a bank above that, from words added by hand, is kept). The first
 * time (no bank yet) it starts full (**判断**: the first study has words to meet).
 */
export function wordsWaiting(bank: WordBank | null, today: string, perDay: number, cfg: PaceConfig): number {
  const cap = cfg.bankDays * perDay;
  if (bank === null) return cap;
  if (bank.words >= cap) return bank.words;
  return Math.min(cap, bank.words + Math.max(0, daysBetween(bank.date, today)) * perDay);
}

/** The whole new words that can be met now (the fraction waits). */
export function wordsNow(waiting: number): number {
  return Math.max(0, Math.floor(waiting + 1e-9));
}

/**
 * A study day's limit (T23-09, ADR-028): at most `max` cards a learning-calendar day. `words` new
 * words (the day's share, rounded up) and `forms` new forms of words already met come first; the
 * cards already graded today (`answered`) are counted, and those of them due again (a miss
 * relearnt the same day) come free.
 */
export interface DayLimit {
  readonly max: number;
  readonly words: number;
  readonly forms: number;
  readonly answered?: ReadonlySet<number>;
}

/**
 * The day's limit for the pace (T23-09): the day's share of new words rounded up (so that studying
 * 6 days a week keeps the pace: 4.2 a day × 7 ÷ 6 = 4.9), and as many of their other forms.
 * @see docs/02 §10.14
 */
export function dayLimit(perDay: number, modes: readonly Mode[], cfg: PaceConfig, answered?: ReadonlySet<number>): DayLimit {
  const words = modes.includes('RECOG') ? Math.ceil(perDay - 1e-9) : 0;
  return { max: cfg.perDayMax, words, forms: words * Math.max(0, modes.filter((m) => m !== 'RECOG').length), ...(answered ? { answered } : {}) };
}

/**
 * Today's cards (docs/02 §10.14, replacing the daily cap): every due card, oldest due first; then
 * the new forms of words already met (not counted), then up to `newWords` new words by rank.
 * With a day's `limit` (T23-09, ADR-028), at most `limit.max` less those graded today, taken in
 * this order: the day's new words, as many new forms, the due cards (oldest first), then the words
 * waiting and the other new forms. The rest waits for the next study day. Shown as before: the
 * due cards, then the new forms and words.
 * @see docs/02 §10.3, §10.14
 */
export function todaysQueue(cards: readonly QueueCard[], now: string, newWords: number, limit?: DayLimit): { due: QueueCard[]; fresh: QueueCard[] } {
  const t = Date.parse(now);
  const live = cards.filter((c) => !c.suspended);
  const due = live
    .filter((c) => c.memory.state !== CARD_STATES.NEW && Date.parse(c.memory.due) <= t)
    .sort((a, b) => Date.parse(a.memory.due) - Date.parse(b.memory.due) || a.cardId - b.cardId);
  const met = new Set(live.filter((c) => c.mode === 'RECOG' && c.memory.state !== CARD_STATES.NEW).map((c) => c.itemId));
  const order = (m: Mode) => MODES.indexOf(m);
  const byRank = (a: QueueCard, b: QueueCard) => a.rank - b.rank || order(a.mode) - order(b.mode) || a.cardId - b.cardId;
  const forms = live.filter((c) => c.memory.state === CARD_STATES.NEW && c.mode !== 'RECOG' && met.has(c.itemId)).sort(byRank);
  const words = live
    .filter((c) => c.memory.state === CARD_STATES.NEW && c.mode === 'RECOG')
    .sort(byRank)
    .slice(0, Math.max(0, newWords));
  if (!limit) return { due, fresh: [...forms, ...words] };
  const answered = limit.answered ?? new Set<number>();
  let room = Math.max(0, limit.max - answered.size);
  const taken = new Set<number>();
  const take = (list: readonly QueueCard[], n = Infinity) => {
    let k = 0;
    for (const c of list) {
      if (k >= n) break;
      if (taken.has(c.cardId)) continue;
      if (answered.has(c.cardId)) taken.add(c.cardId);
      else if (room > 0) {
        taken.add(c.cardId);
        room--;
        k++;
      }
    }
  };
  take(words, limit.words);
  take(forms, limit.forms);
  take(due);
  take(words);
  take(forms);
  return { due: due.filter((c) => taken.has(c.cardId)), fresh: [...forms, ...words].filter((c) => taken.has(c.cardId)) };
}

/**
 * The time left to one round (docs/02 §10.14 「1周まで約◯年◯か月」): the words not yet met at the
 * chosen pace, in years and months of the learning calendar.
 */
export function roundLeft(met: number, total: number, perDay: number): { readonly years: number; readonly months: number } {
  if (perDay <= 0 || met >= total) return { years: 0, months: 0 };
  const days = Math.ceil((total - met) / perDay);
  const months = Math.round(days / (365 / 12));
  return { years: Math.floor(months / 12), months: months % 12 };
}
