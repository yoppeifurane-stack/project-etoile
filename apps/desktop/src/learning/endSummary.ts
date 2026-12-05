/**
 * The end of a session in numbers (T9-05, docs/06 §4.15): the right answers, the time, the words
 * of the session, and one or two uses of the points the user can afford now.
 * @see docs/06_ui_ux.md §4.15, docs/02_gdd.md §10
 */
import type { PointType } from '@etoile/learning';
import learningJson from '../../../../content/learning.json';

/** `content/learning.json` `uses.actions`: each use's kind of points and its cost. */
const ACTIONS = learningJson.uses.actions as Readonly<Record<string, { readonly type: string; readonly cost: number }>>;

/** One answer of a session (an accent slip counts as right, as in learning.db). */
export interface Answered {
  readonly itemId: string;
  readonly right: boolean;
}

export interface SessionSummary {
  readonly answered: number;
  readonly right: number;
  /** Right answers in percent (rounded), 0 when nothing was answered. */
  readonly accuracy: number;
  /** The session's words, each once, in the order they came. */
  readonly words: readonly string[];
  readonly minutes: number;
  readonly seconds: number;
}

export function summarize(log: readonly Answered[], ms: number): SessionSummary {
  const right = log.filter((a) => a.right).length;
  const total = Math.max(0, Math.round(ms / 1000));
  return {
    answered: log.length,
    right,
    accuracy: log.length === 0 ? 0 : Math.round((right / log.length) * 100),
    words: [...new Set(log.map((a) => a.itemId))],
    minutes: Math.floor(total / 60),
    seconds: total % 60,
  };
}

export interface UseSuggestion {
  readonly action: string;
  readonly type: PointType;
  readonly cost: number;
}

const ORDER: readonly PointType[] = ['IT', 'TD', 'MP'];

/**
 * Up to `max` uses to suggest: the kinds earned most in the session first, in each the cheapest
 * use the wallet can pay for (one a kind).
 */
export function suggestUses(
  wallet: Readonly<Record<PointType, number>>,
  earned: Readonly<Record<PointType, number>>,
  actions: Readonly<Record<string, { readonly type: string; readonly cost: number }>> = ACTIONS,
  max = 2,
): UseSuggestion[] {
  const kinds = [...ORDER].filter((k) => earned[k] > 0).sort((a, b) => earned[b] - earned[a] || ORDER.indexOf(a) - ORDER.indexOf(b));
  const out: UseSuggestion[] = [];
  for (const type of kinds) {
    const cheapest = Object.entries(actions)
      .filter(([, a]) => a.type === type && a.cost <= wallet[type])
      .sort(([ia, a], [ib, b]) => a.cost - b.cost || (ia < ib ? -1 : 1))[0];
    if (cheapest) out.push({ action: cheapest[0], type, cost: cheapest[1].cost });
    if (out.length >= max) break;
  }
  return out;
}
