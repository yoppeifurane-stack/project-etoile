/**
 * The game's shared parts of the design rules (T12-12, docs/06 「デザインの決まり」): the week badge,
 * the stamina gauge, the morale badge, the week's plan, the status row, the name tag, the speech
 * bubble and its choices, the face ring, the gold mark, the UP! stamp and the rarity frame.
 * @see docs/06_ui_ux.md 「デザインの決まり」
 */
import { tapProps } from './feel.ts';
import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { t, type MessageKey } from '../i18n/index.ts';
import { playSe } from '../stage/audio.ts';
import { Icon, type IconName } from './icons/Icon.tsx';
import { RankBadge } from './status.tsx';

/** The week badge: a violet rounded square with 「第／12／週」 (or a short word for the off weeks). */
export function WeekBadge({ week, word }: { week?: number; word?: string }) {
  return (
    <span className="ds-week" role="img" aria-label={week !== undefined ? t('ds.week.aria', { n: week }) : (word ?? '')}>
      {week !== undefined ? (
        <>
          <span className="ds-week-small" aria-hidden="true">
            {t('ds.week.pre')}
          </span>
          <span className="ds-week-num ds-num" aria-hidden="true">
            {week}
          </span>
          <span className="ds-week-small" aria-hidden="true">
            {t('ds.week.post')}
          </span>
        </>
      ) : (
        <span className="ds-week-word" aria-hidden="true">
          {word}
        </span>
      )}
    </span>
  );
}

/** The stamina gauge: ten steps, green → yellow-green → yellow, the empty ones #E7E1F0; the number on the right. */
export function StaminaGauge({ value, label }: { value: number; label?: string }) {
  const v = Math.round(Math.max(0, Math.min(100, value)));
  const on = Math.round(v / 10);
  const tone = v >= 60 ? 'high' : v >= 30 ? 'mid' : 'low';
  return (
    <span className={`ds-stamina tone-${tone}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={label ?? t('ds.stamina', { n: v })}>
      <span className="ds-stamina-word" aria-hidden="true">
        {t('ds.staminaWord')}
      </span>
      <span className="ds-stamina-steps" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className={i < on ? 'on' : ''} />
        ))}
      </span>
      <span className="ds-stamina-num ds-num" aria-hidden="true">
        {v}
      </span>
    </span>
  );
}

/**
 * The stamina and the morale in words, for the home's header (T25-01): 「体力 100 好調」. The same
 * value (100 − the fatigue) and the same morale's step as the gauge and the badge.
 * @see docs/06 §4.0 (T25-01 の1)
 */
export function StaminaWords({ value, level }: { value: number; level: 1 | 2 | 3 | 4 | 5 }) {
  const v = Math.round(Math.max(0, Math.min(100, value)));
  const tone = v >= 60 ? 'high' : v >= 30 ? 'mid' : 'low';
  return (
    <>
      <span className={`ds-stamina-words tone-${tone}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={t('ds.stamina', { n: v })}>
        {t('ds.stamina', { n: v })}
      </span>
      <span className={`ds-morale level-${level}`}>{t(`ds.morale.${level}` as MessageKey)}</span>
    </>
  );
}

const MORALE_FACE: Readonly<Record<number, IconName>> = { 1: 'frown', 2: 'frown', 3: 'meh', 4: 'smile', 5: 'smile' };

/** The morale badge: a face and its word (「好調」…) on a pale ground of its colour. */
export function MoraleBadge({ level }: { level: 1 | 2 | 3 | 4 | 5 }) {
  return (
    <span className={`ds-morale level-${level}`}>
      <Icon name={MORALE_FACE[level]!} size={20} />
      <span>{t(`ds.morale.${level}` as MessageKey)}</span>
    </span>
  );
}

export interface PlanDay {
  /** The day's short name (月…日). */
  readonly label: string;
  readonly kind: 'practice' | 'game' | 'off';
  readonly today?: boolean;
}

/**
 * The week's plan: seven small tags; today violet, practice days violet letters, the game day a gold
 * rim. `compact` (the home's header, T25-01): one line 28 px high, the day and its kind side by side
 * (the kind's word left out on a narrow phone, its colour still told).
 * @see docs/06 「デザインの決まり」, §4.0
 */
export function WeekStrip({ days, label, compact = false }: { days: readonly PlanDay[]; label?: string; compact?: boolean }) {
  return (
    <ol className={`ds-weekstrip${compact ? ' compact' : ''}`} aria-label={label ?? t('ds.plan')}>
      {days.map((d, i) => (
        <li key={i} className={`kind-${d.kind}${d.today ? ' today' : ''}`} aria-current={d.today ? 'date' : undefined}>
          <span className="ds-day">{d.label}</span>
          <span className="ds-day-kind">{t(`ds.day.${d.kind}` as MessageKey)}</span>
        </li>
      ))}
    </ol>
  );
}

/** The status row: the label, a bar in the rank's colour, the rank badge, the number. */
export function StatRow({ label, value, rank, max = 100, icon, delta }: { label: string; value: number; rank: string; max?: number; icon?: IconName; delta?: number }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={`ds-statrow rank-${rank}`}>
      <span className="ds-statrow-label">
        {icon && <Icon name={icon} size={18} />}
        {label}
      </span>
      <span className="ds-statrow-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` } as CSSProperties} />
      </span>
      <RankBadge rank={rank} />
      <span className="ds-statrow-num ds-num">
        {value}
        {delta !== undefined && delta > 0 && <span className="ds-up-mark">▲{delta}</span>}
      </span>
    </div>
  );
}

/** The name tag: a violet tag with the white name, and 「QB #12」 in gold beside it. */
export function NameTag({ name, position, jersey, className = '' }: { name: string; position?: string; jersey?: number; className?: string }) {
  return (
    <span className={`ds-nametag ${className}`.trim()}>
      <span className="ds-nametag-name">{name}</span>
      {(position || jersey !== undefined) && (
        <span className="ds-nametag-pos ds-num">
          {position}
          {jersey !== undefined && ` #${jersey}`}
        </span>
      )}
    </span>
  );
}

/** The speech bubble: white (96 %), the rim, the violet name tag top left and the violet ▼ bottom right. */
export function SpeechBubble({ name, children, more = true, className = '' }: { name?: string; children: ReactNode; more?: boolean; className?: string }) {
  return (
    <div className={`ds-bubble ${className}`.trim()}>
      {name && <span className="ds-bubble-name">{name}</span>}
      <div className="ds-bubble-text">{children}</div>
      {more && (
        <span className="ds-bubble-more" aria-hidden="true">
          ▼
        </span>
      )}
    </div>
  );
}

export type Effect = { readonly kind: 'bond' | 'stamina' | 'skill' | 'morale' | 'money'; readonly text: string };

const EFFECT_ICON: Readonly<Record<Effect['kind'], IconName>> = { bond: 'heart', stamina: 'bolt', skill: 'up', morale: 'smile', money: 'coin' };

/** A choice under the bubble: a big white button, its effect marks on the right. */
export function ChoiceButton({ children, effects = [], onClick, disabled }: { children: ReactNode; effects?: readonly Effect[]; onClick?: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="ds-choice" disabled={disabled} {...tapProps({ onClick, disabled })}>
      <span className="ds-choice-text">{children}</span>
      {effects.length > 0 && (
        <span className="ds-choice-effects">
          {effects.map((e, i) => (
            <span key={i} className={`ds-effect kind-${e.kind}`}>
              <Icon name={EFFECT_ICON[e.kind]} size={16} />
              {e.text}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

/** The face ring: gold for the main characters, #DCD0EE for the others. */
export function FaceRing({ main = false, size = 48, children, className = '' }: { main?: boolean; size?: number; children: ReactNode; className?: string }) {
  return (
    <span className={`ds-face ${main ? 'main' : ''} ${className}`.trim()} style={{ '--face': `${size}px` } as CSSProperties}>
      {children}
    </span>
  );
}

/** The gold mark: 「重点」「主要キャラ・潜在 S」「ランクアップ」. */
export function GoldMark({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`ds-goldmark ${className}`.trim()}>{children}</span>;
}

/** The UP! stamp: a red gradient, white Baloo 2, a little tilted; it bounces (not with fewer moves). */
export function UpStamp({ label, sound = false }: { label?: string; sound?: boolean }) {
  useEffect(() => {
    if (sound) playSe('up');
  }, [sound]);
  return <span className="ds-upstamp ds-num">{label ?? t('status.upBurst')}</span>;
}

/** The rarity frame: R silver, SR gold, SSR rainbow with a gold glow; a halo when chosen. */
export function RarityFrame({ rarity, selected = false, children, className = '' }: { rarity: 'R' | 'SR' | 'SSR'; selected?: boolean; children: ReactNode; className?: string }) {
  return <div className={`ds-rarity rarity-${rarity}${selected ? ' selected' : ''} ${className}`.trim()}>{children}</div>;
}

/** The rarity tag: 「SSR」 in its colours. */
export function RarityTag({ rarity }: { rarity: 'R' | 'SR' | 'SSR' }) {
  return <span className={`ds-raritytag rarity-${rarity} ds-num`}>{rarity}</span>;
}
