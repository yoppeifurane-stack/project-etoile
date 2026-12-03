/**
 * The desktop UI's frame (docs/06 §2): title → new game / load → the open game's home. The
 * simulation worker runs the jobs; its database calls are answered here on the save store's
 * executor (Tauri in the desktop app, sql.js in a plain browser).
 * @see docs/06_ui_ux.md §2, docs/07_tech_architecture.md §3.3, docs/02_gdd.md §13
 */
import { useEffect, useState } from 'react';
import { saveSummary, touchSave, type SaveSummary } from '@etoile/persistence';
import league from '../../../content/league.json';
import { jobClient, type JobClient } from './ipc/jobs-client.ts';
import { relaySql } from './ipc/relay.ts';
import { inTauri } from './ipc/tauri-sql.ts';
import { t } from './i18n/index.ts';
import { tauriSaveStore, type SaveStore, type SlotName } from './save-slots/store.ts';
import { loadBrowserStore } from './save-slots/browser-store.ts';
import { NewGame, type NewGameChoice } from './screens/NewGame.tsx';
import { SlotList } from './screens/SlotList.tsx';
import { Home } from './screens/Home.tsx';

/** Creates the simulation worker (injectable for tests). */
export type WorkerFactory = () => Worker;
const defaultWorker: WorkerFactory = () =>
  new Worker(new URL('./worker/sim.worker.ts', import.meta.url), { type: 'module' });

/** Creates the save store (injectable for tests). */
export type StoreFactory = () => Promise<SaveStore>;
const defaultStore: StoreFactory = () =>
  inTauri() ? Promise.resolve(tauriSaveStore()) : loadBrowserStore();

/** A new master seed (the UI's randomness; the engine only ever sees the seed). */
const newSeed = () => crypto.getRandomValues(new BigUint64Array(1))[0]!.toString();

const userClub = (
  league.teams as readonly { user?: boolean; city: string; nickname: string }[]
).find((x) => x.user)!;

type Screen =
  | { readonly name: 'title' }
  | { readonly name: 'newGame' }
  | { readonly name: 'load' }
  | { readonly name: 'home'; readonly summary: SaveSummary }
  | { readonly name: 'save'; readonly summary: SaveSummary };

export function App({
  makeWorker = defaultWorker,
  makeStore = defaultStore,
  now = () => new Date().toISOString(),
}: {
  makeWorker?: WorkerFactory;
  makeStore?: StoreFactory;
  now?: () => string;
}) {
  const [store, setStore] = useState<SaveStore | null>(null);
  const [jobs, setJobs] = useState<JobClient | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'title' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let w: Worker | null = null;
    let live = true;
    makeStore().then(
      (s) => {
        if (!live) return;
        w = makeWorker();
        relaySql(w, s.executor);
        setStore(s);
        setJobs(jobClient(w));
      },
      (e: unknown) => setError(String(e)),
    );
    return () => {
      live = false;
      w?.terminate();
    };
  }, [makeWorker, makeStore]);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const startNewGame = (c: NewGameChoice) =>
    run(async () => {
      await store!.openGame(true);
      const { summary } = await jobs!.run({
        kind: 'newGame',
        masterSeed: newSeed(),
        difficulty: c.difficulty,
        nickname: c.nickname,
        now: now(),
      });
      // Autosave at the start (docs/02 §13: the week's start; a new game starts one).
      await store!.save('auto');
      setScreen({ name: 'home', summary });
    });

  const loadSlot = async (slot: SlotName) => {
    await store!.load(slot);
    const summary = await saveSummary(store!.executor);
    if (!summary) throw new Error('no game in the save');
    setScreen({ name: 'home', summary });
  };

  const saveSlot = async (slot: SlotName) => {
    await touchSave(store!.executor, now());
    await store!.save(slot);
  };

  const body = (() => {
    if (!store || !jobs) return <p>{t('app.loading')}</p>;
    switch (screen.name) {
      case 'title':
        return (
          <nav className="title-menu">
            <button type="button" onClick={() => setScreen({ name: 'newGame' })}>
              {t('title.newGame')}
            </button>
            <button type="button" onClick={() => setScreen({ name: 'load' })}>
              {t('title.load')}
            </button>
          </nav>
        );
      case 'newGame':
        return (
          <NewGame
            city={userClub.city}
            defaultNickname={userClub.nickname}
            busy={busy}
            onStart={startNewGame}
            onBack={() => setScreen({ name: 'title' })}
          />
        );
      case 'load':
        return (
          <SlotList
            store={store}
            mode="load"
            onPick={loadSlot}
            onBack={() => setScreen({ name: 'title' })}
          />
        );
      case 'save':
        return (
          <SlotList
            store={store}
            mode="save"
            onPick={saveSlot}
            onBack={() => setScreen({ name: 'home', summary: screen.summary })}
          />
        );
      case 'home':
        return (
          <Home
            summary={screen.summary}
            jobs={jobs}
            onSave={() => setScreen({ name: 'save', summary: screen.summary })}
            onTitle={() => setScreen({ name: 'title' })}
          />
        );
    }
  })();

  return (
    <main className="app">
      <header>
        <h1>{t('app.title')}</h1>
        <p className="subtitle">{t('app.subtitle')}</p>
        <p className="env">{inTauri() ? t('env.tauri') : t('env.browser')}</p>
      </header>
      {body}
      {error && <p role="alert">{t('error.generic', { message: error })}</p>}
    </main>
  );
}
