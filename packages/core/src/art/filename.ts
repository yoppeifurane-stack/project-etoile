/**
 * Bulk import (docs/11 §4.2; T3-13): file names are matched to players and slots.
 * `<jersey>_<slot>[_<expression or outfit>].<ext>` or `<name>_<slot>...` (romaji: the full name,
 * the last name or the first name when it is unique). The confirmation table shows what matched,
 * what clashes and what was not found, and can be corrected by hand.
 * @see docs/11_art_pipeline.md §3, §4.2
 */
import type { ArtSlot } from './crop.ts';

/** docs/11 §3: the six expressions and the basic outfits (event outfits come with T6-02). */
export const EXPRESSIONS = [
  'NORMAL',
  'SMILE',
  'SERIOUS',
  'FRUSTRATED',
  'SHY',
  'SURPRISED',
] as const;
export const OUTFITS = ['UNIFORM_HOME', 'UNIFORM_AWAY', 'PRACTICE', 'CASUAL'] as const;
export type ExpressionCode = (typeof EXPRESSIONS)[number];
export type OutfitCode = (typeof OUTFITS)[number];

/** An outfit of the stage's picture (docs/11 §3.2): the basic ones, `FREE_<n>`, `SEASON_<id>`, `EVENT_<n>`. */
export function isMainOutfit(v: string): boolean {
  return (OUTFITS as readonly string[]).includes(v) || /^(FREE|EVENT)_[1-9]\d*$/.test(v) || /^SEASON_[A-Z0-9]+$/.test(v);
}

/** A MAIN variant (docs/11 §3.2): an outfit, an expression (not NORMAL), or `<outfit>.<expression>`. */
export function isMainVariant(v: string): boolean {
  const expr = (e: string) => e !== 'NORMAL' && (EXPRESSIONS as readonly string[]).includes(e);
  const [outfit, face, more] = v.split('.');
  if (more !== undefined || outfit === undefined) return false;
  if (face === undefined) return isMainOutfit(outfit) || expr(outfit);
  return isMainOutfit(outfit) && expr(face);
}

/**
 * A MAIN variant written in a file name (`casual_smile` → `CASUAL.SMILE`): the expression is the
 * last word after an outfit.
 */
export function mainVariantOfName(v: string): string {
  const m = /^(.+)_([A-Z]+)$/.exec(v);
  if (m && isMainOutfit(m[1]!) && isMainVariant(`${m[1]}.${m[2]}`)) return `${m[1]}.${m[2]}`;
  return v;
}

/** Which variants a slot takes (docs/11 §3: STAND expressions, CARD and STAND outfits, §3.2 MAIN). */
export function variantAllowed(slot: ArtSlot, variant: string): boolean {
  if (variant === '') return true;
  if (slot === 'MAIN') return isMainVariant(variant);
  if ((OUTFITS as readonly string[]).includes(variant)) return slot === 'CARD' || slot === 'STAND';
  if ((EXPRESSIONS as readonly string[]).includes(variant)) return slot === 'STAND';
  // Event outfits (docs/11 §3; T3-14): EVENT_1, EVENT_2, … like the basic outfits.
  if (/^EVENT_[1-9]\d*$/.test(variant)) return slot === 'CARD' || slot === 'STAND';
  return false;
}

const SLOT_WORDS: Readonly<Record<string, ArtSlot>> = {
  main: 'MAIN',
  icon: 'ICON',
  card: 'CARD',
  stand: 'STAND',
};

export interface ParsedArtName {
  /** The jersey number or the normalized name before the slot word. */
  readonly key: { readonly jersey: number } | { readonly name: string };
  readonly slot: ArtSlot;
  /** '' or an expression / outfit code (unchecked: see `variantAllowed`). */
  readonly variant: string;
}

/** Lower case, accents off, letters and digits only (`Élodie Dupré` → `elodiedupre`). */
export function normalizeName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** The player key, slot and variant of a file name, or undefined (no slot word). */
export function parseArtFilename(file: string): ParsedArtName | undefined {
  const base = file.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  const parts = base.split(/[_\s-]+/).filter((x) => x !== '');
  // The slot word is the first one after the player part.
  const at = parts.findIndex((x, i) => i > 0 && SLOT_WORDS[x.toLowerCase()] !== undefined);
  if (at < 1) return undefined;
  const slot = SLOT_WORDS[parts[at]!.toLowerCase()]!;
  const words = parts
    .slice(at + 1)
    .join('_')
    .toUpperCase();
  const variant = slot === 'MAIN' ? mainVariantOfName(words) : words;
  const head = parts.slice(0, at);
  const key =
    head.length === 1 && /^\d{1,2}$/.test(head[0]!)
      ? { jersey: Number(head[0]) }
      : { name: normalizeName(head.join('')) };
  return { key, slot, variant };
}

export interface ArtCandidate {
  readonly id: string;
  readonly name: string;
  readonly jersey?: number | undefined;
}

export type ArtMatchStatus = 'OK' | 'DUPLICATE' | 'NOT_FOUND' | 'BAD_NAME' | 'BAD_VARIANT';

export interface ArtMatch {
  readonly file: string;
  readonly player?: string;
  readonly slot?: ArtSlot;
  readonly variant: string;
  readonly status: ArtMatchStatus;
}

/** The player a key stands for (undefined when none or more than one matches). */
function findPlayer(
  key: ParsedArtName['key'],
  players: readonly ArtCandidate[],
): string | undefined {
  const only = (xs: readonly ArtCandidate[]) => (xs.length === 1 ? xs[0]!.id : undefined);
  if ('jersey' in key) return only(players.filter((p) => p.jersey === key.jersey));
  const full = players.filter((p) => normalizeName(p.name) === key.name);
  if (full.length) return only(full);
  const words = (p: ArtCandidate) => p.name.split(/\s+/).map(normalizeName);
  const last = players.filter((p) => words(p).at(-1) === key.name);
  if (last.length) return only(last);
  return only(players.filter((p) => words(p)[0] === key.name));
}

/**
 * The confirmation table (docs/11 §4.2): each file's player and slot with a status. Two files
 * for the same player, slot and variant are both DUPLICATE.
 */
export function matchArtFiles(
  files: readonly string[],
  players: readonly ArtCandidate[],
): ArtMatch[] {
  const rows = files.map((file): ArtMatch => {
    const parsed = parseArtFilename(file);
    if (!parsed) return { file, variant: '', status: 'BAD_NAME' };
    const { slot, variant } = parsed;
    const player = findPlayer(parsed.key, players);
    if (!player) return { file, slot, variant, status: 'NOT_FOUND' };
    if (!variantAllowed(slot, variant))
      return { file, player, slot, variant, status: 'BAD_VARIANT' };
    return { file, player, slot, variant, status: 'OK' };
  });
  return checkDuplicates(rows);
}

/** Marks rows that target the same player, slot and variant (after a hand correction too). */
export function checkDuplicates(rows: readonly ArtMatch[]): ArtMatch[] {
  const key = (r: ArtMatch) => `${r.player}|${r.slot}|${r.variant}`;
  const count = new Map<string, number>();
  for (const r of rows)
    if (r.status === 'OK' || r.status === 'DUPLICATE')
      count.set(key(r), (count.get(key(r)) ?? 0) + 1);
  return rows.map((r) => {
    if (r.status !== 'OK' && r.status !== 'DUPLICATE') return r;
    return { ...r, status: (count.get(key(r)) ?? 0) > 1 ? 'DUPLICATE' : 'OK' };
  });
}
