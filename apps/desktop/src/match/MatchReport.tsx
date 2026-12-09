/**
 * The match result (docs/06 §4.9; T3-10): the score, the reasons the game was won or lost (the
 * play groups with the biggest EPA), the team statistics side by side, the drive chart, the
 * individual statistics, the key plays with 「なぜ？」 and the abilities that fired. The other
 * games of a week keep statistics and drives only (their plays are not saved). On the shared parts
 * of the design rules (T12-16, docs/06 §3.2): row cards in white panels instead of tables, a button
 * that opens a key play's 「なぜ？」.
 * @see docs/06_ui_ux.md §4.9, §3.2
 */
import { useRef, useState, type ReactNode } from 'react';
import { Button } from '../ui/controls.tsx';
import { Tabs } from '../ui/Tabs.tsx';
import { usePortrait } from '../ui/media.ts';
import { KeyNext } from '../a11y/KeyNext.tsx';
import type { MatchReportData } from '../ipc/protocol.ts';
import type { SavedPlayerStats, SavedTeamStats } from '@etoile/persistence';
import { t } from '../i18n/index.ts';
import { formatTurn } from '../i18n/format.ts';
import { AbilityChip, tk } from '../players/parts.tsx';
import { ThisPlay } from './MatchViewer.tsx';

const SIDES = ['AWAY', 'HOME'] as const;
const clockText = (sec: number) =>
  `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const signed = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(1)}`;

/** The team statistics rows: label and how a team's line reads. */
const TEAM_ROWS: readonly [string, (s: SavedTeamStats) => string][] = [
  ['points', (s) => String(s.points)],
  ['firstDowns', (s) => String(s.firstDowns)],
  ['plays', (s) => String(s.plays)],
  ['totalYards', (s) => String(s.totalYards)],
  ['passYards', (s) => String(s.passYards)],
  ['rushYards', (s) => String(s.rushYards)],
  ['third', (s) => t('report.ratio', { a: s.thirdConv, b: s.thirdAtt })],
  ['fourth', (s) => t('report.ratio', { a: s.fourthConv, b: s.fourthAtt })],
  ['redZone', (s) => t('report.ratio', { a: s.rzTd, b: s.rzAtt })],
  ['turnovers', (s) => String(s.turnovers)],
  ['penalties', (s) => String(s.penalties)],
  ['sacks', (s) => String(s.sacksAllowed)],
  ['top', (s) => clockText(s.topSec)],
  ['epa', (s) => signed(s.epa)],
];

/** The players of a side with a stat, best first, at most `n`. */
function leaders(
  players: readonly SavedPlayerStats[],
  side: 'HOME' | 'AWAY',
  key: keyof SavedPlayerStats['stats'],
  n: number,
) {
  return players
    .filter((p) => p.side === side && p.stats[key] > 0)
    .sort((a, b) => b.stats[key] - a.stats[key] || (a.id < b.id ? -1 : 1))
    .slice(0, n);
}

/** A labelled number in a row card. */
function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="lg-item">
      <span className="lg-item-label">{label}</span> <b className="ds-num">{children}</b>
    </span>
  );
}

type ReportTab = 'summary' | 'box' | 'drives' | 'plays';
const REPORT_TABS: readonly ReportTab[] = ['summary', 'box', 'drives', 'plays'];

/** @see docs/06_ui_ux.md §4.9 */
export function MatchReport({ data, onBack }: { data: MatchReportData; onBack: () => void }) {
  const box = useRef<HTMLElement>(null);
  // On a portrait screen the report is in tabs (ADR-015, T10-04); on a wide one everything shows.
  const portrait = usePortrait();
  const [tab, setTab] = useState<ReportTab>('summary');
  const [openPlays, setOpenPlays] = useState<ReadonlySet<number>>(new Set());
  const togglePlay = (no: number) =>
    setOpenPlays((s) => {
      const x = new Set(s);
      if (x.has(no)) x.delete(no);
      else x.add(no);
      return x;
    });
  const show = (x: ReportTab) => !portrait || tab === x;
  const club = (s: 'HOME' | 'AWAY') => (s === 'HOME' ? data.home : data.away);
  const { score } = data;
  const own = data.userSide && (data.userSide === 'HOME' ? score.home : score.away);
  const opp = data.userSide && (data.userSide === 'HOME' ? score.away : score.home);
  const verdict =
    own === undefined || opp === undefined
      ? ''
      : t(own > opp ? 'match.win' : own < opp ? 'match.loss' : 'match.tie');
  const categories = [
    {
      label: t('report.passing'),
      key: 'pass_yds' as const,
      n: 2,
      line: (s: SavedPlayerStats['stats']) =>
        t('report.passLine', {
          cmp: s.pass_cmp,
          att: s.pass_att,
          yds: s.pass_yds,
          td: s.pass_td,
          int: s.pass_int,
        }),
    },
    {
      label: t('report.rushing'),
      key: 'rush_att' as const,
      n: 3,
      line: (s: SavedPlayerStats['stats']) =>
        t('report.rushLine', { att: s.rush_att, yds: s.rush_yds, td: s.rush_td }),
    },
    {
      label: t('report.receiving'),
      key: 'rec_yds' as const,
      n: 4,
      line: (s: SavedPlayerStats['stats']) =>
        t('report.recLine', { rec: s.rec, targets: s.targets, yds: s.rec_yds, td: s.rec_td }),
    },
    {
      label: t('report.defense'),
      key: 'tackles' as const,
      n: 4,
      line: (s: SavedPlayerStats['stats']) =>
        t('report.defLine', { tackles: s.tackles, sacks: s.sacks, ints: s.ints, pd: s.pd }),
    },
  ];

  return (
    <section ref={box} className="report" aria-label={t('report.heading')}>
      <KeyNext box={box} onNext={onBack} />
      <div className="toolbar">
        <Button variant="secondary" onClick={onBack}>
          {t('report.back')}
        </Button>
      </div>
      <h2>
        {t('report.title', {
          turn: formatTurn(data.turnCode),
          away: data.away.abbr,
          awayScore: score.away,
          home: data.home.abbr,
          homeScore: score.home,
        })}
        {data.overtime && t('report.ot')} {verdict}
      </h2>
      {portrait && (
        <Tabs tabs={REPORT_TABS.map((k) => ({ id: k, label: t(`report.tab.${k}`) }))} value={tab} onChange={setTab} label={t('report.heading')} />
      )}

      {show('summary') && (
      <section
        className="card"
        aria-label={t('report.reasons', { team: club(data.reasonsFor).abbr })}
      >
        <h3>{t('report.reasons', { team: club(data.reasonsFor).abbr })}</h3>
        {data.reasons.length === 0 ? (
          <p className="help">{t('report.noReasons')}</p>
        ) : (
          <ol className="reasons ds-rowcards" aria-label={t('report.reasons', { team: club(data.reasonsFor).abbr })}>
            {data.reasons.map((r) => (
              <li key={`${r.kind}-${r.offense}-${r.family ?? ''}-${r.coverage ?? ''}`} className="ds-rowcard lg-row">
                <span className={`rp-sign ${r.epa >= 0 ? 'plus' : 'minus'}`}>{r.epa >= 0 ? '＋' : '－'}</span>
                <span className="ds-rowcard-main lg-name">
                {r.kind === 'TURNOVERS'
                  ? t('report.reasonTurnovers', { team: club(r.offense).abbr, plays: r.plays })
                  : t('report.reasonPlays', {
                      team: club(r.offense).abbr,
                      family: tk(`family.${r.family}`),
                      coverage: r.coverage ?? '',
                      success: r.success,
                      plays: r.plays,
                    })}
                </span>
                <span data-analysis="" className={`ds-chip-static ds-num rp-epa ${r.epa >= 0 ? 'plus' : 'minus'}`}>{t('report.epa', { epa: signed(r.epa) })}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      )}

      {show('box') && (
      <div className="report-columns">
        <section className="card" aria-label={t('report.teamStats')}>
          <h3>{t('report.teamStats')}</h3>
          <ul className="ds-rowcards team-stats" aria-label={t('report.teamStats')}>
            {TEAM_ROWS.map(([k, f]) => (
              <li key={k} className="ds-rowcard lg-row rp-stat">
                <span className="ds-rowcard-main lg-name">{tk(`report.stat.${k}`)}</span>
                {SIDES.map((s) => (
                  <Item key={s} label={club(s).abbr}>
                    {data.teams[s] ? f(data.teams[s]) : '—'}
                  </Item>
                ))}
              </li>
            ))}
          </ul>
        </section>

        <section className="card" aria-label={t('report.players')}>
          <h3>{t('report.players')}</h3>
          {categories.map((cat) => (
            <div key={cat.label} className="player-stats">
              <h4>{cat.label}</h4>
              <ul className="ds-rowcards" aria-label={cat.label}>
                {SIDES.map((s) =>
                  leaders(data.players, s, cat.key, cat.n).map((p) => (
                    <li key={`${s}-${p.id}`} className="ds-rowcard lg-row">
                      <span className="ds-chip-static ds-num team-tag">{club(s).abbr}</span>
                      <span className="ds-rowcard-main">
                        <span className="lg-name">
                          {p.name}（{p.position}）
                        </span>
                        <span className="lg-meta ds-num">{cat.line(p.stats)}</span>
                      </span>
                    </li>
                  )),
                )}
              </ul>
            </div>
          ))}
        </section>
      </div>
      )}

      {show('drives') && (
      <section className="card" aria-label={t('report.drives')}>
        <h3>{t('report.drives')}</h3>
        <p className="help">{t('report.drives.help')}</p>
        <ul className="ds-rowcards drives" aria-label={t('report.drives')}>
          {data.drives.map((d) => {
            const lo = Math.min(d.startBallOn, d.endBallOn);
            const hi = Math.max(d.startBallOn, d.endBallOn);
            return (
              <li key={d.no} className={`ds-rowcard lg-row rp-drive drive-${d.result}`}>
                <span className="ds-rowcard-main">
                  <span className="lg-name">
                    <span className="ds-num">#{d.no}</span> {club(d.side).abbr}
                  </span>
                  <span className="lg-meta">
                    <Item label={tk('report.drive.col.start')}>
                      {d.startPeriod > 4 ? 'OT' : `${d.startPeriod}Q`} {clockText(d.startClock)}
                    </Item>
                    <Item label={tk('report.drive.col.plays')}>{d.plays}</Item>
                    <Item label={tk('report.drive.col.yards')}>{d.yards}</Item>
                    <Item label={tk('report.drive.col.time')}>{clockText(d.timeSec)}</Item>
                  </span>
                </span>
                <span className="ds-chip-static rp-drive-result">{tk(`drive.${d.result}`)}</span>
                <span className="drive-bar-cell" role="img" aria-label={t('report.driveSpot', { from: d.startBallOn, to: d.endBallOn })}>
                  <span
                    className="drive-bar"
                    style={{
                      left: `${lo}%`,
                      width: `${Math.max(1, hi - lo)}%`,
                      background: club(d.side).colors.primary,
                    }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      )}

      {show('plays') && (
      <>
      <section className="card" aria-label={t('report.keyPlays')}>
        <h3>{t('report.keyPlays')}</h3>
        {data.keyPlays.length === 0 ? (
          <p className="help">{t('report.noKeyPlays')}</p>
        ) : (
          <ol className="key-plays ds-rowcards" aria-label={t('report.keyPlays')}>
            {data.keyPlays.map((p) => (
              <li key={p.no} className="ds-rowcard lg-row rp-play">
                <button type="button" className="rp-play-open" aria-expanded={openPlays.has(p.no)} onClick={() => togglePlay(p.no)}>
                  <span className="ds-rowcard-main lg-name">
                    {t('report.keyPlayHead', {
                      time: `${p.period > 4 ? 'OT' : `${p.period}Q`} ${clockText(p.clock)}`,
                      text: p.text,
                    })}
                  </span>
                  <span data-analysis="" className={`ds-chip-static ds-num rp-epa ${p.epa >= 0 ? 'plus' : 'minus'}`}>
                    {t('report.epa', { epa: signed(p.epa) })}
                  </span>
                </button>
                {openPlays.has(p.no) && (
                  <div className="rp-play-detail">
                    <ThisPlay p={p} />
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="card" aria-label={t('report.abilities')}>
        <h3>{t('report.abilities')}</h3>
        {data.abilities.length === 0 ? (
          <p className="help">{t('report.noAbilities')}</p>
        ) : (
          <ul className="ability-list ds-rowcards" aria-label={t('report.abilities')}>
            {data.abilities.map((a) => (
              <li key={`${a.player}-${a.nameJa}`} className="ds-rowcard lg-row">
                <span className="ds-chip-static ds-num team-tag">{club(a.side).abbr}</span>
                <span className="ds-rowcard-main lg-name">{a.player}</span>
                <AbilityChip a={a} />
                <b className="ds-num">{t('report.times', { n: a.count })}</b>
              </li>
            ))}
          </ul>
        )}
      </section>
      </>
      )}
    </section>
  );
}
