/**
 * The dashboard, provisional (docs/06 §4.1, T3-04): next match with the strength comparison,
 * things to do, team state, news, the division table and this week's learning. Injuries,
 * morale, news and learning fill in with the week loop (Phase 4) and learning (Phase 5).
 * On the shared parts of the design rules (T12-16, docs/06 §3.2): buttons, toggles for the things
 * to do, row cards for the lists and the division table.
 * @see docs/06_ui_ux.md §4.1, §3.2
 */
import { useState, type ReactNode } from 'react';
import { Button, Toggle } from '../ui/controls.tsx';
import type { DashboardData, HomeTeam, NewsItem } from '../ipc/protocol.ts';
import { RankBadge } from '../ui/status.tsx';
import { t, type MessageKey } from '../i18n/index.ts';
import { formatRecord, formatTurn } from '../i18n/format.ts';
import { nextTurn } from '@etoile/core';

const tk = (k: string, v?: Readonly<Record<string, string | number>>) => t(k as MessageKey, v);

const TODO: readonly MessageKey[] = ['dash.todo.depth', 'dash.todo.plan', 'dash.todo.playbook'];

/** A labelled number in a row card. */
function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="lg-item">
      <span className="lg-item-label">{label}</span> <b className="ds-num">{children}</b>
    </span>
  );
}

/** @see docs/06_ui_ux.md §4.1 */
export function Dashboard({
  data,
  onWatch,
  onAdvance,
  busy = false,
  ranks,
}: {
  data: DashboardData;
  /** Watches the next game (T3-09c). */
  onWatch?: () => void;
  /** 「次の週へ」, or with `auto` the user's game simulated too (T4-01). */
  onAdvance?: (auto: boolean) => void;
  busy?: boolean;
  /** The team's five ranks (T12-17: off the home, shown here). */
  ranks?: HomeTeam['ranks'] | undefined;
}) {
  const [done, setDone] = useState<ReadonlySet<MessageKey>>(new Set());
  const n = data.nextMatch;
  return (
    <div className="dashboard lg-screen">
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
              {t('dash.tsi', { mine: Math.round(data.user.tsi), theirs: Math.round(n.opponent.tsi) })}
              {'　'}
              {t('dash.winPct', { pct: n.winPct })}
            </p>
            {(onWatch || onAdvance) && n.thisTurn && (
              <p className="dash-actions">
                {onWatch && (
                  <Button variant="primary" disabled={busy} onClick={onWatch}>
                    {t('dash.watch')}
                  </Button>
                )}
                {onAdvance && (
                  <Button variant="secondary" disabled={busy} onClick={() => onAdvance(true)}>
                    {t('dash.autoPlay')}
                  </Button>
                )}
              </p>
            )}
          </>
        ) : (
          <p>{t('dash.noNext')}</p>
        )}
        {onAdvance && data.canAdvance && (
          <p className="dash-actions">
            <Button variant="primary" chevron disabled={busy} onClick={() => onAdvance(false)}>
              {t('dash.advance', { turn: formatTurn(nextTurn(data.turnCode).code) })}
            </Button>
          </p>
        )}
      </section>
      {data.awards.length > 0 && (
        <section className="card" aria-label={t('dash.awards')}>
          <h3>{t('dash.awards')}</h3>
          <ul className="ds-rowcards" aria-label={t('dash.awards')}>
            {data.awards.map((a) => (
              <li key={`${a.type}-${a.week ?? 0}-${a.rank}`} className="ds-rowcard lg-row">
                <span className="ds-rowcard-main">
                  <span className="lg-name">{a.playerName ? `${a.playerName}（${a.position}・${a.team}）` : a.team}</span>
                </span>
                <span className="ds-chip-static">
                  {a.week !== undefined
                    ? t('dash.awardWeek', { week: a.week, award: tk(`award.${a.type}`) })
                    : t('dash.awardYear', { year: a.year, award: tk(`award.${a.type}`) })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="card" aria-label={t('dash.todo')}>
        <h3>{t('dash.todo')}</h3>
        <ul className="todo dash-todo">
          {TODO.map((k) => (
            <li key={k}>
              <Toggle
                label={t(k)}
                checked={done.has(k)}
                onChange={() =>
                  setDone((s) => {
                    const x = new Set(s);
                    if (x.has(k)) x.delete(k);
                    else x.add(k);
                    return x;
                  })
                }
              />
            </li>
          ))}
        </ul>
      </section>
      <section className="card" aria-label={t('dash.team')}>
        <h3>{t('dash.team')}</h3>
        <p>{t('dash.teamTsi', { tsi: Math.round(data.user.tsi) })}</p>
        <p>{t('dash.teamPlayers', { n: data.user.players })}</p>
        {ranks && ranks.length > 0 && (
          <ul className="ds-rowcards dash-ranks" aria-label={t('dash.ranks')}>
            {ranks.map((r) => (
              <li key={r.key} className="ds-rowcard lg-row" aria-label={t('home.rankOf', { name: tk(`home.rank.${r.key}`), rank: r.rank, value: r.value })}>
                <span className="ds-rowcard-main" aria-hidden="true">
                  <span className="lg-name">{tk(`home.rank.${r.key}`)}</span>
                </span>
                <span aria-hidden="true">
                  <RankBadge rank={r.rank} /> <b className="ds-num">{r.value}</b>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="help">{t('dash.teamLater')}</p>
      </section>
      <section className="card" aria-label={t('dash.news')}>
        <h3>{t('dash.news')}</h3>
        {data.news.length === 0 ? (
          <p className="help">{t('dash.newsEmpty')}</p>
        ) : (
          <ul className="news ds-rowcards" aria-label={t('dash.news')}>
            {data.news.map((n) => (
              <li key={n.id} className={`ds-rowcard lg-row lg-news${n.user ? ' mine' : ''}`}>
                {n.kind === 'EXPANSION'
                  ? t(`dash.newsExpansion${n.picks > 0 ? '' : 'Young'}${n.firstInEurope ? 'Europe' : ''}`, { departed: n.departed, club: n.club.name, n: n.picks })
                  : n.kind === 'BAILOUT'
                  ? t('dash.newsBailout', { turn: formatTurn(n.turnCode), club: n.club.name, amount: n.amount.toFixed(1) })
                  : n.kind === 'DELEGATE'
                  ? delegateNewsText(n)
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
        <ul className="ds-rowcards standings" aria-label={t('dash.standings', { division: data.user.divisionName })}>
          {data.division.map((r) => (
            <li key={r.abbr} className={`ds-rowcard lg-row${r.user ? ' mine' : ''}`}>
              <span className="lg-place ds-num">{r.place}</span>
              <span className="ds-rowcard-main">
                <span className="lg-name">
                  <span className="swatch" style={{ background: r.colors.primary }} aria-hidden="true" /> {r.name}
                </span>
                <span className="lg-meta">
                  <Item label={t('dash.col.record')}>{formatRecord(r.wins, r.losses, r.ties)}</Item>
                  <Item label={t('dash.col.pf')}>{r.pointsFor}</Item>
                  <Item label={t('dash.col.pa')}>{r.pointsAgainst}</Item>
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="card" aria-label={t('dash.learning')}>
        <h3>{t('dash.learning')}</h3>
        <p className="help">{t('dash.learningLater')}</p>
      </section>
    </div>
  );
}

/** What Hélène did for an item left to her (T21-05), in a line. @see docs/02 §17.6 */
export function delegateNewsText(n: Extract<NewsItem, { kind: 'DELEGATE' }>): string {
  const turn = formatTurn(n.turnCode);
  const names = n.names.join('、');
  if (n.item === 'CONTRACTS')
    return t('delegate.news.CONTRACTS', { turn, names: names || t('delegate.news.nobody'), released: n.released ?? 0 });
  if (n.item === 'DEPTH' || n.item === 'PRACTICE') return t(`delegate.news.${n.item}`, { turn });
  return t(`delegate.news.${n.item}`, { turn, names });
}
