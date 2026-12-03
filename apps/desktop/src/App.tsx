/**
 * T3-01 skeleton screen: runs a demo match in the worker and shows the result. The real screens
 * (dashboard, roster, depth chart, …) come with T3-04 and later.
 * @see docs/06_ui_ux.md §3, docs/07_tech_architecture.md §3.3
 */
import { useEffect, useRef, useState } from 'react';
import type { DemoMatchSummary, FromWorker, ToWorker } from './ipc/protocol.ts';
import { relaySql } from './ipc/relay.ts';
import { inTauri, noDatabase, tauriSqlExecutor } from './ipc/tauri-sql.ts';
import { t } from './i18n/index.ts';

/** Creates the simulation worker (injectable for tests). */
export type WorkerFactory = () => Worker;
const defaultWorker: WorkerFactory = () =>
  new Worker(new URL('./worker/sim.worker.ts', import.meta.url), { type: 'module' });

export function App({ makeWorker = defaultWorker }: { makeWorker?: WorkerFactory }) {
  const worker = useRef<Worker | null>(null);
  const [result, setResult] = useState<DemoMatchSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const w = makeWorker();
    worker.current = w;
    relaySql(w, inTauri() ? tauriSqlExecutor() : noDatabase());
    w.addEventListener('message', (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === 'jobDone') {
        setResult(m.result);
        setBusy(false);
      } else if (m.type === 'jobFailed') {
        setError(m.error);
        setBusy(false);
      }
    });
    return () => w.terminate();
  }, [makeWorker]);

  const run = () => {
    setBusy(true);
    setError(null);
    const msg: ToWorker = { type: 'job', id: Date.now(), job: { kind: 'demoMatch', seed: '1' } };
    worker.current?.postMessage(msg);
  };

  return (
    <main className="app">
      <header>
        <h1>{t('app.title')}</h1>
        <p className="subtitle">{t('app.subtitle')}</p>
        <p className="env">{inTauri() ? t('env.tauri') : t('env.browser')}</p>
      </header>
      <button type="button" onClick={run} disabled={busy}>
        {busy ? t('demo.running') : t('demo.run')}
      </button>
      {error && <p role="alert">{t('error.generic', { message: error })}</p>}
      {result && (
        <section aria-label="result">
          <h2>
            {t('demo.result', {
              home: result.home,
              away: result.away,
              homeScore: result.homeScore,
              awayScore: result.awayScore,
            })}
          </h2>
          <p>{t('demo.stats', { plays: result.plays, ms: result.ms })}</p>
          <h3>{t('demo.keyPlays')}</h3>
          <ol>
            {result.lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
