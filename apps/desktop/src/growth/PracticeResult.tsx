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
import { Button, PageNav } from '../ui/controls.tsx';
import { CountUp } from '../ui/CountUp.tsx';
import { FaceRing, GoldMark, UpStamp } from '../ui/game.tsx';
import { RankBadge } from '../ui/status.tsx';
import { WeekGrowth } from './WeekGrowth.tsx';

/** The players on one page (four fit the iPhone SE without scrolling, ADR-015). */
export const PER_PAGE = 4;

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

function Row({ u, club }: { u: GrowthUp; club: Pick<ClubRef, 'colors'> }) {
  const top = u.ups[0]!;
  const rose = u.ups.some((a) => a.fromRank !== a.toRank);
  const rank = u.ups.find((a) => a.fromRank !== a.toRank) ?? top;
  return (
    <li className={`result-row${rose ? ' rank-up' : ''}`}>
      <FaceRing size={44}>
        <PlayerPicture p={u} slot="ICON" club={club} size={40} label={u.name} />
      </FaceRing>
      <span className="result-body">
        <span className="result-name">{u.name}</span>
        <span className="result-stat">
          {t(`attr.${top.key}` as MessageKey)}{' '}
          <span className="ds-num">
            {top.from} → {top.to}
          </span>{' '}
          <span className="ds-up-mark ds-num">▲{top.to - top.from}</span>
          {u.ups.length > 1 && <span className="result-more">{t('growth.moreAttrs', { n: u.ups.length - 1 })}</span>}
        </span>
      </span>
      <span className="result-rank" aria-label={t('result.rank', { from: rank.fromRank, to: rank.toRank })}>
        {rank.fromRank !== rank.toRank && (
          <>
            <RankBadge rank={rank.fromRank} />
            <span aria-hidden="true">→</span>
          </>
        )}
        <RankBadge rank={rank.toRank} />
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
  const [page, setPage] = useState(0);
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const title = useId();
  const pages = Math.max(1, Math.ceil(ups.length / PER_PAGE));
  const shown = ups.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  const rest = ups.length - shown.length;
  const { abilities, ranks } = resultCounts(ups);
  useKeyLayer(KEY_LAYER.modal, (e) => {
    if (all) return 'pass';
    if (e.key === 'Escape') {
      onClose();
      return 'taken';
    }
    return 'pass';
  });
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
        {pages > 1 && (
          <div className="result-pager">
            <span className="result-rest">{t('result.rest', { n: rest })}</span>
            <PageNav page={page} pages={pages} onPage={setPage} />
          </div>
        )}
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
