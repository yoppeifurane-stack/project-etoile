/**
 * The ceremonies of the four tiers (ADR-024 rule 4, docs/06 §3.3, T18-01). The moment's tier comes
 * from `content/ui/feel.json`, never from the screen:
 * - SMALL: a 「＋n」 rising by the number and gone (0.6 s); nothing stops.
 * - MEDIUM: a band at the top counting before → after (1.2 s); nothing stops.
 * - BIG: the screen darkened, light, the count and confetti; a tap closes it.
 * - UNLOCK: the picture on the whole screen (a slow zoom, the light running); a tap closes it.
 * Every one can be tapped away. 「動きを減らす」: the last value, no confetti, zoom or light.
 * The moment's sound and haptic are felt once when it shows (`feel`).
 * @see docs/06_ui_ux.md §3.3
 */
import { useEffect, useRef, type ReactNode } from 'react';
import type { FeelEvent } from '@etoile/content';
import { t } from '../i18n/index.ts';
import { countUpMs, feel, feelTier } from './feel.ts';
import { CountUp } from './CountUp.tsx';
import { Confetti, MOTION_CLASS, reducedMotion } from './motion/index.tsx';

/** How long the self-closing tiers stay after their count (ms). */
export const CEREMONY_HOLD_MS = 800;

export interface CeremonyProps {
  readonly event: FeelEvent;
  /** The words (a title: 「ランクアップ」, 「第2章」). */
  readonly title?: ReactNode;
  /** The count, before → after (SMALL shows 「＋(to − from)」). */
  readonly from?: number;
  readonly to?: number;
  /** The picture of an UNLOCK (a url). */
  readonly art?: string;
  readonly artAlt?: string;
  /** The words after the count of an UNLOCK (「ほか n 枚」: the rest of the pictures taken in at once). */
  readonly unit?: ReactNode;
  /** Felt already by the screen (no second sound). */
  readonly silent?: boolean;
  readonly onClose: () => void;
}

/** A moment's ceremony, shown by its tier. @see docs/06 §3.3 */
export function Ceremony({ event, title, from = 0, to, art, artAlt = '', unit, silent = false, onClose }: CeremonyProps) {
  const tier = feelTier(event);
  const still = reducedMotion();
  const felt = useRef(false);
  useEffect(() => {
    if (!felt.current && !silent) feel(event);
    felt.current = true;
  }, [event, silent]);
  // SMALL and MEDIUM close by themselves (they never stop the play); BIG and UNLOCK wait for a tap.
  useEffect(() => {
    if (tier !== 'SMALL' && tier !== 'MEDIUM') return;
    const id = setTimeout(onClose, (still ? 0 : countUpMs(tier)) + CEREMONY_HOLD_MS);
    return () => clearTimeout(id);
  }, [tier, still, onClose]);
  const count = to !== undefined && <CountUp from={from} to={to} tier={tier} />;
  if (tier === 'SMALL')
    return (
      <span className="ceremony ceremony-small" data-tier="SMALL" aria-hidden="true" onClick={onClose}>
        ＋{to !== undefined ? to - from : ''}
      </span>
    );
  if (tier === 'MEDIUM')
    return (
      <button type="button" className="ceremony ceremony-medium" data-tier="MEDIUM" role="status" onClick={onClose}>
        {title && <span className="ceremony-title">{title}</span>}
        {to !== undefined && (
          <span className="ceremony-count">
            {from} → {count}
          </span>
        )}
      </button>
    );
  if (tier === 'BIG')
    return (
      <div className="ceremony ceremony-big" data-tier="BIG" role="dialog" aria-modal="true" aria-label={t('ceremony.close')} onClick={onClose}>
        {!still && <div className={`ceremony-light ${MOTION_CLASS.shine}`} aria-hidden="true" />}
        {title && <p className="ceremony-title">{title}</p>}
        {count && <p className="ceremony-count big-num">{count}</p>}
        <Confetti bubbles={false} />
        <p className="ceremony-tap">{t('ceremony.tap')}</p>
      </div>
    );
  return (
    <div className="ceremony ceremony-unlock" data-tier="UNLOCK" role="dialog" aria-modal="true" aria-label={t('ceremony.close')} onClick={onClose}>
      {art && <img className={`ceremony-art${still ? '' : ` ${MOTION_CLASS.zoom}`}`} src={art} alt={artAlt} draggable={false} />}
      {!still && <div className={`ceremony-light ${MOTION_CLASS.shine}`} aria-hidden="true" />}
      {title && <p className="ceremony-title">{title}</p>}
      {count && (
        <p className="ceremony-more">
          <span className="big-num">{count}</span>
          {unit}
        </p>
      )}
      <p className="ceremony-tap">{t('ceremony.tap')}</p>
    </div>
  );
}
