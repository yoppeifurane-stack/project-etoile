/**
 * The Paris map (ADR-021, T15-06, docs/02 §10.12 の4): the Paris deck's words by district (each an
 * outing spot of `dates.json`), and which spots are open from the words learned. Read from the
 * content and learning.db on the spot (nothing is stored).
 * @see docs/02_gdd.md §10.12 の4, docs/06_ui_ux.md §4.15
 */
import { parisDistricts, type ParisDistrict, type ParisWord } from '@etoile/learning';
import parisJson from '../../../../content/vocab/paris.json';
import datesJson from '../../../../content/dates.json';
import { learningNumbers } from './setup.ts';

/** The deck's id in learning.db. */
export const PARIS_DECK = parisJson.id;

interface ParisItem {
  readonly id: string;
  readonly lemma: string;
  readonly meanings: readonly string[];
  readonly district: string;
}
const ITEMS = parisJson.items as readonly ParisItem[];

/** The words (item id and district). */
export const PARIS_WORDS: readonly ParisWord[] = ITEMS.map((x) => ({ itemId: x.id, district: x.district }));

/** The outing spots in the content's order. */
export const PARIS_SPOTS: readonly { readonly id: string; readonly name: string }[] = datesJson.spots.map((s) => ({ id: s.id, name: s.nameJa }));

/** The numbers of `learning.json` `paris`. */
export const PARIS_NUMBERS = (learningNumbers as unknown as { paris: { share: number; initialOpen: string[] } }).paris;

/** A district as the map shows it: its name and its words (lemma, first meaning, learned). */
export interface DistrictView extends ParisDistrict {
  readonly name: string;
  readonly list: readonly { readonly itemId: string; readonly lemma: string; readonly meaning: string; readonly learned: boolean }[];
}

/** The map from the item ids learned. */
export function parisMapOf(learned: ReadonlySet<string>): DistrictView[] {
  const byId = new Map(ITEMS.map((x) => [x.id, x]));
  const names = new Map(PARIS_SPOTS.map((s) => [s.id, s.name]));
  return parisDistricts(
    PARIS_SPOTS.map((s) => s.id),
    PARIS_WORDS,
    learned,
    PARIS_NUMBERS,
  ).map((d) => ({
    ...d,
    name: names.get(d.id) ?? d.id,
    list: d.words.map((id) => {
      const x = byId.get(id)!;
      return { itemId: id, lemma: x.lemma, meaning: x.meanings[0] ?? '', learned: learned.has(id) };
    }),
  }));
}

/** The words of a spot (a locked scene's practice prefers them, T15-03). */
export const wordsOfSpot = (spot: string): string[] => PARIS_WORDS.filter((w) => w.district === spot).map((w) => w.itemId);
