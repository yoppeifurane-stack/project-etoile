/**
 * The league (T4-13, docs/06 §4.10): standings by division, this season's leaders, the other clubs'
 * rosters as the league sees them (OVR as a band, abilities by colour) and the trades.
 * @see docs/06_ui_ux.md §4.10
 */
import { useState } from 'react';
import type { ClubPlayersData, LeagueData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { SHAPE, tk } from '../players/parts.tsx';

const TABS = ['standings', 'leaders', 'clubs', 'trades'] as const;
type Tab = (typeof TABS)[number];

export function League({ data, onClub }: { data: LeagueData; onClub: (team: string) => Promise<ClubPlayersData> }) {
  const [tab, setTab] = useState<Tab>('standings');
  const [club, setClub] = useState<ClubPlayersData | null>(null);
  const divisions = [...new Set(data.standings.map((r) => r.division))];
  return (
    <section className="league" aria-label={t('league.heading')}>
      <h2>{t('league.heading', { year: data.year })}</h2>
      <div role="tablist" className="tabs">
        {TABS.map((x) => (
          <button key={x} type="button" role="tab" aria-selected={x === tab} onClick={() => setTab(x)}>
            {t(`league.tab.${x}`)}
          </button>
        ))}
      </div>
      {tab === 'standings' &&
        divisions.map((d) => {
          const rows = data.standings.filter((r) => r.division === d).sort((a, b) => a.place - b.place);
          return (
            <table key={d} className="roster standings">
              <caption>{rows[0]!.divisionName}</caption>
              <thead>
                <tr>
                  <th>{t('league.col.team')}</th>
                  <th>{t('league.col.record')}</th>
                  <th>{t('league.col.points')}</th>
                  <th>{t('league.col.seed')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.abbr} className={r.user ? 'user-row' : undefined}>
                    <td>
                      <span className="swatch" style={{ background: r.colors.primary }} /> {r.name}
                    </td>
                    <td>{t('league.record', { w: r.wins, l: r.losses, t: r.ties })}</td>
                    <td>
                      {r.pointsFor}–{r.pointsAgainst}
                    </td>
                    <td>{r.seed ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })}
      {tab === 'leaders' && (
        <div className="leaders">
          {data.leaders.map((s) => (
            <div key={s.stat}>
              <h3>{tk(`stat.${s.stat}`)}</h3>
              {s.rows.length === 0 ? (
                <p className="help">{t('league.noStats')}</p>
              ) : (
                <ol>
                  {s.rows.map((r) => (
                    <li key={`${r.name}-${r.team}`}>
                      {t('league.leaderRow', { name: r.name, team: r.team, pos: r.position, value: r.value })}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ))}
        </div>
      )}
      {tab === 'clubs' && (
        <>
          <p className="help">{t('league.clubsHelp')}</p>
          <label>
            {t('league.club')}{' '}
            <select
              aria-label={t('league.club')}
              value={club?.club.abbr ?? ''}
              onChange={async (e) => setClub(await onClub(e.target.value))}
            >
              <option value="" disabled>
                {t('league.pickClub')}
              </option>
              {data.standings
                .filter((r) => !r.user)
                .sort((a, b) => (a.name < b.name ? -1 : 1))
                .map((r) => (
                  <option key={r.abbr} value={r.abbr}>
                    {r.name}
                  </option>
                ))}
            </select>
          </label>
          {club && (
            <p className="help">
              {t('league.clubPlan', { mode: t(`league.mode.${club.mode}`), style: t(`league.style.${club.style}`), front: club.front })}
            </p>
          )}
          {club && (
            <table className="roster">
              <thead>
                <tr>
                  <th>{t('league.col.pos')}</th>
                  <th>{t('league.col.name')}</th>
                  <th>{t('league.col.age')}</th>
                  <th>{t('league.col.ovr')}</th>
                  <th>{t('league.col.abilities')}</th>
                </tr>
              </thead>
              <tbody>
                {club.players.map((p) => (
                  <tr key={p.id}>
                    <td>{p.position}</td>
                    <td>{p.name}</td>
                    <td>{p.age}</td>
                    <td>{t('league.ovrBand', { low: p.ovrLow, high: p.ovrHigh })}</td>
                    <td>
                      {p.abilities.map((r, i) => (
                        <span key={i} className={`ability ability-${r}`} title={tk(`rarity.${r}`)}>
                          {SHAPE[r] ?? '●'}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      {tab === 'trades' &&
        (data.trades.length === 0 ? (
          <p>{t('league.noTrades')}</p>
        ) : (
          <ul className="plain">
            {data.trades.map((x, i) => (
              <li key={i}>
                {t('league.trade', {
                  year: x.year,
                  a: x.a.name,
                  b: x.b.name,
                  aGave: x.aGave.join(t('list.sep')) || '—',
                  bGave: x.bGave.join(t('list.sep')) || '—',
                })}
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
