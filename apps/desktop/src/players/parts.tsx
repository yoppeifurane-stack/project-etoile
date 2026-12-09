/**
 * Small parts of the player screens (docs/06 §3.1): rank badges (`ui/status.tsx`), ability chips
 * (colour and shape by rarity), stars.
 * @see docs/06_ui_ux.md §3.1
 */
import type { AbilityView } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { Hint } from '../screens/Hint.tsx';

/** A key built from data (attribute code, rarity, …) into the dictionary. */
export const tk = (key: string, vars?: Readonly<Record<string, string | number>>) =>
  t(key as MessageKey, vars);

export { RankBadge } from '../ui/status.tsx';

/** The rarity's shape as a small drawing (ADR-015): the chip is told apart from a rank by its shape. */
const SHAPE_PATH: Readonly<Record<string, string>> = {
  UNCOMMON: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  RARE: 'M12 2 21 12 12 22 3 12z',
  ELITE: 'm12 2 2.9 6.2 6.6.8-4.9 4.6 1.3 6.6L12 17l-5.9 3.2 1.3-6.6L2.5 9l6.6-.8z',
  LEGENDARY: 'M12 1c1 6 5 10 11 11-6 1-10 5-11 11-1-6-5-10-11-11 6-1 10-5 11-11z',
  NEGATIVE: 'M3 5h18L12 21z',
};

function Shape({ rarity }: { rarity: string }) {
  return (
    <svg className="ability-shape" viewBox="0 0 24 24" width="0.9em" height="0.9em" aria-hidden="true" focusable="false">
      <path d={SHAPE_PATH[rarity] ?? SHAPE_PATH.UNCOMMON} fill="currentColor" />
    </svg>
  );
}

/** Shape by rarity, so colour is never the only cue (docs/06 §3.1). */
export const SHAPE: Readonly<Record<string, string>> = {
  UNCOMMON: '●',
  RARE: '◆',
  ELITE: '★',
  LEGENDARY: '✦',
  NEGATIVE: '▼',
};

export function AbilityChip({ a }: { a: Pick<AbilityView, 'nameJa' | 'rarity' | 'description'> }) {
  const title = `${a.nameJa}（${tk(`rarity.${a.rarity}`)}）：${a.description}`;
  return (
    <Hint className={`ability ability-${a.rarity}`} text={title}>
      <Shape rarity={a.rarity} /> {a.nameJa}
    </Hint>
  );
}

/**
 * An ability as its rarity's shape only, for a dense row (rule ⑤): the name is its label and shows
 * on the player's page.
 * @see docs/06 §3.3
 */
export function AbilityMark({ a }: { a: Pick<AbilityView, 'nameJa' | 'rarity'> }) {
  return (
    <span className={`ability ability-${a.rarity} ability-mark`} role="img" aria-label={`${a.nameJa}（${tk(`rarity.${a.rarity}`)}）`} title={a.nameJa}>
      <Shape rarity={a.rarity} />
    </span>
  );
}

export function Stars({ n }: { n: number }) {
  return (
    <span className="stars" aria-label={`★${n}`}>
      {'★'.repeat(n)}
      <span className="stars-off">{'☆'.repeat(5 - n)}</span>
    </span>
  );
}
