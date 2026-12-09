import type { TodayView } from './api.ts';
import { t } from '../i18n/index.ts';

/** What one study day would bring (T23-03): today's new words and reviews, and the points of all of them. */
export interface StudyDayPreview {
  /** Every card of today (the 「今日の分を全部」 course). */
  readonly cards: number;
  /** New words (their first form) and reviews due. */
  readonly newWords: number;
  readonly reviews: number;
  /** The points of every card of today, all right (the all course's own estimate). */
  readonly points: number;
}

/**
 * The study day's preview, from the same view and the same `courseOffers` the all course uses:
 * the home's 「フランス語」 tile and today's recommendation ④ show what the study would bring.
 * @see docs/02 §10.14, docs/06 §3.3 (きまり3: 予告)
 */
export function studyDayPreview(view: Pick<TodayView, 'due' | 'fresh' | 'courses'>): StudyDayPreview {
  const all = view.courses.find((c) => c.all);
  return {
    cards: view.due.length + view.fresh.length,
    newWords: view.fresh.filter((c) => c.mode === 'RECOG').length,
    reviews: view.due.length,
    points: all?.points ?? 0,
  };
}

/**
 * The preview's words: 「1日 · 新しい語 n · 復習 m · ＋約p」.
 * @see docs/02 §10.14
 */
export function studyDayWords(p: StudyDayPreview): string {
  return t('home.pv.studyDay', { n: p.newWords, m: p.reviews, p: p.points });
}

/**
 * The short words for the home's French tile (its small badge fits a phone's tile, T23-05):
 * 「新n・復習m」. The whole line is on the recommendation's chips.
 * @see docs/02 §10.14
 */
export function studyDayTileWords(p: StudyDayPreview): string {
  return t('home.pv.studyDayShort', { n: p.newWords, m: p.reviews });
}
