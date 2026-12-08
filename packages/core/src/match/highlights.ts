/**
 * 見どころ観戦 (T20-02, docs/02 §17.4): whether a play is a highlight, and why. The viewer shows the
 * highlights by default and folds the other plays into a line. Beside the engine's `isKeyPlay`
 * (big play, turnover, score, an Elite or Legendary ability, a 4th-down try: what the commentary
 * marks), a highlight is what the GM wants to see: a score but not the try after a touchdown, a
 * turnover, an ability of `abilityRarities`, a main character's big play, a late and close down.
 * The thresholds are in `content/match_highlights.json`.
 * @see docs/02_gdd.md §17.4
 */
import type { MatchHighlights } from '@etoile/content';

/** What `isHighlight` reads of a play. */
export interface HighlightPlay {
  readonly kind: string;
  readonly result: string;
  readonly yards: number;
  readonly scoreType?: string;
  readonly turnover?: string;
  readonly period: number;
  /** Seconds left in the quarter at the snap. */
  readonly clock: number;
  readonly down: number;
  /** The score before the play. */
  readonly before: { readonly home: number; readonly away: number };
  /** The abilities told on the play (its principals'): `player:ability` and the rarity. */
  readonly abilities: readonly { readonly key: string; readonly rarity: string }[];
  /** A main character among the play's principals. */
  readonly main: boolean;
}

export const HIGHLIGHT_REASONS = ['SCORE', 'TURNOVER', 'MAIN', 'ABILITY', 'LATE'] as const;
export type HighlightReason = (typeof HIGHLIGHT_REASONS)[number];

const TRIES = new Set(['PAT', 'TWO_POINT', 'DEFENSIVE_TWO_POINT']);
const DOWN_PLAYS = new Set(['RUN', 'PASS']);

/**
 * A big play (a touchdown, a sack, an interception, `bigYards` or more on a run or a pass): made by
 * a main character, a highlight (MAIN) and her cut-in (T20-04).
 * @see docs/02 §17.4
 */
export function isBigPlay(p: Pick<HighlightPlay, 'kind' | 'result' | 'yards' | 'scoreType'>, h: Pick<MatchHighlights, 'bigYards'>): boolean {
  return p.scoreType === 'TOUCHDOWN' || p.result === 'SACK' || p.result === 'INTERCEPTION' || (DOWN_PLAYS.has(p.kind) && p.yards >= h.bigYards);
}

/**
 * The reason a play is a highlight, the first that holds in `HIGHLIGHT_REASONS` order; none if it
 * is not one. `shown`: the abilities already a highlight in this game (a player's ability is one
 * once a game).
 * @see docs/02 §17.4
 */
export function highlightOf(p: HighlightPlay, h: MatchHighlights, shown: ReadonlySet<string> = new Set()): HighlightReason | undefined {
  if (p.scoreType && !TRIES.has(p.scoreType)) return 'SCORE';
  if (p.turnover && p.turnover !== 'DOWNS') return 'TURNOVER';
  if (p.main && isBigPlay(p, h)) return 'MAIN';
  if (p.abilities.some((a) => (h.abilityRarities as readonly string[]).includes(a.rarity) && !shown.has(a.key))) return 'ABILITY';
  const late = h.late;
  if (DOWN_PLAYS.has(p.kind) && p.period >= late.period && p.clock <= late.clock && Math.abs(p.before.home - p.before.away) <= late.margin && late.downs.includes(p.down)) return 'LATE';
  return undefined;
}

/**
 * Whether a play is a highlight (`shown` as in `highlightOf`).
 * @see docs/02 §17.4
 */
export function isHighlight(p: HighlightPlay, h: MatchHighlights, shown: ReadonlySet<string> = new Set()): boolean {
  return highlightOf(p, h, shown) !== undefined;
}

/**
 * A game's plays in order: each one's reason (or none), an ability counted once a game.
 * @see docs/02 §17.4
 */
export function highlightsOf(plays: readonly HighlightPlay[], h: MatchHighlights): (HighlightReason | undefined)[] {
  const shown = new Set<string>();
  return plays.map((p) => {
    const r = highlightOf(p, h, shown);
    if (r === 'ABILITY') for (const a of p.abilities) if ((h.abilityRarities as readonly string[]).includes(a.rarity)) shown.add(a.key);
    return r;
  });
}
