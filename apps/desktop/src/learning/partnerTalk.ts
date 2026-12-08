/**
 * The learning partner during a session (T9-01, docs/06 §4.15): her expression after each answer
 * and the moments she speaks. Not after every card: the start, the first right answer, a run of
 * right answers (3, then every 5), the first miss and a second miss in a row, the end and a
 * milestone. Pure: the screen keeps the state and asks.
 * @see docs/06_ui_ux.md §4.15, docs/02_gdd.md §10.8
 */
import type { PartnerLine, PartnerLineSet, PartnerMoment } from '@etoile/content';
import type { Verdict } from '@etoile/learning';
import type { PartnerFace } from '../ipc/protocol.ts';
import { pickBy } from './partnerLines.ts';

export interface TalkState {
  /** Right answers in a row. */
  readonly streak: number;
  /** Misses in a row. */
  readonly misses: number;
  /** She has said her line for a right answer this session. */
  readonly praised: boolean;
  /** She has said her line for a miss this session. */
  readonly consoled: boolean;
}

export const TALK_START: TalkState = { streak: 0, misses: 0, praised: false, consoled: false };

/** A run worth a word: 3 in a row, then 5, 10, 15… */
export const isStreak = (n: number) => n === 3 || (n >= 5 && n % 5 === 0);

/** After an answer: the new state, her face, and the moment she speaks (or none). */
export function afterAnswer(s: TalkState, verdict: Verdict): { state: TalkState; face: PartnerFace; moment: PartnerMoment | null } {
  // An accent slip is scored as right (learning.db), so it is right for her too.
  if (verdict !== 'WRONG') {
    const streak = s.streak + 1;
    const state = { ...s, streak, misses: 0, praised: true };
    if (isStreak(streak)) return { state, face: streak === 3 || streak % 10 === 0 ? 'SHY' : 'SMILE', moment: 'STREAK' };
    return { state, face: 'SMILE', moment: s.praised ? null : 'CORRECT' };
  }
  const misses = s.misses + 1;
  const state = { ...s, streak: 0, misses, consoled: true };
  const face: PartnerFace = misses >= 2 ? 'FRUSTRATED' : 'SURPRISED';
  return { state, face, moment: !s.consoled || misses === 2 ? 'WRONG' : null };
}

/** A line for a moment, chosen by a key (the same moment of the same session says the same). */
export function lineFor(set: PartnerLineSet, moment: PartnerMoment, key: string): PartnerLine | undefined {
  return pickBy(set[moment], `${moment}:${key}`);
}

/** A milestone between the words learned before and after a session (every 50). */
export const MILESTONE_STEP = 50;
export function crossedMilestone(before: number, after: number, step = MILESTONE_STEP): boolean {
  return Math.floor(after / step) > Math.floor(before / step);
}

/** The learning screen's own settings (this device's WebView storage, like the volumes). */
export interface LearnPrefs {
  /** Her lines shown. */
  readonly lines: boolean;
  /** Her lines read aloud. */
  readonly speak: boolean;
  /** After a right answer, on to the next card by itself (T9-04). */
  readonly autoNext: boolean;
  /** How big she stands beside the card (T10-06); none chosen: large (T17-07; before, small on a portrait screen). */
  readonly partnerSize?: PartnerSize;
}

/** 「パートナーの大きさ」 (ADR-015): large, small (a corner), none (her lines only). */
export const PARTNER_SIZES = ['large', 'small', 'none'] as const;
export type PartnerSize = (typeof PARTNER_SIZES)[number];

/** The size she stands at: the one chosen, else large (T17-07: on a portrait screen too). @see docs/06 §4.15 */
export function partnerSizeFor(p: LearnPrefs, _portrait: boolean): PartnerSize {
  return p.partnerSize ?? 'large';
}

/** The partner named when none was ever chosen (T17-07): the lead, Eva. 「なし」 stays a choice. */
export const DEFAULT_PARTNER = 'eva';

/**
 * The partner to name now (T17-07), or undefined to leave the choice: never chosen → the old save's
 * partner (T12-07's move), else Eva. A partner or 「なし」 once chosen is kept.
 * @see docs/06 §4.15
 */
export function partnerToName(key: string | null, chosen: boolean, legacy?: string): string | undefined {
  return key === null && !chosen ? (legacy ?? DEFAULT_PARTNER) : undefined;
}

export const DEFAULT_LEARN_PREFS: LearnPrefs = { lines: true, speak: true, autoNext: false };
const KEY = 'etoile.learnPrefs';

export function loadLearnPrefs(store: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): LearnPrefs {
  try {
    const x = JSON.parse(store?.getItem(KEY) ?? 'null') as Partial<LearnPrefs> | null;
    if (!x) return DEFAULT_LEARN_PREFS;
    return {
      lines: x.lines !== false,
      speak: x.speak !== false,
      autoNext: x.autoNext === true,
      ...(PARTNER_SIZES.includes(x.partnerSize as PartnerSize) ? { partnerSize: x.partnerSize as PartnerSize } : {}),
    };
  } catch {
    return DEFAULT_LEARN_PREFS;
  }
}

export function saveLearnPrefs(p: LearnPrefs, store: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    store?.setItem(KEY, JSON.stringify(p));
  } catch {
    // Private mode or no storage: the setting lasts until the window closes.
  }
}
