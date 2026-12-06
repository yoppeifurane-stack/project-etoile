/**
 * The visual language of the status (ADR-015, T10-05; docs/06 §3.1): the rank badge, the six
 * status rows, the condition's arrow, the fatigue and morale gauges, the rise and fall marks and
 * the UP! burst. One set of parts for the roster, the card, the points screen and the week's growth.
 * @see docs/06_ui_ux.md §3.1
 */
import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { t, type MessageKey } from '../i18n/index.ts';
import { Icon, statIcon } from './icons/index.ts';
import { playSe } from '../stage/audio.ts';

/** The ranks, best first (docs/04 §3). */
export const RANKS = ['S', 'A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;

/**
 * The rank: a big letter in a rounded square, coloured S gold … G grey (the letter is always there).
 * @see docs/06_ui_ux.md §3.1
 */
export function RankBadge({ rank, size = 'sm' }: { rank: string; size?: 'sm' | 'lg' }) {
  return (
    <span className={`rank rank-${rank} rank-${size}`} aria-label={t('status.rank', { rank })}>
      {rank}
    </span>
  );
}

/** A rise ▲+2 (light blue) or a fall ▼−1 (orange); nothing for no change. @see docs/06_ui_ux.md §3.1 */
export function Delta({ n }: { n: number }) {
  if (!n) return null;
  return n > 0 ? <span className="delta delta-up">{t('status.up', { n })}</span> : <span className="delta delta-down">{t('status.down', { n: -n })}</span>;
}

export interface StatusRow {
  readonly key: string;
  readonly ja: string;
  readonly value: number;
  readonly rank: string;
}

/**
 * The display statistics, a row each: icon, name, a bar in the rank's colour, the big rank letter
 * and the value. `adding` draws what is to come in a bright colour after the bar (T10-07);
 * `changes` puts ▲/▼ beside the value (T10-08).
 * @see docs/06_ui_ux.md §3.1
 */
export function StatusRows({
  stats,
  adding,
  changes,
  nameOf,
  className = '',
}: {
  stats: readonly StatusRow[];
  adding?: Readonly<Record<string, number>>;
  changes?: Readonly<Record<string, number>>;
  /** The name as shown (a glossary link, say); the plain name by default. */
  nameOf?: (s: StatusRow) => ReactNode;
  className?: string;
}) {
  return (
    <ul className={`status-rows ${className}`.trim()}>
      {stats.map((s) => {
        const add = Math.max(0, Math.min(100 - s.value, adding?.[s.key] ?? 0));
        return (
          <li key={s.key} className={`status-row rank-${s.rank}`}>
            <Icon name={statIcon(s.key)} size={18} />
            <span className="status-name">{nameOf ? nameOf(s) : s.ja}</span>
            <span className="status-bar" aria-hidden="true">
              <span className="status-fill" style={{ width: `${s.value}%` }} />
              {add > 0 && <span className="status-adding" style={{ left: `${s.value}%`, width: `${add}%` }} />}
            </span>
            <RankBadge rank={s.rank} size="lg" />
            <span className="status-value">{s.value}</span>
            {changes?.[s.key] ? <Delta n={changes[s.key]!} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The condition, best first: an arrow turned from up to down and a colour (docs/02 §6.5). */
export const CONDITIONS = ['GREAT', 'GOOD', 'NORMAL', 'POOR', 'AWFUL'] as const;

/**
 * The condition as a round arrow: up (絶好調) … down (絶不調); the colour follows, the name is read out.
 * @see docs/06_ui_ux.md §3.1
 */
export function ConditionIcon({ condition, size = 22, withText = false }: { condition: string; size?: number; withText?: boolean }) {
  const i = Math.max(0, CONDITIONS.indexOf(condition as (typeof CONDITIONS)[number]));
  const name = t(`condition.${condition}` as MessageKey);
  return (
    <span className={`condition condition-${condition}`} title={name}>
      <svg viewBox="0 0 24 24" width={size} height={size} role="img" aria-label={name} focusable="false">
        <circle cx={12} cy={12} r={11} className="condition-disc" />
        <g transform={`rotate(${i * 45} 12 12)`} fill="none" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 18V6M7 11l5-5 5 5" />
        </g>
      </svg>
      {withText && <span className="condition-text">{name}</span>}
    </span>
  );
}

/**
 * A small gauge 0–100 with its number: fatigue (fuller = more tired) or morale (fuller = happier).
 * @see docs/06_ui_ux.md §3.1
 */
export function Gauge({ kind, value }: { kind: 'fatigue' | 'morale'; value: number }) {
  const v = Math.round(Math.max(0, Math.min(100, value)));
  const level = kind === 'fatigue' ? (v >= 70 ? 'bad' : v >= 40 ? 'mid' : 'good') : v < 25 ? 'bad' : v < 50 ? 'mid' : 'good';
  return (
    <span className={`gauge gauge-${kind} gauge-${level}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={t(`status.${kind}`, { n: v })}>
      <span className="gauge-track" aria-hidden="true">
        <span className="gauge-fill" style={{ width: `${v}%` } as CSSProperties} />
      </span>
      <span className="gauge-num" aria-hidden="true">
        {v}
      </span>
    </span>
  );
}

/**
 * 「UP!」 bursting out with a few sparks (the text only when motion is reduced: CSS).
 * Give it a new `key` to play it again.
 * @see docs/06_ui_ux.md §3.1
 */
export function UpBurst({ label }: { label?: string }) {
  // Its sound (T12-02): many at once are one (playSe keeps them apart).
  useEffect(() => playSe('up'), []);
  return (
    <span className="up-burst" role="status">
      <span className="up-burst-text">{label ?? t('status.upBurst')}</span>
      <span className="up-burst-sparks" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} style={{ '--i': i } as CSSProperties} />
        ))}
      </span>
    </span>
  );
}

/**
 * The morale's face (ADR-016, T12-03): five faces from frown to grin, the colour with them
 * (the text is read out; not the colour alone).
 * @see docs/06_ui_ux.md §4.0
 */
export function MoraleFace({ face, size = 40 }: { face: 1 | 2 | 3 | 4 | 5; size?: number }) {
  // The mouth: a curve from down (1) to up (5).
  const bend = (face - 3) * 2.6;
  const label = t(`home.face.${face}` as MessageKey);
  return (
    <svg className={`morale-face face-${face}`} viewBox="0 0 24 24" width={size} height={size} role="img" aria-label={label} focusable="false">
      <title>{label}</title>
      <circle cx={12} cy={12} r={11} className="morale-disc" />
      <circle cx={8.3} cy={9.5} r={1.5} className="morale-eye" />
      <circle cx={15.7} cy={9.5} r={1.5} className="morale-eye" />
      <path d={`M7 15.2 Q12 ${15.2 + bend} 17 15.2`} className="morale-mouth" fill="none" strokeWidth={1.8} strokeLinecap="round" />
    </svg>
  );
}
