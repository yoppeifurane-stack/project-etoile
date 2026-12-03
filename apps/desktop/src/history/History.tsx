/**
 * The history (T4-13, docs/06 §4.16): a club's seasons (with a bar of wins a year), the league's
 * almanac, the records, the Hall of Fame and the club's drafts. Generated years (D-18) are marked.
 * @see docs/06_ui_ux.md §4.16, docs/02_gdd.md §12
 */
import { useState } from 'react';
import type { HistoryData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';

const TABS = ['club', 'almanac', 'records', 'hall', 'draft'] as const;
type Tab = (typeof TABS)[number];
const SCOPES = ['SEASON', 'GAME', 'CAREER'] as const;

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

export function History({ data, onClub }: { data: HistoryData; onClub: (team: string) => void }) {
  const [tab, setTab] = useState<Tab>('club');
  const gen = (g: boolean) => (g ? <span className="tag generated">{t('history.generated')}</span> : null);
  return (
    <section className="history" aria-label={t('history.heading')}>
      <h2>{t('history.heading')}</h2>
      <div role="tablist" className="tabs">
        {TABS.map((x) => (
          <button key={x} type="button" role="tab" aria-selected={x === tab} onClick={() => setTab(x)}>
            {t(`history.tab.${x}`)}
          </button>
        ))}
      </div>
      {tab === 'club' && (
        <>
          <label>
            {t('history.club')}{' '}
            <select aria-label={t('history.club')} value={data.club.abbr} onChange={(e) => onClub(e.target.value)}>
              {data.clubs.map((c) => (
                <option key={c.abbr} value={c.abbr}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <WinsChart seasons={data.seasons} />
          <table className="roster">
            <thead>
              <tr>
                <th>{t('history.col.year')}</th>
                <th>{t('history.col.record')}</th>
                <th>{t('history.col.points')}</th>
                <th>{t('history.col.place')}</th>
                <th>{t('history.col.playoff')}</th>
              </tr>
            </thead>
            <tbody>
              {[...data.seasons].reverse().map((s) => (
                <tr key={s.year}>
                  <td>
                    {s.year} {gen(s.generated)}
                  </td>
                  <td>{t('league.record', { w: s.wins, l: s.losses, t: s.ties })}</td>
                  <td>
                    {s.pointsFor}–{s.pointsAgainst}
                  </td>
                  <td>{t('history.place', { n: s.place })}</td>
                  <td>{s.playoff ? tk(`history.playoff.${s.playoff}`) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {tab === 'almanac' && (
        <table className="roster">
          <thead>
            <tr>
              <th>{t('history.col.year')}</th>
              <th>{t('history.col.champion')}</th>
              <th>{t('history.col.runnerUp')}</th>
              <th>{t('history.col.awards')}</th>
            </tr>
          </thead>
          <tbody>
            {[...data.almanac].reverse().map((y) => (
              <tr key={y.year}>
                <td>
                  {y.year} {gen(y.generated)}
                </td>
                <td>{y.champion?.name ?? '—'}</td>
                <td>{y.runnerUp?.name ?? '—'}</td>
                <td>
                  {y.awards.map((a) => (
                    <div key={a.type}>
                      {t('history.award', { award: tk(`award.${a.type}`), name: a.name, pos: a.position, team: a.team ?? '' })}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tab === 'records' &&
        SCOPES.map((scope) => {
          const rows = data.records.filter((r) => r.scope === scope);
          if (rows.length === 0) return null;
          return (
            <table key={scope} className="roster">
              <caption>{t(`history.scope.${scope}`)}</caption>
              <thead>
                <tr>
                  <th>{t('history.col.stat')}</th>
                  <th>{t('history.col.value')}</th>
                  <th>{t('history.col.holder')}</th>
                  <th>{t('history.col.year')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.stat}>
                    <td>{tk(`stat.${r.stat}`)}</td>
                    <td>{r.value}</td>
                    <td>
                      {r.name} {r.team ? `(${r.team})` : ''}
                    </td>
                    <td>{r.year}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })}
      {tab === 'hall' &&
        (data.hallOfFame.length === 0 ? (
          <p>{t('history.noHall')}</p>
        ) : (
          <table className="roster">
            <thead>
              <tr>
                <th>{t('history.col.inducted')}</th>
                <th>{t('history.col.name')}</th>
                <th>{t('history.col.pos')}</th>
                <th>{t('history.col.team')}</th>
                <th>{t('history.col.career')}</th>
              </tr>
            </thead>
            <tbody>
              {[...data.hallOfFame].reverse().map((h) => (
                <tr key={`${h.year}-${h.name}`}>
                  <td>
                    {h.year} {gen(h.generated)}
                  </td>
                  <td>{h.name}</td>
                  <td>{h.position}</td>
                  <td>{h.team ?? ''}</td>
                  <td>{h.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      {tab === 'draft' &&
        (data.draft.length === 0 ? (
          <p>{t('history.noDraft')}</p>
        ) : (
          <table className="roster">
            <thead>
              <tr>
                <th>{t('history.col.year')}</th>
                <th>{t('history.col.pick')}</th>
                <th>{t('history.col.name')}</th>
                <th>{t('history.col.pos')}</th>
              </tr>
            </thead>
            <tbody>
              {data.draft.map((d) => (
                <tr key={`${d.year}-${d.round}-${d.pick}`}>
                  <td>{d.year}</td>
                  <td>{t('history.pick', { round: d.round, pick: d.pick })}</td>
                  <td>{d.name}</td>
                  <td>{d.position}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
    </section>
  );
}
