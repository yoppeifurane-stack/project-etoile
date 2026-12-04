/**
 * The day's bar (T6-03, docs/02 §16): the date, day or night, what the day is for, the action of a
 * night or a day off, a day on, and 「次の予定へ」. The stage (T6-05) takes it over.
 * @see docs/02_gdd.md §16.2, §16.3
 */
import { DAY_ACTIONS, type DayAction } from '@etoile/core';
import type { CalendarData } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';

/** 'YYYY-MM-DD' → 「M月D日（曜）」. */
export function dayLabel(date: string, weekday: number): string {
  const [, m, d] = date.split('-');
  return t('day.date', { m: Number(m), d: Number(d), w: t(`day.weekday.${weekday}` as MessageKey) });
}

export function DayBar({
  data,
  busy,
  onAdvance,
  onNextStop,
}: {
  data: CalendarData;
  busy: boolean;
  onAdvance: (action?: DayAction) => void;
  onNextStop: () => void;
}) {
  return (
    <section className="day-bar" aria-label={t('day.heading')}>
      <p>
        <strong>{dayLabel(data.date, data.weekday)}</strong> {t(`day.slot.${data.slot}`)}　{t(`day.kind.${data.kind}`)}　
        {t('day.sky', { weather: t(`day.weather.${data.weather}`), temp: data.temperature })}
        {data.game?.today && !data.game.played ? `　${t('day.gameToday', { team: data.game.opponent })}` : ''}
        {data.preseason
          ? `　${t('day.preseason', { team: data.preseason.opponent, us: data.preseason.userScore, them: data.preseason.opponentScore })}`
          : ''}
      </p>
      {data.actionSlot && (
        <div className="actions" role="group" aria-label={t('day.actions')}>
          {DAY_ACTIONS.map((a) => (
            <button key={a} type="button" disabled={busy} onClick={() => onAdvance(a)}>
              {t(`day.action.${a}`)}
            </button>
          ))}
        </div>
      )}
      <div className="actions">
        {!data.actionSlot && (
          <button type="button" disabled={busy} onClick={() => onAdvance()}>
            {t('day.next')}
          </button>
        )}
        <button type="button" disabled={busy} onClick={onNextStop}>
          {t('day.nextStop')}
        </button>
      </div>
    </section>
  );
}
