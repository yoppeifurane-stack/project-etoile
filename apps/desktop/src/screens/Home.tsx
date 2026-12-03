/**
 * The open game's home, a stand-in until the dashboard (T3-04): the club, season and turn, the
 * save button and the demo match of T3-01.
 * @see docs/06_ui_ux.md §4.1
 */
import { useState } from 'react';
import type { SaveSummary } from '@etoile/persistence';
import type { DemoMatchSummary } from '../ipc/protocol.ts';
import type { JobClient } from '../ipc/jobs-client.ts';
import { t } from '../i18n/index.ts';
import { formatTurn } from '../i18n/format.ts';

export function Home({
  summary,
  jobs,
  onSave,
  onTitle,
}: {
  summary: SaveSummary;
  jobs: JobClient;
  onSave: () => void;
  onTitle: () => void;
}) {
  const [match, setMatch] = useState<DemoMatchSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const demo = () => {
    setBusy(true);
    setError(null);
    jobs
      .run({ kind: 'demoMatch', seed: '1' })
      .then(
        (r) => setMatch(r.match),
        (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
      )
      .finally(() => setBusy(false));
  };
  return (
    <section className="home">
      <h2>{t('home.heading', { team: summary.team })}</h2>
      <p>
        {t('home.season', {
          year: summary.year,
          turn: formatTurn(summary.turnCode),
          difficulty:
            summary.difficulty in DIFF ? t(DIFF[summary.difficulty]!) : summary.difficulty,
        })}
      </p>
      <p className="help">{t('home.placeholder')}</p>
      <div className="actions">
        <button type="button" onClick={onSave}>
          {t('home.save')}
        </button>
        <button type="button" onClick={demo} disabled={busy}>
          {busy ? t('demo.running') : t('demo.run')}
        </button>
        <button type="button" onClick={onTitle}>
          {t('home.toTitle')}
        </button>
      </div>
      {error && <p role="alert">{t('error.generic', { message: error })}</p>}
      {match && (
        <section aria-label="result">
          <h3>
            {t('demo.result', {
              home: match.home,
              away: match.away,
              homeScore: match.homeScore,
              awayScore: match.awayScore,
            })}
          </h3>
          <p>{t('demo.stats', { plays: match.plays, ms: match.ms })}</p>
          <h4>{t('demo.keyPlays')}</h4>
          <ol>
            {match.lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ol>
        </section>
      )}
    </section>
  );
}

const DIFF: Readonly<Record<string, `difficulty.${'ROOKIE' | 'NORMAL' | 'VETERAN' | 'LEGEND'}`>> = {
  ROOKIE: 'difficulty.ROOKIE',
  NORMAL: 'difficulty.NORMAL',
  VETERAN: 'difficulty.VETERAN',
  LEGEND: 'difficulty.LEGEND',
};
