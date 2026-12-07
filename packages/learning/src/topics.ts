/**
 * Topics (ADR-021, docs/02 §10.12 の1, T15-01): a topic for every `perTopic` graded right answers
 * (today's cards answered Good, Easy or Hard; Again and early practice do not count), up to `cap`
 * held. At the cap the count toward the next one stops too. A topic keeps up to `words` of the
 * words of its answers, the latest first. Pure.
 * @see docs/02_gdd.md §10.12
 */

/** The topic numbers of `content/learning.json` (【仮決定】, tuned in T15-10). */
export interface TopicConfig {
  /** Graded right answers per topic. */
  readonly perTopic: number;
  /** Topics held at most. */
  readonly cap: number;
  /** Words a topic keeps. */
  readonly words: number;
}

/**
 * One answer's credit toward the next topic. `counts`: a graded right answer of today's cards.
 * @see docs/02 §10.12 の1
 */
export function topicCredit(
  s: { readonly progress: number; readonly held: number },
  counts: boolean,
  cfg: TopicConfig,
): { readonly progress: number; readonly earned: boolean } {
  if (!counts || s.held >= cfg.cap) return { progress: s.progress, earned: false };
  const progress = s.progress + 1;
  return progress >= cfg.perTopic ? { progress: 0, earned: true } : { progress, earned: false };
}

/** The words a new topic keeps: the latest distinct ones first, at most `n`. @see docs/02 §10.12 の1 */
export function topicWords(latestFirst: readonly string[], n: number): string[] {
  const out: string[] = [];
  for (const w of latestFirst) if (!out.includes(w) && out.length < n) out.push(w);
  return out;
}

/** Right answers still to go for `need` topics (0 when held already). @see docs/02 §10.12 の1 */
export function answersToGo(s: { readonly progress: number; readonly held: number }, need: number, cfg: TopicConfig): number {
  const short = need - s.held;
  return short <= 0 ? 0 : short * cfg.perTopic - s.progress;
}

/** The genres of words and topics (docs/02 §10.12 の6, T15-08). */
export const TOPIC_GENRES = ['food', 'city', 'sport', 'feeling', 'season', 'art', 'nature', 'life', 'work', 'fashion'] as const;
export type TopicGenre = (typeof TOPIC_GENRES)[number];

/**
 * A topic's genre: the one most of its answers' words have; a tie goes to the genre of the latest
 * word among the tied. Words without a genre do not count; none at all: null.
 * @see docs/02 §10.12 の6
 */
export function topicGenre(latestFirst: readonly (string | null | undefined)[]): string | null {
  const count = new Map<string, number>();
  for (const g of latestFirst) if (g) count.set(g, (count.get(g) ?? 0) + 1);
  const top = Math.max(0, ...count.values());
  return latestFirst.find((g): g is string => !!g && count.get(g) === top) ?? null;
}
