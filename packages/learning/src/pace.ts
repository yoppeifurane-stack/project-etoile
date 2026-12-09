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
 * Today's cards (docs/02 §10.14, replacing the daily cap): every due card, oldest due first; then
 * the new forms of words already met (not counted), then up to `newWords` new words by rank.
 * @see docs/02 §10.3, §10.14
 */
export function todaysQueue(cards: readonly QueueCard[], now: string, newWords: number): { due: QueueCard[]; fresh: QueueCard[] } {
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
  return { due, fresh: [...forms, ...words] };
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
