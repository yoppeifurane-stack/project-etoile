/**
 * The user's schedule with the results (docs/06 §4.9 日程; T3-10). A played game opens its
 * result. The league's full week-by-week schedule comes with the league screens (Phase 4).
 * Row cards in a white panel (T12-16, docs/06 §3.2): the week, the opponent, the result as a chip.
 * @see docs/06_ui_ux.md §4.9, §3.2
 */
import type { ScheduleData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { formatTurn } from '../i18n/format.ts';
import { Button } from '../ui/controls.tsx';

/** @see docs/06_ui_ux.md §4.9 */
export function Schedule({
  data,
  onOpen,
}: {
  data: ScheduleData;
  onOpen: (matchId: number) => void;
}) {
  return (
    <section className="schedule lg-screen" aria-label={t('schedule.heading')}>
      <h2>{t('schedule.heading')}</h2>
      <div className="card lg-panel">
        <ul className="ds-rowcards" aria-label={t('schedule.heading')}>
          {data.games.map((g) => {
            const res = g.score ? (g.score.own > g.score.opp ? 'win' : g.score.own < g.score.opp ? 'loss' : 'tie') : null;
            return (
              <li key={g.id} className={`ds-rowcard lg-row sched-row${res ? ` sched-${res}` : ''}`}>
                <span className="sched-turn ds-num">{formatTurn(g.turnCode)}</span>
                <span className="ds-rowcard-main">
                  <span className="lg-name">
                    {t(g.venue === 'HOME' ? 'schedule.home' : 'schedule.away', { team: g.opponent.name })}
                  </span>
                </span>
                <span className={`ds-chip-static ds-num sched-result${res ? ` ${res}` : ''}`}>
                  {g.score && res ? t(`schedule.${res}`, g.score) : t('schedule.scheduled')}
                </span>
                {g.score && (
                  <Button variant="secondary" className="sched-open" onClick={() => onOpen(g.id)}>
                    {t('schedule.open')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
