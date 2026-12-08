/**
 * 「今日の練習の成果」 (T12-05, T12-13, docs/06 §4.8): a white panel over the dimmed home — a violet
 * band with the day(s) and the unit, the practice level in gold, three numbers (abilities up, rank
 * changes, the squad's stamina) counting up, then the players who rose, four to a page: her face,
 * the name, the biggest rise 「短距離精度 58 → 61 ▲3」 and the rank's change; a rank's rise in a gold
 * row with the UP! stamp. 「全員を見る」 opens the full list (every rise, `WeekGrowth`), 「次へ」 closes.
 * @see docs/06_ui_ux.md §4.8, §3.2
 */
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ClubRef, GrowthUp, PracticeDay } from '../ipc/protocol.ts';
import { KEY_LAYER, useKeyLayer } from '../a11y/keys.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { weekday } from '@etoile/core';
import { PlayerPicture } from '../players/Portrait.tsx';
import { Button } from '../ui/controls.tsx';
import { CountUp } from '../ui/CountUp.tsx';
import { FaceRing, GoldMark, UpStamp } from '../ui/game.tsx';
import { RankBadge } from '../ui/status.tsx';
import { Icon } from '../ui/icons/Icon.tsx';
import { WeekGrowth } from './WeekGrowth.tsx';
import { feel } from '../ui/feel.ts';
import ratingsJson from '../../../../content/ratings.json';


/** The three numbers: attributes that rose, rank changes among them. */
export function resultCounts(ups: readonly GrowthUp[]): { abilities: number; ranks: number } {
  let abilities = 0;
  let ranks = 0;
  for (const u of ups)
    for (const a of u.ups) {
      abilities++;
      if (a.fromRank !== a.toRank) ranks++;
    }
  return { abilities, ranks };
}

/** The band's days: 「火曜日」, 「月・火曜日」. */
const daysWord = (dates: readonly string[]) =>
  t('result.days', { days: [...new Set(dates.map(weekday))].map((w) => t(`day.weekday.${w}` as MessageKey)).join('・') });

/** The rank bands (`content/ratings.json`), the highest first. */
const RANKS: readonly { readonly rank: string; readonly min: number }[] = ratingsJson.ranks;

/**
 * How far a value is into its rank's band (0–1), toward the next rank; 1 at the top rank's.
 * @see docs/06 §4.8 (T19-05: ランクの進みの棒)
 */
export function rankProgress(value: number): number {
  const i = RANKS.findIndex((r) => value >= r.min);
  if (i <= 0) return 1;
  const lo = RANKS[i]!.min;
  const hi = RANKS[i - 1]!.min;
  return Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
}

/** The abilities shown on a row: the rank ups first, then the biggest rises (at most two). */
export const shownUps = (u: GrowthUp) =>
  [...u.ups].sort((a, b) => Number(b.fromRank !== b.toRank) - Number(a.fromRank !== a.toRank) || b.to - b.from - (a.to - a.from)).slice(0, 2);

function Row({ u, club }: { u: GrowthUp; club: Pick<ClubRef, 'colors'> }) {
  const rose = u.ups.some((a) => a.fromRank !== a.toRank);
  const shown = shownUps(u);
  return (
    <li className={`result-row${rose ? ' rank-up' : ''}`}>
      <FaceRing size={44}>
        <PlayerPicture p={u} slot="ICON" club={club} size={40} label={u.name} />
      </FaceRing>
      <span className="result-body">
        <span className="result-name">{u.name}</span>
        {/* Each ability that rose: its rise as an integer and the rank's progress bar (T19-05). */}
        {shown.map((a) => (
          <span key={a.key} className={`result-stat${a.fromRank !== a.toRank ? ' rank-changed' : ''}`} aria-label={t('result.statLabel', { attr: t(`attr.${a.key}` as MessageKey), from: a.from, to: a.to, rank: a.toRank })}>
            <span className="result-attr">{t(`attr.${a.key}` as MessageKey)}</span>
            <span className="ds-up-mark ds-num">▲{a.to - a.from}</span>
            <RankBadge rank={a.toRank} />
            <span className="result-rank-bar" aria-hidden="true">
              <span style={{ width: `${Math.round(rankProgress(a.to) * 100)}%` }} />
            </span>
          </span>
        ))}
        {u.ups.length > shown.length && <span className="result-more">{t('growth.moreAttrs', { n: u.ups.length - shown.length })}</span>}
      </span>
      {rose && (
        <span className="result-stamp" aria-hidden="true">
          <UpStamp />
        </span>
      )}
    </li>
  );
}

export function PracticeResult({
  ups,
  day,
  club,
  onClose,
}: {
  ups: readonly GrowthUp[];
  day?: PracticeDay;
  club: Pick<ClubRef, 'colors'>;
  onClose: () => void;
}) {
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const title = useId();
  // T12-18: every player; the panel scrolls (no pages).
  const shown = ups;
  const { abilities, ranks } = resultCounts(ups);
  useKeyLayer(KEY_LAYER.modal, (e) => {
    if (all) return 'pass';
    if (e.key === 'Escape') {
      onClose();
      return 'taken';
    }
    return 'pass';
  });
  // A rank up is the medium tier (feel.json `rank_up`, T19-05): felt once as the panel opens.
  useEffect(() => {
    if (ranks > 0) feel('rank_up');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  if (all) return <WeekGrowth day ups={ups} club={club} onClose={() => setAll(false)} />;
  return createPortal(
    <>
      <div className="result-dim" onClick={onClose} />
      <div ref={box} className="practice-result" role="dialog" aria-modal="true" aria-labelledby={title} tabIndex={-1}>
        <header className="result-band">
          <h2 id={title}>
            {day ? (
              <>
                <span className="result-days">{daysWord(day.dates)}</span>
                <span className="result-unit">{t(`practice.unit.${day.unit}` as MessageKey)}</span>
              </>
            ) : (
              t('growth.dayHeading', { n: ups.length })
            )}
          </h2>
          {day?.tailwind && day.tailwind.ups > 0 && (
            <span className="result-tailwind" aria-label={t('result.tailwindLabel', { pct: Math.round(day.tailwind.pct), n: day.tailwind.ups })}>
              <Icon name="sparkle" size={14} />
              {t('practice.tailwindUps', { n: day.tailwind.ups })}
            </span>
          )}
          {day && day.unit !== 'REST' && (
            <GoldMark className="result-level">
              {day.levelTo > day.levelFrom
                ? t('result.levelUp', { from: day.levelFrom, to: day.levelTo })
                : t('result.level', { n: day.levelTo })}
            </GoldMark>
          )}
        </header>
        <dl className="result-nums">
          <div>
            <dt>{t('result.abilities')}</dt>
            <dd className="ds-num" aria-label={String(abilities)}>
              <CountUp to={abilities} />
            </dd>
          </div>
          <div>
            <dt>{t('result.ranks')}</dt>
            <dd className="ds-num" aria-label={String(ranks)}>
              <CountUp to={ranks} />
            </dd>
          </div>
          {day && (
            <div>
              <dt>{t('result.stamina')}</dt>
              <dd className="ds-num" aria-label={String(day.stamina)}>
                <CountUp to={day.stamina} />
              </dd>
            </div>
          )}
        </dl>
        <ol className="result-list">
          {shown.map((u) => (
            <Row key={u.playerId} u={u} club={club} />
          ))}
        </ol>
        <footer className="result-foot">
          <Button variant="secondary" onClick={() => setAll(true)}>
            {t('result.all')}
          </Button>
          <Button variant="primary" chevron onClick={onClose}>
            {t('result.next')}
          </Button>
        </footer>
      </div>
    </>,
    document.body,
  );
}
