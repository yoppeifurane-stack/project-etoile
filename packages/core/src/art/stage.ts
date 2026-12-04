/**
 * The stage's picture of a character (docs/11 §3.2, T6-07): which MAIN variant a scene shows (the
 * outfit for the day, then the expression of the line), falling back to the base picture.
 * @see docs/11_art_pipeline.md §3.2
 */
import type { DayKind, DaySlot } from '../week/days.ts';

/** What the day dresses the characters in (docs/11 §3.2). */
export type StageDress = 'PRACTICE' | 'GAME_HOME' | 'GAME_AWAY' | 'CASUAL' | { readonly season: string };

/** The dress of a slot: practice by day on a practice day, the uniform on a game day, else casual. */
export function stageDress(kind: DayKind, slot: DaySlot, home: boolean): StageDress {
  if ((kind === 'GAME' || kind === 'PRESEASON_GAME') && slot === 'DAY') return home ? 'GAME_HOME' : 'GAME_AWAY';
  if (kind === 'PRACTICE' && slot === 'DAY') return 'PRACTICE';
  if (kind === 'GAME' || kind === 'PRESEASON_GAME') return home ? 'GAME_HOME' : 'GAME_AWAY';
  return 'CASUAL';
}

const freeNo = (v: string) => Number(/^FREE_(\d+)$/.exec(v)?.[1] ?? NaN);

/**
 * The variant to show ('' = the base picture), from the variants the character has. The outfit:
 * practice → `PRACTICE`; a game → the home or away uniform; a day off, a night, a date → `CASUAL`,
 * then `FREE_<n>` (the smallest first); a season's event → `SEASON_<id>`, then `CASUAL`. The
 * expression of a line: `<outfit>.<expression>`, then `<expression>` (the base picture's), else
 * the outfit without it. `chosen` (the outfit the GM dressed her in, T6-15) comes first on a day
 * off, a night or a date.
 * @see docs/11 §3.2, docs/02 §11.3
 */
/** The outfit part of a MAIN variant ('' for an expression of the base picture). */
export function variantOutfit(v: string): string {
  const head = v.split('.')[0]!;
  return /^(UNIFORM_HOME|UNIFORM_AWAY|PRACTICE|CASUAL|FREE_\d+|SEASON_[A-Z0-9]+|EVENT_\d+)$/.test(head) ? head : '';
}

export function stageVariant(variants: ReadonlySet<string>, dress: StageDress, expression?: string, chosen?: string): string {
  const order: string[] =
    typeof dress === 'object'
      ? [`SEASON_${dress.season}`, 'CASUAL']
      : dress === 'PRACTICE'
        ? ['PRACTICE']
        : dress === 'GAME_HOME'
          ? ['UNIFORM_HOME']
          : dress === 'GAME_AWAY'
            ? ['UNIFORM_AWAY']
            : [
                'CASUAL',
                ...[...variants]
                  .filter((v) => Number.isFinite(freeNo(v)))
                  .sort((a, b) => freeNo(a) - freeNo(b)),
              ];
  if (chosen && (dress === 'CASUAL' || typeof dress === 'object')) order.unshift(chosen);
  const outfit = order.find((v) => variants.has(v)) ?? '';
  if (expression && expression !== 'NORMAL') {
    if (outfit && variants.has(`${outfit}.${expression}`)) return `${outfit}.${expression}`;
    if (variants.has(expression)) return expression;
  }
  return outfit;
}
