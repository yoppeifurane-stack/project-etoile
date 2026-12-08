/**
 * The expansion club's story in five chapters (T19-02, ADR-025 A, docs/02 §17.1): ① the weakest
 * new club (the new game) ② the first win ③ the rival (the first win over the division's rival)
 * ④ the playoffs ⑤ the Étoile Bowl. Each is reached once, from what the save shows, in any order
 * (a berth can come before a win over the rival). The rival is chosen once from the user's division:
 * the club with the most wins in the league's history, ties to the lower abbreviation. Pure.
 * @see docs/02_gdd.md §17.1
 */

/** The chapters, in their order. */
export const CHAPTERS = ['OPENING', 'FIRST_WIN', 'RIVAL', 'PLAYOFF', 'BOWL'] as const;
export type ChapterId = (typeof CHAPTERS)[number];

/** What the save shows of the club's story. */
export interface ChapterFacts {
  /** A game has begun (always, once the save exists). */
  readonly started: boolean;
  /** The user's wins in every game so far. */
  readonly wins: number;
  /** The user's wins over the rival. */
  readonly rivalWins: number;
  /** The user's club has played (or been seeded for) a playoff game. */
  readonly playoffs: boolean;
  /** The user's club has won the Étoile Bowl. */
  readonly bowl: boolean;
}

/** The chapter's number, 1–5. */
export const chapterNumber = (c: ChapterId): number => CHAPTERS.indexOf(c) + 1;

/**
 * The chapters the facts reach, in their order.
 * @see docs/02 §17.1
 */
export function reachedChapters(f: ChapterFacts): ChapterId[] {
  const at: Readonly<Record<ChapterId, boolean>> = {
    OPENING: f.started,
    FIRST_WIN: f.wins > 0,
    RIVAL: f.rivalWins > 0,
    PLAYOFF: f.playoffs,
    BOWL: f.bowl,
  };
  return CHAPTERS.filter((c) => at[c]);
}

/**
 * The chapters reached and not yet kept: each chapter comes once.
 * @see docs/02 §17.1
 */
export function newChapters(f: ChapterFacts, kept: readonly string[]): ChapterId[] {
  const k = new Set(kept);
  return reachedChapters(f).filter((c) => !k.has(c));
}

/** A club of the league for the rival's choice. */
export interface RivalCandidate {
  readonly abbr: string;
  readonly division: string;
  /** Its wins in the league's history (the seasons before the user's first). */
  readonly historyWins: number;
}

/**
 * The division's rival: the user's division's other club with the most wins in the league's
 * history, ties to the lower abbreviation (none in a division of one).
 * @see docs/02 §17.1
 */
export function chooseRival(user: { readonly abbr: string; readonly division: string }, clubs: readonly RivalCandidate[]): string | undefined {
  return [...clubs]
    .filter((c) => c.division === user.division && c.abbr !== user.abbr)
    .sort((a, b) => b.historyWins - a.historyWins || (a.abbr < b.abbr ? -1 : a.abbr > b.abbr ? 1 : 0))[0]?.abbr;
}
