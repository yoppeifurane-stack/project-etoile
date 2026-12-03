/**
 * The year's 31 turns (docs/02 §5.1, ADR-004): eight off-season turns, the preseason, eighteen
 * regular-season weeks and four playoff rounds. A save counts turns from the first season's O1
 * (`turn_index`); the season year changes at O1.
 * @see docs/02_gdd.md §5.1
 */

export const OFFSEASON_TURNS = ['O1', 'O2', 'O3', 'O4', 'O5', 'O6', 'O7', 'O8'] as const;
export const REGULAR_WEEKS = 18;
export const PLAYOFF_TURNS = ['PO1', 'PO2', 'PO3', 'PO4'] as const;

/** Every turn of a year, in order. */
export const TURN_CODES: readonly string[] = [
  ...OFFSEASON_TURNS,
  'P1',
  ...Array.from({ length: REGULAR_WEEKS }, (_, i) => `W${i + 1}`),
  ...PLAYOFF_TURNS,
];
export const TURNS_PER_YEAR = TURN_CODES.length;

export type TurnPhase = 'OFFSEASON' | 'PRESEASON' | 'REGULAR' | 'PLAYOFF';

/** The position of a turn in the year (0 = O1). Throws on an unknown code. */
export function turnOrdinal(code: string): number {
  const i = TURN_CODES.indexOf(code);
  if (i < 0) throw new Error(`unknown turn ${code}`);
  return i;
}

/** @see docs/02 §5.1 */
export function turnPhase(code: string): TurnPhase {
  const i = turnOrdinal(code);
  if (i < OFFSEASON_TURNS.length) return 'OFFSEASON';
  if (code === 'P1') return 'PRESEASON';
  return code.startsWith('PO') ? 'PLAYOFF' : 'REGULAR';
}

/** The regular-season week of a turn (W1 → 1), else undefined. */
export function weekOf(code: string): number | undefined {
  return /^W\d+$/.test(code) ? Number(code.slice(1)) : undefined;
}

/** The playoff round of a turn (PO1 → 1), else undefined. */
export function playoffRoundOf(code: string): number | undefined {
  return /^PO\d$/.test(code) ? Number(code.slice(2)) : undefined;
}

/** The turn after `code`; `newYear` when it wraps to O1 (the season year goes up by one). */
export function nextTurn(code: string): { readonly code: string; readonly newYear: boolean } {
  const i = turnOrdinal(code);
  return i + 1 < TURNS_PER_YEAR
    ? { code: TURN_CODES[i + 1]!, newYear: false }
    : { code: TURN_CODES[0]!, newYear: true };
}

/** The trade deadline: trades are allowed up to the end of W11 (docs/02 §5.1). */
export const TRADE_DEADLINE_WEEK = 11;
