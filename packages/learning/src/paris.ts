/**
 * The Paris map (ADR-021, T15-06): each outing spot is a district with its words in the Paris deck;
 * a district opens when `share` of its words are learned (the French rank's definition, §10.10),
 * the `initialOpen` ones from the start. Counted on the spot from the cards (nothing is stored).
 * @see docs/02_gdd.md §10.12 の4
 */

/** The numbers of `content/learning.json` `paris`. */
export interface ParisConfig {
  readonly share: number;
  readonly initialOpen: readonly string[];
}

/** A word of the Paris deck. */
export interface ParisWord {
  readonly itemId: string;
  readonly district: string;
}

/** A district as the map shows it. */
export interface ParisDistrict {
  readonly id: string;
  /** Its words, in the deck's order. */
  readonly words: readonly string[];
  readonly learned: number;
  /** The words learned that open it. */
  readonly need: number;
  readonly open: boolean;
  /** Open from the start (not by its words). */
  readonly initial: boolean;
  /** Words still to learn to open it (0 when open). */
  readonly left: number;
}

/**
 * The districts of `spots` (in that order): their words, how many are learned, and whether open.
 * @see docs/02 §10.12 の4
 */
export function parisDistricts(spots: readonly string[], words: readonly ParisWord[], learned: ReadonlySet<string>, cfg: ParisConfig): ParisDistrict[] {
  return spots.map((id) => {
    const mine = words.filter((w) => w.district === id).map((w) => w.itemId);
    const got = mine.filter((w) => learned.has(w)).length;
    const need = Math.ceil(mine.length * cfg.share);
    const initial = cfg.initialOpen.includes(id);
    const open = initial || (mine.length > 0 && got >= need);
    return { id, words: mine, learned: got, need, open, initial, left: open ? 0 : need - got };
  });
}

/** The spots open now. */
export const openSpots = (districts: readonly ParisDistrict[]): Set<string> => new Set(districts.filter((d) => d.open).map((d) => d.id));
