/**
 * The dashboard, provisional (docs/06 §4.1, T3-04): next match with the strength comparison,
 * things to do, team state, news, the division table and this week's learning. Injuries,
 * morale, news and learning fill in with the week loop (Phase 4) and learning (Phase 5).
 * @see docs/06_ui_ux.md §4.1
 */
import { useState } from 'react';
import type { DashboardData } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { formatRecord, formatTurn } from '../i18n/format.ts';
import { nextTurn } from '@etoile/core';

const tk = (k: string, v?: Readonly<Record<string, string | number>>) => t(k as MessageKey, v);

const TODO: readonly MessageKey[] = ['dash.todo.depth', 'dash.todo.plan', 'dash.todo.playbook'];

export function Dashboard({
  data,
  onWatch,
  onAdvance,
  busy = false,
}: {
  data: DashboardData;
  /** Watches the next game (T3-09c). */
  onWatch?: () => void;
  /** 「次の週へ」, or with `auto` the user's game simulated too (T4-01). */
  onAdvance?: (auto: boolean) => void;
  busy?: boolean;
}) {
  const [done, setDone] = useState<ReadonlySet<MessageKey>>(new Set());
  const n = data.nextMatch;
  return (
    <div className="dashboard">
      <section className="card" aria-label={t('dash.next')}>
        <h3>{t('dash.next')}</h3>
        {n ? (
          <>
            <p className="big">
              {t('dash.nextLine', {
                turn: formatTurn(n.turnCode),
                venue: t(n.venue === 'HOME' ? 'dash.home' : 'dash.away'),
                opponent: n.opponent.name,
              })}{' '}
              {t(n.venue === 'HOME' ? 'dash.venueHome' : 'dash.venueAway')}
            </p>
            <p>
              {t('dash.tsi', { mine: data.user.tsi.toFixed(1), theirs: n.opponent.tsi.toFixed(1) })}
              {'　'}
              {t('dash.winPct', { pct: n.winPct })}
            </p>
            {onWatch && n.thisTurn && (
              <button type="button" className="primary" disabled={busy} onClick={onWatch}>
                {t('dash.watch')}
              </button>
            )}
            {onAdvance && n.thisTurn && (
              <button type="button" disabled={busy} onClick={() => onAdvance(true)}>
                {t('dash.autoPlay')}
              </button>
            )}
          </>
        ) : (
          <p>{t('dash.noNext')}</p>
        )}
        {onAdvance && data.canAdvance && (
          <p>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => onAdvance(false)}
            >
              {t('dash.advance', { turn: formatTurn(nextTurn(data.turnCode).code) })}
            </button>
          </p>
        )}
      </section>
      {data.awards.length > 0 && (
        <section className="card" aria-label={t('dash.awards')}>
          <h3>{t('dash.awards')}</h3>
          <ul className="plain">
            {data.awards.map((a) => (
              <li key={`${a.type}-${a.week ?? 0}-${a.rank}`}>
                {a.week !== undefined
                  ? t('dash.awardWeek', { week: a.week, award: tk(`award.${a.type}`) })
                  : t('dash.awardYear', { year: a.year, award: tk(`award.${a.type}`) })}
                ：{a.playerName ? `${a.playerName}（${a.position}・${a.team}）` : a.team}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="card" aria-label={t('dash.todo')}>
        <h3>{t('dash.todo')}</h3>
        <ul className="todo">
          {TODO.map((k) => (
            <li key={k}>
              <label>
                <input
                  type="checkbox"
                  checked={done.has(k)}
                  onChange={() =>
                    setDone((s) => {
                      const x = new Set(s);
                      if (x.has(k)) x.delete(k);
                      else x.add(k);
                      return x;
                    })
                  }
                />{' '}
                {t(k)}
              </label>
            </li>
          ))}
        </ul>
      </section>
      <section className="card" aria-label={t('dash.team')}>
        <h3>{t('dash.team')}</h3>
        <p>{t('dash.teamTsi', { tsi: data.user.tsi.toFixed(1) })}</p>
        <p>{t('dash.teamPlayers', { n: data.user.players })}</p>
        <p className="help">{t('dash.teamLater')}</p>
      </section>
      <section className="card" aria-label={t('dash.news')}>
        <h3>{t('dash.news')}</h3>
        {data.news.length === 0 ? (
          <p className="help">{t('dash.newsEmpty')}</p>
        ) : (
          <ul className="news">
            {data.news.map((n) => (
              <li key={n.id} className={n.user ? 'mine' : undefined}>
                {n.kind === 'EXPANSION'
                  ? t(n.picks > 0 ? 'dash.newsExpansion' : 'dash.newsExpansionYoung', { departed: n.departed, club: n.club.name, n: n.picks })
                  : n.kind === 'BAILOUT'
                  ? t('dash.newsBailout', { turn: formatTurn(n.turnCode), club: n.club.name, amount: n.amount.toFixed(1) })
                  : t('dash.newsTrade', {
                      turn: formatTurn(n.turnCode),
                      a: n.a.name,
                      b: n.b.name,
                      aGave: n.aGave.join('、'),
                      bGave: n.bGave.join('、'),
                    })}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section
        className="card"
        aria-label={t('dash.standings', { division: data.user.divisionName })}
      >
        <h3>{t('dash.standings', { division: data.user.divisionName })}</h3>
        <table className="standings">
          <thead>
            <tr>
              <th />
              <th>{t('dash.col.team')}</th>
              <th>{t('dash.col.record')}</th>
              <th>{t('dash.col.pf')}</th>
              <th>{t('dash.col.pa')}</th>
            </tr>
          </thead>
          <tbody>
            {data.division.map((r) => (
              <tr key={r.abbr} className={r.user ? 'mine' : ''}>
                <td>{r.place}</td>
                <td>
                  <span className="swatch" style={{ background: r.colors.primary }} /> {r.name}
                </td>
                <td>{formatRecord(r.wins, r.losses, r.ties)}</td>
                <td>{r.pointsFor}</td>
                <td>{r.pointsAgainst}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card" aria-label={t('dash.learning')}>
        <h3>{t('dash.learning')}</h3>
        <p className="help">{t('dash.learningLater')}</p>
      </section>
    </div>
  );
}
