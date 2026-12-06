/**
 * The league (T4-13, docs/06 §4.10): standings by division, this season's leaders, the other clubs'
 * rosters as the league sees them (OVR as a band, abilities by colour) and the trades. On the shared
 * parts of the design rules (T12-16, docs/06 §3.2): tabs, a picker for the club, row cards.
 * @see docs/06_ui_ux.md §4.10, §3.2
 */
import { useState, type ReactNode } from 'react';
import type { ClubPlayersData, LeagueData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { SHAPE, tk } from '../players/parts.tsx';
import { Tabs } from '../ui/Tabs.tsx';
import { Picker } from '../ui/controls.tsx';

const TABS = ['standings', 'leaders', 'clubs', 'trades'] as const;
type Tab = (typeof TABS)[number];

/** A labelled number in a row card. */
function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="lg-item">
      <span className="lg-item-label">{label}</span> <b className="ds-num">{children}</b>
    </span>
  );
}

/** @see docs/06_ui_ux.md §4.10 */
export function League({ data, onClub }: { data: LeagueData; onClub: (team: string) => Promise<ClubPlayersData> }) {
  const [tab, setTab] = useState<Tab>('standings');
  const [club, setClub] = useState<ClubPlayersData | null>(null);
  const divisions = [...new Set(data.standings.map((r) => r.division))];
  return (
    <section className="league lg-screen" aria-label={t('league.heading')}>
      <h2>{t('league.heading', { year: data.year })}</h2>
      <Tabs tabs={TABS.map((x) => ({ id: x, label: t(`league.tab.${x}`) }))} value={tab} onChange={setTab} label={t('league.heading', { year: data.year })} />
      {tab === 'standings' &&
        divisions.map((d) => {
          const rows = data.standings.filter((r) => r.division === d).sort((a, b) => a.place - b.place);
          return (
            <section key={d} className="card lg-panel" aria-label={rows[0]!.divisionName}>
              <h3>{rows[0]!.divisionName}</h3>
              <ul className="ds-rowcards" aria-label={rows[0]!.divisionName}>
                {rows.map((r) => (
                  <li key={r.abbr} className={`ds-rowcard lg-row${r.user ? ' mine' : ''}`}>
                    <span className="lg-place ds-num">{r.place}</span>
                    <span className="ds-rowcard-main">
                      <span className="lg-name">
                        <span className="swatch" style={{ background: r.colors.primary }} aria-hidden="true" /> {r.name}
                      </span>
                      <span className="lg-meta">
                        <Item label={t('league.col.record')}>{t('league.record', { w: r.wins, l: r.losses, t: r.ties })}</Item>
                        <Item label={t('league.col.points')}>
                          {r.pointsFor}–{r.pointsAgainst}
                        </Item>
                      </span>
                    </span>
                    {r.seed !== undefined && <span className="ds-chip-static">{t('league.seedChip', { n: r.seed })}</span>}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      {tab === 'leaders' && (
        <div className="leaders">
          {data.leaders.map((s) => (
            <section key={s.stat} className="card lg-panel" aria-label={tk(`stat.${s.stat}`)}>
              <h3>{tk(`stat.${s.stat}`)}</h3>
              {s.rows.length === 0 ? (
                <p className="help">{t('league.noStats')}</p>
              ) : (
                <ol className="ds-rowcards" aria-label={tk(`stat.${s.stat}`)}>
                  {s.rows.map((r, i) => (
                    <li key={`${r.name}-${r.team}`} className="ds-rowcard lg-row">
                      <span className="lg-place ds-num">{i + 1}</span>
                      <span className="ds-rowcard-main">
                        <span className="lg-name">{r.name}</span>
                        <span className="lg-meta">{t('league.leaderMeta', { team: r.team, pos: r.position })}</span>
                      </span>
                      <b className="lg-value ds-num">{r.value}</b>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          ))}
        </div>
      )}
      {tab === 'clubs' && (
        <>
          <p className="help">{t('league.clubsHelp')}</p>
          <Picker
            label={t('league.club')}
            value={club?.club.abbr ?? ''}
            options={data.standings
              .filter((r) => !r.user)
              .sort((a, b) => (a.name < b.name ? -1 : 1))
              .map((r) => ({ id: r.abbr, label: r.name }))}
            onChange={(abbr) => void onClub(abbr).then(setClub)}
          />
          {club && (
            <p className="help">
              {t('league.clubPlan', { mode: t(`league.mode.${club.mode}`), style: t(`league.style.${club.style}`), front: club.front })}
            </p>
          )}
          {club && (
            <section className="card lg-panel" aria-label={club.club.name}>
              <ul className="ds-rowcards" aria-label={club.club.name}>
                {club.players.map((p) => (
                  <li key={p.id} className="ds-rowcard lg-row">
                    <span className="ds-rowcard-main">
                      <span className="lg-name">{p.name}</span>
                      <span className="lg-meta">
                        <span className="ds-chip-static ds-num">{p.position}</span>
                        <Item label={t('league.col.age')}>{p.age}</Item>
                        <Item label={t('league.col.ovr')}>{t('league.ovrBand', { low: p.ovrLow, high: p.ovrHigh })}</Item>
                      </span>
                    </span>
                    {p.abilities.length > 0 && (
                      <span className="lg-abilities" aria-label={t('league.col.abilities')}>
                        {p.abilities.map((r, i) => (
                          <span key={i} className={`ability ability-${r}`} title={tk(`rarity.${r}`)}>
                            {SHAPE[r] ?? '●'}
                          </span>
                        ))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {tab === 'trades' &&
        (data.trades.length === 0 ? (
          <p>{t('league.noTrades')}</p>
        ) : (
          <section className="card lg-panel" aria-label={t('league.tab.trades')}>
            <ul className="ds-rowcards" aria-label={t('league.tab.trades')}>
              {data.trades.map((x, i) => (
                <li key={i} className="ds-rowcard lg-row">
                  <span className="ds-rowcard-main">
                    <span className="lg-name">{t('league.tradeTeams', { a: x.a.name, b: x.b.name })}</span>
                    <span className="lg-sub">{t('league.tradeGave', { team: x.a.name, players: x.aGave.join(t('list.sep')) || '—' })}</span>
                    <span className="lg-sub">{t('league.tradeGave', { team: x.b.name, players: x.bGave.join(t('list.sep')) || '—' })}</span>
                  </span>
                  <span className="ds-chip-static ds-num">{t('league.tradeYear', { year: x.year })}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </section>
  );
}
