/**
 * Small parts of the player screens (docs/06 §3.1): rank badges (neutral to navy, never the
 * ability colours), ability chips (colour and shape by rarity), stars.
 * @see docs/06_ui_ux.md §3.1
 */
import type { AbilityView } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { Hint } from '../screens/Hint.tsx';

/** A key built from data (attribute code, rarity, …) into the dictionary. */
export const tk = (key: string, vars?: Readonly<Record<string, string | number>>) =>
  t(key as MessageKey, vars);

export function RankBadge({ rank }: { rank: string }) {
  return <span className={`rank rank-${rank}`}>{rank}</span>;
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
      <span aria-hidden="true">{SHAPE[a.rarity] ?? '●'}</span> {a.nameJa}
    </Hint>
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
