/**
 * The user's schedule with the results (docs/06 §4.9 日程; T3-10). A played game opens its
 * result. The league's full week-by-week schedule comes with the league screens (Phase 4).
 * @see docs/06_ui_ux.md §4.9
 */
import type { ScheduleData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { formatTurn } from '../i18n/format.ts';

export function Schedule({
  data,
  onOpen,
}: {
  data: ScheduleData;
  onOpen: (matchId: number) => void;
}) {
  return (
    <section className="schedule" aria-label={t('schedule.heading')}>
      <h2>{t('schedule.heading')}</h2>
      <table>
        <thead>
          <tr>
            <th>{t('schedule.col.turn')}</th>
            <th>{t('schedule.col.opponent')}</th>
            <th>{t('schedule.col.result')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.games.map((g) => (
            <tr key={g.id}>
              <td>{formatTurn(g.turnCode)}</td>
              <td>
                {t(g.venue === 'HOME' ? 'schedule.home' : 'schedule.away', {
                  team: g.opponent.name,
                })}
              </td>
              <td>
                {g.score
                  ? t(
                      g.score.own > g.score.opp
                        ? 'schedule.win'
                        : g.score.own < g.score.opp
                          ? 'schedule.loss'
                          : 'schedule.tie',
                      g.score,
                    )
                  : t('schedule.scheduled')}
              </td>
              <td>
                {g.score && (
                  <button type="button" onClick={() => onOpen(g.id)}>
                    {t('schedule.open')}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
