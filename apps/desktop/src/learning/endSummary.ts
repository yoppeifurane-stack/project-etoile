/**
 * The end of a session in numbers (T9-05, docs/06 §4.15): the right answers, the time, the words
 * of the session, and one or two uses of the points the user can afford now.
 * @see docs/06_ui_ux.md §4.15, docs/02_gdd.md §10
 */
import learningJson from '../../../../content/learning.json';

/** `content/learning.json` `uses.actions`: each use's cost. */
const ACTIONS = learningJson.uses.actions as Readonly<Record<string, { readonly cost: number }>>;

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
  readonly cost: number;
}

/**
 * Up to `max` uses to suggest after a session that earned points (one kind since T12-19): the
 * cheapest uses the wallet can pay for, in cost order.
 */
export function suggestUses(
  wallet: { readonly PT: number },
  earned: number,
  actions: Readonly<Record<string, { readonly cost: number }>> = ACTIONS,
  max = 2,
): UseSuggestion[] {
  if (earned <= 0) return [];
  return Object.entries(actions)
    .filter(([, a]) => a.cost <= wallet.PT)
    .sort(([ia, a], [ib, b]) => a.cost - b.cost || (ia < ib ? -1 : 1))
    .slice(0, max)
    .map(([action, a]) => ({ action, cost: a.cost }));
}
