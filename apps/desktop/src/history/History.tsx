/**
 * The history (T4-13, docs/06 §4.16): a club's seasons (with a bar of wins a year), the league's
 * almanac, the records, the Hall of Fame and the club's drafts. Generated years (D-18) are marked.
 * On the shared parts of the design rules (T12-16, docs/06 §3.2): tabs, a picker for the club, row
 * cards in white panels instead of tables.
 * @see docs/06_ui_ux.md §4.16, §3.2, docs/02_gdd.md §12
 */
import { useState, type ReactNode } from 'react';
import { Tabs } from '../ui/Tabs.tsx';
import { Picker } from '../ui/controls.tsx';
import type { HistoryData } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';

const TABS = ['timeline', 'club', 'almanac', 'records', 'hall', 'draft'] as const;
type Tab = (typeof TABS)[number];
const SCOPES = ['SEASON', 'GAME', 'CAREER'] as const;

/** A labelled number in a row card. */
function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="lg-item">
      <span className="lg-item-label">{label}</span> <b className="ds-num">{children}</b>
    </span>
  );
}

function WinsChart({ seasons }: { seasons: HistoryData['seasons'] }) {
  const max = Math.max(17, ...seasons.map((s) => s.wins + s.losses + s.ties));
  const w = 18;
  const h = 90;
  return (
    <svg className="wins-chart" width={seasons.length * w + 8} height={h + 18} role="img" aria-label={t('history.chart')}>
      {seasons.map((s, i) => {
        const bh = Math.round((s.wins / max) * h);
        return (
          <g key={s.year}>
            <rect
              x={4 + i * w}
              y={h - bh}
              width={w - 4}
              height={bh}
              className={s.playoff === 'CHAMPION' ? 'bar champion' : s.generated ? 'bar generated' : 'bar'}
            >
              <title>{t('history.barTitle', { year: s.year, w: s.wins, l: s.losses })}</title>
            </rect>
            <text x={4 + i * w + (w - 4) / 2} y={h + 12} textAnchor="middle" fontSize="8">
              {String(s.year).slice(2)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * The club's walk (T19-03, docs/02 §17.1): a row card a year, the oldest first — the record, the
 * season's goal and its result, the chapters reached, the memorial pictures and the club's MVP.
 * @see docs/06_ui_ux.md §4.16
 */
export function Timeline({ years }: { years: HistoryData['timeline'] }) {
  return (
    <section className="card lg-panel timeline" aria-label={t('history.tab.timeline')}>
      <ol className="ds-rowcards" aria-label={t('history.tab.timeline')}>
        {years.map((y) => (
          <li key={y.year} className={`ds-rowcard tl-year${y.current ? ' current' : ''}`} aria-label={t('history.tl.year', { year: y.year })}>
            <span className="ds-rowcard-main">
              <span className="lg-name">
                <span className="ds-num">{y.year}</span>
                {y.current && <span className="ds-chip-static">{t('history.tl.now')}</span>}
                {y.playoff && <span className={`ds-chip-static hs-playoff${y.playoff === 'CHAMPION' ? ' champion' : ''}`}>{tk(`history.playoff.${y.playoff}`)}</span>}
              </span>
              <span className="lg-meta">
                <Item label={t('history.col.record')}>{t('league.record', { w: y.record.wins, l: y.record.losses, t: y.record.ties })}</Item>
                {y.place !== undefined && <Item label={t('history.col.place')}>{t('history.place', { n: y.place })}</Item>}
              </span>
              {y.goal && (
                <span className={`tl-goal${y.goal.result === 'MET' ? ' met' : ''}`}>
                  {t('history.tl.goal', { tier: tk(`goal.tier.${y.goal.tier}`) })}
                  <b>{t(`history.tl.result.${y.goal.result ?? 'OPEN'}` as MessageKey)}</b>
                </span>
              )}
              {y.chapters.length > 0 && (
                <span className="tl-chapters">
                  {y.chapters.map((c) => (
                    <span key={c.id} className="ds-chip-static tl-chapter">
                      {t('chapter.ceremony', { n: c.n, title: tk(`chapter.title.${c.id}`) })}
                    </span>
                  ))}
                </span>
              )}
              {y.memorials.length > 0 && (
                <span className="tl-memorials">
                  {t('history.tl.memorials', { list: y.memorials.map((m) => tk(`memorial.kind.${m.kind}`) + (m.hash ? '🖼' : '')).join('・') })}
                </span>
              )}
              {y.mvp && <span className="tl-mvp">{t('history.tl.mvp', { name: y.mvp.name, pos: y.mvp.position })}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** @see docs/06_ui_ux.md §4.16 */
export function History({ data, onClub }: { data: HistoryData; onClub: (team: string) => void }) {
  const [tab, setTab] = useState<Tab>('timeline');
  const gen = (g: boolean) => (g ? <span className="ds-chip-static generated">{t('history.generated')}</span> : null);
  return (
    <section className="history lg-screen" aria-label={t('history.heading')}>
      <h2>{t('history.heading')}</h2>
      <Tabs tabs={TABS.map((x) => ({ id: x, label: t(`history.tab.${x}`) }))} value={tab} onChange={setTab} label={t('history.heading')} />
      {tab === 'timeline' && <Timeline years={data.timeline} />}
      {tab === 'club' && (
        <>
          <Picker
            label={t('history.club')}
            value={data.club.abbr}
            options={data.clubs.map((c) => ({ id: c.abbr, label: c.name }))}
            onChange={(abbr) => onClub(abbr)}
          />
          <WinsChart seasons={data.seasons} />
          <section className="card lg-panel" aria-label={t('history.tab.club')}>
            <ul className="ds-rowcards" aria-label={t('history.tab.club')}>
              {[...data.seasons].reverse().map((s) => (
                <li key={s.year} className="ds-rowcard lg-row">
                  <span className="ds-rowcard-main">
                    <span className="lg-name">
                      <span className="ds-num">{s.year}</span> {gen(s.generated)}
                    </span>
                    <span className="lg-meta">
                      <Item label={t('history.col.record')}>{t('league.record', { w: s.wins, l: s.losses, t: s.ties })}</Item>
                      <Item label={t('history.col.points')}>
                        {s.pointsFor}–{s.pointsAgainst}
                      </Item>
                      <Item label={t('history.col.place')}>{t('history.place', { n: s.place })}</Item>
                    </span>
                  </span>
                  {s.playoff && (
                    <span className={`ds-chip-static hs-playoff${s.playoff === 'CHAMPION' ? ' champion' : ''}`}>{tk(`history.playoff.${s.playoff}`)}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      {tab === 'almanac' && (
        <section className="card lg-panel" aria-label={t('history.tab.almanac')}>
          <ul className="ds-rowcards" aria-label={t('history.tab.almanac')}>
            {[...data.almanac].reverse().map((y) => (
              <li key={y.year} className="ds-rowcard lg-row">
                <span className="ds-rowcard-main">
                  <span className="lg-name">
                    <span className="ds-num">{y.year}</span> {gen(y.generated)}
                  </span>
                  <span className="lg-meta">
                    <Item label={t('history.col.champion')}>{y.champion?.name ?? '—'}</Item>
                    <Item label={t('history.col.runnerUp')}>{y.runnerUp?.name ?? '—'}</Item>
                  </span>
                  {y.awards.length > 0 && (
                    <span className="hs-awards" aria-label={t('history.col.awards')}>
                      {y.awards.map((a) => (
                        <span key={a.type} className="lg-sub">
                          {t('history.award', { award: tk(`award.${a.type}`), name: a.name, pos: a.position, team: a.team ?? '' })}
                        </span>
                      ))}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {tab === 'records' &&
        SCOPES.map((scope) => {
          const rows = data.records.filter((r) => r.scope === scope);
          if (rows.length === 0) return null;
          return (
            <section key={scope} className="card lg-panel" aria-label={t(`history.scope.${scope}`)}>
              <h3>{t(`history.scope.${scope}`)}</h3>
              <ul className="ds-rowcards" aria-label={t(`history.scope.${scope}`)}>
                {rows.map((r) => (
                  <li key={r.stat} className="ds-rowcard lg-row">
                    <span className="ds-rowcard-main">
                      <span className="lg-name">{tk(`stat.${r.stat}`)}</span>
                      <span className="lg-meta">
                        <Item label={t('history.col.holder')}>
                          {r.name} {r.team ? `(${r.team})` : ''}
                        </Item>
                        <Item label={t('history.col.year')}>{r.year}</Item>
                      </span>
                    </span>
                    <span className="lg-value-box">
                      <span className="lg-item-label">{t('history.col.value')}</span>
                      <b className="lg-value ds-num">{r.value}</b>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      {tab === 'hall' &&
        (data.hallOfFame.length === 0 ? (
          <p>{t('history.noHall')}</p>
        ) : (
          <section className="card lg-panel" aria-label={t('history.tab.hall')}>
            <ul className="ds-rowcards" aria-label={t('history.tab.hall')}>
              {[...data.hallOfFame].reverse().map((h) => (
                <li key={`${h.year}-${h.name}`} className="ds-rowcard lg-row">
                  <span className="ds-rowcard-main">
                    <span className="lg-name">{h.name}</span>
                    <span className="lg-meta">
                      <span className="ds-chip-static ds-num">{h.position}</span>
                      {h.team && <Item label={t('history.col.team')}>{h.team}</Item>}
                      <Item label={t('history.col.inducted')}>{h.year}</Item>
                      {gen(h.generated)}
                    </span>
                  </span>
                  <span className="lg-value-box">
                    <span className="lg-item-label">{t('history.col.career')}</span>
                    <b className="lg-value ds-num">{h.value}</b>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      {tab === 'draft' &&
        (data.draft.length === 0 ? (
          <p>{t('history.noDraft')}</p>
        ) : (
          <section className="card lg-panel" aria-label={t('history.tab.draft')}>
            <ul className="ds-rowcards" aria-label={t('history.tab.draft')}>
              {data.draft.map((d) => (
                <li key={`${d.year}-${d.round}-${d.pick}`} className="ds-rowcard lg-row">
                  <span className="ds-rowcard-main">
                    <span className="lg-name">{d.name}</span>
                    <span className="lg-meta">
                      <span className="ds-chip-static ds-num">{d.position}</span>
                      <Item label={t('history.col.year')}>{d.year}</Item>
                      <Item label={t('history.col.pick')}>{t('history.pick', { round: d.round, pick: d.pick })}</Item>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </section>
  );
}
