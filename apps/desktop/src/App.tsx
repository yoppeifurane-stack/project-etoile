/**
 * The desktop UI's frame (docs/06 §2): title → new game / load → the open game's home. The
 * simulation worker runs the jobs; its database calls are answered here on the save store's
 * executor (Tauri in the desktop app, sql.js in a plain browser).
 * @see docs/06_ui_ux.md §2, docs/07_tech_architecture.md §3.3, docs/02_gdd.md §13
 */
import { studyDayPreview, type StudyDayPreview } from './learning/studyDay.ts';
import { AccessibilitySettings } from './a11y/AccessibilitySettings.tsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gameKey, migrate, OldFormatError, saveSummary, touchSave, type Topic, type TopicAction, type TopicState } from '@etoile/persistence';
import { answersToGo } from '@etoile/learning';
import league from '../../../content/league.json';
import { TitleLead } from './title/TitleLead.tsx';
import { useScene } from './scene/useScene.ts';
import { AudioSettings } from './audio/AudioSettings.tsx';
import { FxPlayer } from './scene/FxPlayer.tsx';
import { AssetStatus } from './scene/AssetStatus.tsx';
import { AssetsScreen } from './scene/AssetsScreen.tsx';
import { director, LAYER } from './scene/director.ts';
import { useUserAssets } from './scene/userAssets.ts';
import { turnMoments } from './scene/moments.ts';
import { AssistantGuide } from './help/AssistantGuide.tsx';
import { HelpPanel } from './help/HelpPanel.tsx';
import { WeekGrowth } from './growth/WeekGrowth.tsx';
import { PracticeResult } from './growth/PracticeResult.tsx';
import { guideLines } from './help/glossary.ts';
import { jobClient, type JobClient } from './ipc/jobs-client.ts';
import type { StudyApi } from './learning/StudyTogether.tsx';
import { relaySql } from './ipc/relay.ts';
import { inTauri } from './ipc/tauri-sql.ts';
import { t } from './i18n/index.ts';
import { tk } from './players/parts.tsx';
import { formatTurn } from './i18n/format.ts';
import { tauriSaveStore, type SaveStore, type SlotName } from './save-slots/store.ts';
import { loadBrowserStore } from './save-slots/browser-store.ts';
import { prepareLearning, settleSpends } from './learning/setup.ts';
import { learningApi } from './learning/api.ts';
import { partnerToName } from './learning/partnerTalk.ts';
import { learningNumbers } from './learning/setup.ts';
import { LETTER_ANSWERS, QuickStudy, TOPIC_COSTS, TopicPicker, TopicShortSheet, type ShortWay, type TopicGate } from './learning/Topics.tsx';
import type { ResourceCounts } from './learning/Resources.tsx';
import { partnerLine, pickBy } from './learning/partnerLines.ts';
import relationshipJson from '../../../content/relationship.json';
import { buyWithEtoiles, usesApi } from './learning/uses.ts';
import { audioAvailable, speak } from './learning/speech.ts';
import { PressConference } from './stage/Press.tsx';
import { Vocabulary, type Voice } from './learning/Vocabulary.tsx';
import { CollabArtContext, collabKeys } from './learning/CollabSheet.tsx';

const VOICE: Voice = { available: audioAvailable, speak: (text) => speak(text) };
import { ClubName } from './screens/ClubName.tsx';
import { CharacterSettings } from './screens/CharacterSettings.tsx';
import { DIFFICULTIES, talkIsShort } from '@etoile/core';
import { RECOMMEND_CONFIG } from './stage/recommend.ts';
import { Stage, StagePicture } from './stage/Stage.tsx';
import { EventPlayer, eventFigure } from './stage/EventPlayer.tsx';
import { Characters } from './characters/Characters.tsx';
import { Icon } from './ui/icons/index.ts';
import { Button, Segmented, Toggle } from './ui/controls.tsx';
import { NewGame, type NewGameChoice } from './screens/NewGame.tsx';
import { SlotList } from './screens/SlotList.tsx';
import { DataTransfer } from './transfer/DataTransfer.tsx';
import { Tabs } from './ui/Tabs.tsx';
import { tapProps } from './ui/feel.ts';
import { tauriTransfer } from './transfer/api.ts';
import { Layout, type Section } from './screens/Layout.tsx';
import { Dashboard } from './screens/Dashboard.tsx';
import type {
  AdvanceData,
  GrowthUp,
  PracticeDay,
  TutorialData,
  CalendarData,
  StageData,
  AlbumData,
  MemorialData,
  MemorialNotice,
  PartnerData,
  ActionData,
  EventOutcome,
  EventView,
  ReplayData,
  CharactersData,
  DashboardData,
  DayData,
  DepthData,
  GameplanData,
  PracticeData,
  ContractsData,
  FreeAgentsData,
  TradeData,
  ScoutingData,
  FinanceData,
  HistoryData,
  LeagueData,
  StaffData,
  DraftData,
  MatchReportData,
  VisualData,
  VisualStatusData,
  MatchStartData,
  MatchKeysData,
  ScheduleData,
  PlaybookData,
  RosterData,
  SceneCharacterView,
  SceneLetterView,
  DelegateItem,
} from './ipc/protocol.ts';
import { Gameplan } from './tactics/Gameplan.tsx';
import { MatchViewer } from './match/MatchViewer.tsx';
import { MatchKeys } from './match/MatchKeys.tsx';
import { PagedFlow } from './ui/PagedFlow.tsx';
import { MatchReport } from './match/MatchReport.tsx';
import { Schedule } from './match/Schedule.tsx';
import { Scouting } from './tactics/Scouting.tsx';
import { Playbook } from './tactics/Playbook.tsx';
import { DepthChart } from './players/DepthChart.tsx';
import { Roster } from './players/Roster.tsx';
import { PlayerDetail } from './players/PlayerDetail.tsx';
import type { VisualActions } from './players/VisualTab.tsx';
import { VisualStatus } from './players/VisualStatus.tsx';
import { saveMainFromFile } from './players/BulkAdd.tsx';
import { freshHashes, unlockOf, useUnlock } from './ui/unlock.tsx';
import { DelegateSettings } from './screens/DelegateSettings.tsx';
import { useArt, wholeUrl } from './art/library.ts';
import { refreshHomeCollab } from './home/background.ts';
import { AlbumCollabContext, type AlbumCollabApi } from './album/AlbumCollab.tsx';
import { SceneCharactersContext } from './album/ScenePhotos.tsx';
import { Practice } from './training/Practice.tsx';
import { Contracts } from './contracts/Contracts.tsx';
import { FreeAgents } from './contracts/FreeAgents.tsx';
import { Trades } from './contracts/Trades.tsx';
import { ScoutingDraft, type ScoutingTab } from './scouting/ScoutingDraft.tsx';
import { Finance } from './finance/Finance.tsx';
import { Staff } from './finance/Staff.tsx';
import { League } from './league/League.tsx';
import { History } from './history/History.tsx';

/** The sections that have a screen so far (docs/06 §3; the rest come with T3-05 and later). */
const AVAILABLE: ReadonlySet<Section> = new Set([
  'DASHBOARD',
  'ROSTER',
  'TACTICS',
  'TRAINING',
  'MATCHES',
  'CONTRACTS',
  'SCOUTING',
  'FINANCE',
  'VOCABULARY',
  'CHARACTERS',
  'SETTINGS',
]);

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

type TacticsSub = 'gameplan' | 'playbook' | 'scouting';
const TACTICS_SUBS: readonly TacticsSub[] = ['gameplan', 'playbook', 'scouting'];

type Screen =
  | { readonly name: 'title' }
  | { readonly name: 'newGame' }
  | { readonly name: 'load' }
  | { readonly name: 'transfer' }
  | {
      readonly name: 'game';
      readonly section: Section;
      readonly slots?: 'save' | 'load';
      /** The player open in the detail (roster). */
      readonly player?: string;
      /** The section's sub-screen (roster: list / depth; tactics: gameplan / playbook / scouting). */
      readonly sub?: 'card' | 'list' | 'album' | 'depth' | 'visual' | 'contracts' | 'fa' | 'trade' | 'money' | 'staff' | 'detail' | 'assets' | 'assetStatus' | ScoutingTab | TacticsSub;
    };

/** The recollection (docs/02 §11.12): the event as it was read, with no effect. */
function Replay({ data, club, onClose }: { data: ReplayData; club: DashboardData['user'] | undefined; onClose: () => void }) {
  const [line, setLine] = useState<string | undefined>(undefined);
  const who = eventFigure(data, line);
  return (
    <section className="stage replay" aria-label={t('event.replay')}>
      <div className="stage-middle">
        <div className="stage-picture">{who && club ? <StagePicture who={who} club={club} /> : null}</div>
      </div>
      <EventPlayer title={data.title} lines={[...data.scenes, ...data.after]} busy={false} onSpeaker={setLine} onClose={onClose} />
    </section>
  );
}

/** The notice of the milestones just reached (T6-13): their memorial prompts wait in the album. */
function memorialNotice(list: readonly MemorialNotice[]): string {
  const what = list.map((m) => t(`memorial.kind.${m.kind}`) + (m.names.length ? `（${m.names.join('・')}）` : '')).join('、');
  return t('memorial.reached', { what });
}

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
  const learning = useMemo(() => (store?.learning ? learningApi(store.learning, undefined, store.executor) : null), [store]);
  // The layout check's and the screenshots' hooks (T12-11), in the development server only.
  useEffect(() => {
    if (import.meta.env.DEV && store?.learning) void import('./dev/hooks.ts').then((m) => m.installDevHooks(store.learning, store.executor));
  }, [store]);
  /**
   * The learning partner (T12-07): learning.db's choice (every save shares it), given to the open
   * save; a partner this save named before is moved into learning.db once.
   */
  const loadPartner = async (): Promise<PartnerData> => {
    if (!jobs) throw new Error('no game');
    const key = learning ? await learning.partner() : undefined;
    const d = (await jobs.run({ kind: 'partner', ...(key !== undefined ? { character: key } : {}) })).data;
    // Never chosen (T17-07): the old save's partner, else the lead (Eva). 「なし」 is a choice kept.
    const pick = learning && key === null ? partnerToName(key, await learning.partnerChosen(), d.legacy) : undefined;
    if (learning && pick) {
      await learning.setPartner(pick);
      return (await jobs.run({ kind: 'partner', character: pick })).data;
    }
    return d;
  };
  const [jobs, setJobs] = useState<JobClient | null>(null);
  // Using learning points in the open game (T5-08): learning.db here, the effect in the worker.
  const uses = useMemo(
    () =>
      store?.learning && jobs
        ? usesApi(store.learning, store.executor, {
            uses: async () => (await jobs.run({ kind: 'learningUses' })).data,
            spend: async (job) => {
              const r = await jobs.run(job);
              return { ok: r.ok, ...(r.reason !== undefined ? { reason: r.reason } : {}), ...(r.growth ? { growth: r.growth } : {}) };
            },
          })
        : null,
    [store, jobs],
  );
  const [screen, setScreen] = useState<Screen>({ name: 'title' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The simulation worker could not load (T10-01): nothing can be calculated until a reload. */
  const [broken, setBroken] = useState<string | null>(null);
  // The background follows the screen's shape (AS-12): portrait pictures first on a tall screen.
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const q = matchMedia('(orientation: portrait)');
    const set = () => director.setScreen(q.matches ? 'portrait' : 'landscape');
    set();
    q.addEventListener?.('change', set);
    return () => q.removeEventListener?.('change', set);
  }, []);
  const [data, setData] = useState<DashboardData | null>(null);
  const [calendar, setCalendar] = useState<CalendarData | null>(null);
  const [stage, setStage] = useState<StageData | null>(null);
  const [album, setAlbum] = useState<AlbumData | null>(null);
  const [memorials, setMemorials] = useState<MemorialData | null>(null);
  const [partner, setPartner] = useState<PartnerData | null>(null);
  // The learning calendar follows the save's date (ADR-026): the days it moved on, counted once.
  const gameDate = stage?.calendar.date ?? calendar?.date;
  useEffect(() => {
    if (gameDate && learning) void learning.sync();
  }, [gameDate, learning]);
  // Studying together (T17-03): the open save's mains and settings; the club's colours for the portraits.
  const studyClub = data?.user;
  const study = useMemo<StudyApi | null>(
    () =>
      jobs && studyClub
        ? { club: studyClub, load: async (character?: string) => (await jobs.run({ kind: 'studyData', ...(character ? { character } : {}) })).data }
        : null,
    [jobs, studyClub],
  );
  /** A's line with a learned word (T6-14; every event with a unique character in A since T15-07). */
  const [partnerSay, setPartnerSay] = useState<string | undefined>(undefined);
  /** The words of the topics last used (an action's event says one of them first, T15-07). */
  const topicWords = useRef<readonly string[]>([]);
  const wordEvent = stage?.event?.wordLine ? stage.event : undefined;
  useEffect(() => {
    setPartnerSay(undefined);
    const ev = wordEvent;
    const a = ev?.cast['A'];
    if (!ev || !a?.key || !learning) return;
    const fromTopic = topicWords.current;
    topicWords.current = [];
    void (async () => {
      const topicItems = fromTopic.length ? await learning.itemsOf(fromTopic) : [];
      const pool = topicItems.length ? topicItems : await learning.learned(10);
      const word = pickBy(pool, ev.id);
      const tpl = pickBy(relationshipJson.partner.lines.EVENT, ev.id);
      const line = word && tpl ? partnerLine(tpl, word) : undefined;
      setPartnerSay(line);
      // Her pair word book (docs/02 §10.12 の5): the word, her line, the scene's title.
      if (word && line) await learning.recordPairWords(a.key!, a.name, [{ itemId: word.id, line, sceneTitle: ev.title }]);
    })().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wordEvent?.id, learning]);
  const [outcome, setOutcome] = useState<{ outcome: EventOutcome; cast: EventView['cast']; place?: string } | null>(null);
  const [replay, setReplay] = useState<ReplayData | null>(null);
  const [characters, setCharacters] = useState<CharactersData | null>(null);
  /** The team's order last shown (the detail's arrows, T12-14). */
  const [rosterOrderIds, setRosterOrderIds] = useState<readonly string[]>([]);
  const [roster, setRoster] = useState<RosterData | null>(null);
  const [depth, setDepth] = useState<DepthData | null>(null);
  const [playbook, setPlaybook] = useState<PlaybookData | null>(null);
  const [gameplan, setGameplan] = useState<GameplanData | null>(null);
  const [practice, setPractice] = useState<PracticeData | null>(null);
  const [contracts, setContracts] = useState<ContractsData | null>(null);
  const [freeAgents, setFreeAgents] = useState<FreeAgentsData | null>(null);
  const [trades, setTrades] = useState<TradeData | null>(null);
  const [scouting, setScouting] = useState<ScoutingData | null>(null);
  const [finance, setFinance] = useState<FinanceData | null>(null);
  const [staff, setStaff] = useState<StaffData | null>(null);
  const [league, setLeague] = useState<LeagueData | null>(null);
  const [history, setHistory] = useState<HistoryData | null>(null);
  const [draft, setDraft] = useState<DraftData | null>(null);
  /** The game being watched (T3-09c). */
  const [match, setMatch] = useState<MatchStartData | null>(null);
  /** The schedule and the result open in MATCHES (T3-10). */
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [report, setReport] = useState<MatchReportData | null>(null);
  /** The roster's visual status (T3-13). */
  const [visualStatus, setVisualStatus] = useState<VisualStatusData | null>(null);
  const afterStatus = async (d: VisualStatusData) => {
    setVisualStatus(d);
    if (jobs) setRoster((await jobs.run({ kind: 'roster' })).data);
    return d;
  };
  const previewPlan = useCallback(
    async (plan: GameplanData['plan']) =>
      (await jobs!.run({ kind: 'gameplanPreview', plan })).preview,
    [jobs],
  );
  const art = useArt();
  const unlock = useUnlock();
  // The assets the user imported (AS-13): first for their key in every scene.
  useUserAssets(art);
  // The home's collaboration art (T12-10): today's picture and the fixed one, from learning.db.
  useEffect(() => {
    if (learning) void refreshHomeCollab(learning, (h) => art.collabUrl(h)).catch(() => undefined);
  }, [learning, art]);
  /** The visual tab's jobs per player (T3-12); a change refreshes the roster. */
  const visualActions = useMemo(() => {
    const cache = new Map<string, VisualActions>();
    return (player: string): VisualActions | undefined => {
      if (!jobs) return undefined;
      let a = cache.get(player);
      if (!a) {
        const after = async (d: VisualData) => {
          setRoster((await jobs.run({ kind: 'roster' })).data);
          return d;
        };
        a = {
          load: async () => (await jobs.run({ kind: 'visual', player })).data,
          save: async (slots) => {
            // T21-02: a picture the character never had opens at the UNLOCK tier.
            const before = (await jobs.run({ kind: 'visual', player })).data.history;
            const d = await after((await jobs.run({ kind: 'saveVisual', player, slots })).data);
            unlock(unlockOf(freshHashes(before, slots).map((h) => wholeUrl(art, h))));
            return d;
          },
          restore: async (slot, version) =>
            after((await jobs.run({ kind: 'restoreVisual', player, slot, version })).data),
          clear: async () => after((await jobs.run({ kind: 'clearVisual', player })).data),
          saveAppearance: async (appearance, memo) =>
            after((await jobs.run({ kind: 'saveAppearance', player, appearance, memo })).data),
        };
        cache.set(player, a);
      }
      return a;
    };
  }, [jobs, art, unlock]);
  /** The working file holds a game (title 「つづきから」). */
  const [resumable, setResumable] = useState<string | null>(null);

  useEffect(() => {
    let w: Worker | null = null;
    let live = true;
    makeStore().then(
      (s) => {
        if (!live) return;
        w = makeWorker();
        relaySql(w, s.executor);
        setStore(s);
        setJobs(jobClient(w, (e) => live && setBroken(e.message)));
        // learning.db (T5-04): ready before the learning screen is used; a failure is shown there.
        if (s.learning) void prepareLearning(s.learning, now()).catch((e: unknown) => console.error('learning.db', e));
        // The working file from the last session (docs/02 §13): offer to continue it.
        // A save of Phase 4–5 is refused (ADR-008); a Phase 6 one is brought up to this build.
        s.openGame(false)
          .then(() => migrate(s.executor))
          .then(() => saveSummary(s.executor))
          .then(
            (sum) => live && setResumable(sum ? sum.team : null),
            (e: unknown) => {
              if (!live) return;
              setResumable(null);
              if (e instanceof OldFormatError) setError(t('app.oldFormat'));
            },
          );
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
      setError(e instanceof OldFormatError ? t('app.oldFormat') : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const startNewGame = (c: NewGameChoice) =>
    run(async () => {
      await store!.openGame(true);
      await jobs!.run({
        kind: 'newGame',
        masterSeed: newSeed(),
        difficulty: c.difficulty,
        nickname: c.nickname,
        settings: c.character,
        now: now(),
        start: 'O1',
      });
      // Autosave at the start (docs/02 §13: the week's start; a new game starts one).
      await store!.save('auto');
      await openGame();
    });

  /** Shows the open game: reads the dashboard and goes to it. */
  const openGame = useCallback(async () => {
    if (store?.learning) await settleSpends(store.learning, store.executor, now()).catch((e: unknown) => console.error('learning spends', e));
    const r = await jobs!.run({ kind: 'dashboard' });
    setData(r.data);
    setCalendar((await jobs!.run({ kind: 'calendar' })).data);
    setStage((await jobs!.run({ kind: 'stage' })).data);
    setTutorial((await jobs!.run({ kind: 'tutorial' })).data);
    setRoster(null);
    setVisualStatus(null);
    setDepth(null);
    setPlaybook(null);
    setGameplan(null);
    setSchedule(null);
    setReport(null);
    setScreen({ name: 'game', section: 'DASHBOARD' });
  }, [jobs, store, now]);

  /** Watches the next game: autosave first (docs/02 §13), then the first half. */
  /** 「次へ進む」 (T4-01): the rest of the turn, then the dashboard again; autosave after. */
  const [notice, setNotice] = useState<string | null>(null);
  // 「今週の成長」 after a turn (T10-08).
  const [growth, setGrowth] = useState<readonly GrowthUp[] | null>(null);
  /** A practice day's rises (T12-05), when no week ended with it. */
  const [dayGrowth, setDayGrowth] = useState<{ ups: readonly GrowthUp[]; day?: PracticeDay } | null>(null);
  /** The tutorial (T7-04): the guides seen; the help panel open (its first tab). */
  const [tutorial, setTutorial] = useState<TutorialData | null>(null);
  const [help, setHelp] = useState<'screen' | 'glossary' | null>(null);
  /** A screen's guide when it has not been read and the guides show (the first season, or asked again). */
  const guideFor = (screen: string): readonly string[] | undefined =>
    tutorial?.active && !tutorial.seen.includes(screen) ? guideLines(screen) : undefined;
  const seen = (screen: string) =>
    void jobs?.run({ kind: 'tutorialSeen', screen }).then((r) => setTutorial(r.data), (e: unknown) => console.error('tutorial', e));
  /** After a turn's processing (the old 「次へ進む」 or a day that crossed a turn): the notices and fresh screens. */
  const afterTurn = async (r: AdvanceData) => {
      const lines = [
        t('dash.advanced', { from: formatTurn(r.from), to: formatTurn(r.to), n: r.played }),
        ...(r.champion ? [t('dash.champion', { team: r.champion })] : []),
        ...(r.newYear ? [t('dash.newYear', { year: r.year })] : []),
        ...(r.signed?.length ? [t('dash.signed', { names: r.signed.join(t('list.sep')) })] : []),
        ...(r.tradeOffers ? [t('dash.tradeOffers', { n: r.tradeOffers })] : []),
        ...(r.staffLeft ? [t('dash.staffLeft', { names: r.staffLeft.join(t('list.sep')) })] : []),
        ...(r.emergencySigned ? [t('dash.emergencySigned', { names: r.emergencySigned.join(t('list.sep')) })] : []),
        ...(r.hallOfFame ? [t('dash.hallOfFame', { names: r.hallOfFame.join(t('list.sep')) })] : []),
        ...(r.cutdown
          ? [t('dash.cutdown', { released: r.cutdown.released.join(t('list.sep')) || t('list.none'), practice: r.cutdown.practice.join(t('list.sep')) || t('list.none') })]
          : []),
        ...(r.abilities ?? []).map((x) => tk(`dash.ability.${x.kind}`, { name: x.name, ability: x.ability, from: x.from ?? '' })),
        ...(r.retired?.length
          ? [t('dash.retired', {
                names: r.retired.map((x) => t('dash.retiredOne', { name: x.name, age: x.age })).join(t('list.sep')),
              })]
          : []),
      ];
      setNotice(lines.join(' '));
      if (r.growth?.length) setGrowth(r.growth);
      // The turn's moments over the screen (T7-03): an ability in gold, a title, a playoff berth.
      for (const m of turnMoments(r, data?.user.abbr)) director.cue('milestone', { event: m.event }, m.detail);
      setData((await jobs!.run({ kind: 'dashboard' })).data);
      setRoster(null);
      setSchedule(null);
      setPractice(null);
      setContracts(null);
      setFreeAgents(null);
      setTrades(null);
      setScouting(null);
      setDraft(null);
      setFinance(null);
      setStaff(null);
      setLeague(null);
      setHistory(null);
      await store!.save('auto');
  };

  const advance = (auto: boolean) =>
    run(async () => {
      await afterTurn((await jobs!.run({ kind: 'advanceTurn', auto })).data);
      setCalendar((await jobs!.run({ kind: 'calendar' })).data);
      setStage((await jobs!.run({ kind: 'stage' })).data);
    });

  /** A day on, or 「次の予定へ」 (T6-03). */
  const day = (next: () => Promise<DayData>) =>
    run(async () => {
      const d = await next();
      setCalendar(d.calendar);
      if (d.turn) await afterTurn(d.turn);
      else setNotice(null);
      if (d.filed) setNotice((n) => (n ? `${n} ${t('letters.filed')}` : t('letters.filed')));
      if (!d.turn?.growth?.length && d.practice?.length) setDayGrowth({ ups: d.practice, ...(d.practiceDay ? { day: d.practiceDay } : {}) });
      if (d.memorials) {
        const text = memorialNotice(d.memorials);
        setNotice((n) => (n ? `${n} ${text}` : text));
      }
      setStage((await jobs!.run({ kind: 'stage' })).data);
    });

  /**
   * The study day (T23-03, docs/02 §10.14): studying in an action slot ends the day; the game goes
   * to the next day's first slot (the same path as REST). `home`: from 「今日はここまで」, to the home.
   */
  const studyDay = (home: boolean) => {
    if (home) setScreen({ name: 'game', section: 'DASHBOARD' });
    void day(async () => (await jobs!.run({ kind: 'studyDay' })).data);
  };

  /** A talk, a session or a choice (T6-09): the event to play, or what came of it and the day on. */
  const act = (job: () => Promise<ActionData>) =>
    run(async () => {
      const cast = stage?.event?.cast ?? {};
      const r = await job();
      const place = r.place ?? stage?.event?.location;
      if (r.outcome) setOutcome({ outcome: r.outcome, cast: r.event?.cast ?? r.cast ?? cast, ...(place ? { place } : {}) });
      if (r.day) {
        setCalendar(r.day.calendar);
        if (r.day.turn) await afterTurn(r.day.turn);
        else setNotice(null);
        if (!r.day.turn?.growth?.length && r.day.practice?.length) setDayGrowth({ ups: r.day.practice, ...(r.day.practiceDay ? { day: r.day.practiceDay } : {}) });
        if (r.day.memorials) {
          const text = memorialNotice(r.day.memorials);
          setNotice((n) => (n ? `${n} ${text}` : text));
        }
      }
      setStage((await jobs!.run({ kind: 'stage' })).data);
    });

  /** Topics (ADR-021, T15-02): what learning.db holds (read again on each screen), and the 「あと n 問」 flow. */
  const [topics, setTopics] = useState<TopicState | null>(null);
  const [topicFlow, setTopicFlow] = useState<{ readonly step: 'SHEET' | 'STUDY'; readonly action: TopicAction; readonly toGo: number; readonly way: ShortWay; readonly go: () => void } | null>(null);
  // Today's cards left (the home's recommendation, T18-03): read with the topics.
  const [cardsLeft, setCardsLeft] = useState(0);
  // What a study day would bring (T23-03): the same view and course the all course uses.
  const [studyPv, setStudyPv] = useState<StudyDayPreview | undefined>(undefined);
  useEffect(() => {
    if (learning) void learning.topics().then(setTopics, () => {});
    if (learning)
      void learning.today(false).then(
        (d) => {
          setCardsLeft(d.due.length + d.fresh.length);
          setStudyPv(studyDayPreview(d));
        },
        () => {},
      );
  }, [learning, screen, stage?.calendar.date]);
  /**
   * Runs `go` when the action's topics are held; else the sheet 「あと n 問」 (the short study of
   * today's cards, five new cards for today, or 「明日また」), and `go` once they are.
   * @see docs/02 §10.12 の1, docs/06 §4.21
   */
  const needTopics = (action: TopicAction, go: () => void) => {
    if (!learning) return go();
    void (async () => {
      const s = await learning.topics();
      setTopics(s);
      const cost = TOPIC_COSTS[action];
      if (s.held.length >= cost) return go();
      // The short talk without topics (T19-04, docs/02 §17.2): once a day instead of 「あと n 問」.
      if (action === 'TALK' && talkIsShort(s.held.length, RECOMMEND_CONFIG, stage?.shortTalk)) return go();
      const today = await learning.today(false);
      const way: ShortWay = today.due.length + today.fresh.length > 0 ? 'STUDY' : 'ADD_NEW';
      setTopicFlow({ step: 'SHEET', action, toGo: answersToGo({ progress: s.progress, held: s.held.length }, cost, learningNumbers.topics), way, go });
    })().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };
  // Whether a card was ever answered (the first hour's study step, T22-05); read again as the topics change.
  const [studied, setStudied] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    if (!learning) return;
    void learning.stats().then((st) => setStudied(st.byMode.some((m) => m.reviews > 0)), () => {});
  }, [learning, topics]);
  // The resource screen (T22-04): learning.db's wallet, tickets and topics, the save's knacks.
  const resources = async (): Promise<ResourceCounts> => {
    const [today, collab, top, kn] = await Promise.all([learning!.today(false), learning!.collab(), learning!.topics(), jobs!.run({ kind: 'knackSummary' })]);
    return {
      topics: { held: top.held.length, cap: top.cap, perTopic: top.perTopic, progress: top.progress },
      points: today.wallet.PT,
      etoiles: today.wallet.ETOILE,
      tickets: { held: collab.tickets.length, points: collab.points, perTicket: collab.perTicket },
      knacks: { levels: kn.levels, players: kn.players },
    };
  };
  const topicGate: TopicGate | undefined = learning && topics ? { state: topics, need: needTopics, cardsLeft, resources, ...(studyPv ? { studyDay: studyPv } : {}) } : undefined;
  /**
   * An action that uses topics: they are used first in learning.db, and given back when the game
   * refuses the action (ADR-021: no two-phase spend). Without learning.db, none are used.
   */
  const spend = (action: TopicAction, job: (genre?: string, short?: boolean) => Promise<ActionData>, partner?: string) => {
    const go = (first?: number) =>
      act(async () => {
        const used = learning ? await learning.useTopics(TOPIC_COSTS[action], action, await gameKey(store!.executor), first) : null;
        if (learning && !used) throw new Error(t('topics.shortTitle'));
        topicWords.current = used ? used.flatMap((u) => u.words) : [];
        try {
          // The chosen topic's genre (T15-08): a liked one makes her affinity a size larger.
          return await job(used?.[0]?.genre ?? undefined);
        } catch (e) {
          if (used) await learning!.returnTopics(used.map((u) => u.topicId));
          throw e;
        } finally {
          if (learning) await learning.topics().then(setTopics, () => {});
        }
      });
    // A talk or an outing chooses its topic (T15-08) when the held ones differ: her liked genres first.
    if (!learning || (action !== 'TALK' && action !== 'OUTING')) {
      go();
      return;
    }
    void (async () => {
      const s = await learning.topics();
      // The short talk (T19-04): no topic used; the same check as the tile's preview.
      if (action === 'TALK' && talkIsShort(s.held.length, RECOMMEND_CONFIG, stage?.shortTalk)) {
        act(async () => {
          topicWords.current = [];
          return job(undefined, true);
        });
        return;
      }
      if (s.held.length < 2 || new Set(s.held.map((x) => x.genre ?? '')).size < 2) {
        go();
        return;
      }
      const who = partner ?? stage?.character?.playerId;
      const likes = who ? ((await jobs!.run({ kind: 'topicLikes' })).data.likes[who] ?? []) : [];
      const items = await learning.itemsOf(s.held.flatMap((x) => x.words));
      setTopicPick({ held: s.held, likes, lemmas: new Map(items.map((x) => [x.id, x.lemma])), go });
    })().catch(() => go());
  };
  const [topicPick, setTopicPick] = useState<{ readonly held: readonly Topic[]; readonly likes: readonly string[]; readonly lemmas: ReadonlyMap<string, string>; readonly go: (first?: number) => void } | null>(null);

  /** The press conference after the last game (T15-09); the voice when the device has one. */
  const [pressOpen, setPressOpen] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  useEffect(() => {
    void audioAvailable().then(setCanSpeak, () => setCanSpeak(false));
  }, []);
  const reloadStage = () => run(async () => setStage((await jobs!.run({ kind: 'stage' })).data));

  /**
   * The week's learning tailwind (T19-05, docs/02 §17.2): when the save's week has none yet, its
   * share is drawn from learning.db and kept in the save (given back when the save refuses).
   */
  const [twStock, setTwStock] = useState<{ readonly stock: number; readonly pct: number } | null>(null);
  const charging = useRef(false);
  const twOpen = stage?.tailwind?.charged === false;
  useEffect(() => {
    if (!twOpen || !learning || !jobs || charging.current) return;
    charging.current = true;
    void (async () => {
      const d = await learning.drawTailwind();
      if (d.use <= 0) return;
      const r = (await jobs.run({ kind: 'setTailwind', answers: d.use, pct: d.pct })).data;
      if (!r.accepted) await learning.returnTailwind(d.use);
      const tw = r.tailwind;
      if (tw) setStage((s) => (s ? { ...s, tailwind: tw } : s));
    })()
      .catch(() => {})
      .finally(() => {
        charging.current = false;
      });
  }, [twOpen, stage?.calendar.date, learning, jobs]);

  /** A locked scene or a letter being opened (T15-03): its answers first, then it plays on the stage. */
  const [sceneFlow, setSceneFlow] = useState<{ readonly id: number; readonly place?: string } | null>(null);
  const [letters, setLetters] = useState<readonly SceneLetterView[]>([]);
  const openScene = (id: number) =>
    run(async () => {
      await jobs!.run({ kind: 'openScene', id });
      setScreen({ name: 'game', section: 'DASHBOARD' });
      setStage((await jobs!.run({ kind: 'stage' })).data);
      setLetters((await jobs!.run({ kind: 'letters' })).data.letters);
    });

  // 「今日の鍵」 (T20-01): the three cards first; a card (or none) and then the game.
  const [keys, setKeys] = useState<MatchKeysData | null>(null);
  const watch = () =>
    run(async () => {
      setNotice(null);
      setKeys((await jobs!.run({ kind: 'matchKeys' })).data);
    });
  const startWith = (key: string | null) =>
    run(async () => {
      await jobs!.run({ kind: 'chooseMatchKey', key });
      setKeys(null);
      await store!.save('auto');
      setMatch((await jobs!.run({ kind: 'matchStart' })).data);
    });

  const loadSlot = async (slot: SlotName) => {
    await store!.load(slot);
    await migrate(store!.executor);
    if (!(await saveSummary(store!.executor))) throw new Error('no game in the save');
    await openGame();
  };

  const saveSlot = async (slot: SlotName) => {
    await touchSave(store!.executor, now());
    await store!.save(slot);
  };

  // The base scene (docs/12 §5): the title, the office screens, the learning, the draft; the stage and
  // the match put their own scenes over it.
  const baseScene =
    screen.name !== 'game'
      ? 'title'
      : screen.section === 'VOCABULARY'
        ? 'learning'
        : screen.section === 'SCOUTING' && screen.sub === 'draft'
          ? 'draft'
          : stage?.calendar.phase === 'OFFSEASON'
            ? 'offseason'
            : 'office';
  useScene(baseScene, { time: stage?.scene.time ?? 'night' }, LAYER.base);

  const body = (() => {
    if (!store || !jobs) return <p>{t('app.loading')}</p>;
    switch (screen.name) {
      case 'title':
        return (
          <>
          <TitleLead />
          {/* The one main step big at the foot (T11-04): continue, else a new game; the rest beside it. */}
          <nav className="title-menu">
            {resumable && (
              <button type="button" className="primary main-action" disabled={busy} {...tapProps({ disabled: busy, onClick: () => run(openGame) }, 'decide')}>
                <Icon name="play" size={22} /> {t('title.continue', { team: resumable })}
              </button>
            )}
            <button type="button" className={resumable ? '' : 'primary main-action'} {...tapProps({ onClick: () => setScreen({ name: 'newGame' }) }, resumable ? 'tap' : 'decide')}>
              {!resumable && <Icon name="play" size={22} />} {t('title.newGame')}
            </button>
            <button type="button" onClick={() => setScreen({ name: 'load' })}>
              {t('title.load')}
            </button>
            <button type="button" onClick={() => setScreen({ name: 'transfer' })}>
              {t('title.transfer')}
            </button>
          </nav>
          </>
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
      case 'transfer':
        return (
          <DataTransfer
            api={inTauri() ? tauriTransfer() : undefined}
            store={store}
            onBack={() => setScreen({ name: 'title' })}
          />
        );
      case 'game': {
        const go = (section: Section) => {
          setScreen({ name: 'game', section });
          if (section === 'ROSTER' && !roster)
            run(async () => setRoster((await jobs.run({ kind: 'roster' })).data));
          if (section === 'TACTICS' && !gameplan)
            run(async () => setGameplan((await jobs.run({ kind: 'gameplan' })).data));
          if (section === 'CONTRACTS')
            run(async () => setContracts((await jobs.run({ kind: 'contracts' })).data));
          // The home is read again (a scene locked or opened meanwhile, T15-03).
          if (section === 'DASHBOARD' && stage) run(async () => setStage((await jobs.run({ kind: 'stage' })).data));
          if (section === 'VOCABULARY')
            run(async () => {
              setPartner(await loadPartner());
              setLetters((await jobs.run({ kind: 'letters' })).data.letters);
            });
          if (section === 'TRAINING')
            run(async () => {
              setPractice((await jobs.run({ kind: 'practice' })).data);
              // The tailwind's stock (T19-05): the learning.db side of the practice screen's line.
              if (learning) setTwStock(await learning.tailwind());
            });
          if (section === 'SCOUTING')
            run(async () => setScouting((await jobs.run({ kind: 'scouting' })).data));
          if (section === 'FINANCE')
            run(async () => setFinance((await jobs.run({ kind: 'finance' })).data));
          if (section === 'LEAGUE') run(async () => setLeague((await jobs.run({ kind: 'league' })).data));
          if (section === 'HISTORY') run(async () => setHistory((await jobs.run({ kind: 'history' })).data));
          if (section === 'CHARACTERS')
            run(async () => {
              setCharacters((await jobs.run({ kind: 'characters' })).data);
              setAlbum((await jobs.run({ kind: 'album' })).data);
              setMemorials((await jobs.run({ kind: 'memorials' })).data);
            });
          if (section === 'MATCHES') {
            setReport(null);
            run(async () => setSchedule((await jobs.run({ kind: 'schedule' })).data));
          }
        };
        const openReport = (matchId: number) =>
          run(async () => setReport((await jobs.run({ kind: 'matchReport', matchId })).data));
        let main;
        if (screen.slots)
          main = (
            <SlotList
              store={store}
              mode={screen.slots}
              onPick={screen.slots === 'save' ? saveSlot : loadSlot}
              onBack={() => go('SETTINGS')}
            />
          );
        else if (screen.section === 'SETTINGS' && screen.sub === 'assets')
          main = <AssetsScreen onBack={() => go('SETTINGS')} onStatus={() => setScreen({ name: 'game', section: 'SETTINGS', sub: 'assetStatus' })} />;
        else if (screen.section === 'SETTINGS' && screen.sub === 'assetStatus')
          main = <AssetStatus onBack={() => go('SETTINGS')} />;
        else if (screen.section === 'SETTINGS')
          main = (
            <section className="settings ds-settings">
              <h2>{t('settings.heading')}</h2>
              <AudioSettings />
              <AccessibilitySettings />
              <Button className="settings-assets" onClick={() => setScreen({ name: 'game', section: 'SETTINGS', sub: 'assets' })}>
                {t('assetLib.open')}
              </Button>
              {/* The tutorial again, the glossary (T7-04, docs/02 §15). */}
              <div className="actions">
                <Button disabled={busy} onClick={() => void run(async () => setTutorial((await jobs.run({ kind: 'tutorialReset' })).data))}>
                  {t('settings.tutorial')}
                </Button>
                <Button onClick={() => setHelp('glossary')}>{t('settings.glossary')}</Button>
              </div>
              {tutorial?.active && tutorial.seen.length === 0 && <p className="help">{t('settings.tutorialDone')}</p>}
              {calendar && (
                <Toggle
                  label={t('settings.passGameDays')}
                  checked={calendar.passGameDays}
                  disabled={busy}
                  onChange={(on) => {
                    const value = on ? '1' : '0';
                    void run(async () => setCalendar((await jobs.run({ kind: 'setSetting', key: 'passGameDays', value })).data));
                  }}
                />
              )}
              {calendar && (
                // The press conference's questions (T20-04): 1 by default, 3 here; the scoring is the same.
                <Toggle
                  label={t('settings.pressQuestions')}
                  checked={calendar.pressQuestions === 3}
                  disabled={busy}
                  onChange={(on) => {
                    const value = on ? '3' : '1';
                    void run(async () => setCalendar((await jobs.run({ kind: 'setSetting', key: 'pressQuestions', value })).data));
                  }}
                />
              )}
              {calendar && (
                // The first hour's guide (T22-05): off here; the home's recommendation is the usual one then.
                <Toggle
                  label={t('settings.skipGuide')}
                  checked={calendar.skipGuide}
                  disabled={busy}
                  onChange={(on) => {
                    void run(async () => {
                      setCalendar((await jobs.run({ kind: 'setSetting', key: 'skipGuide', value: on ? '1' : '0' })).data);
                      setStage((await jobs.run({ kind: 'stage' })).data);
                    });
                  }}
                />
              )}
              {stage && (
                <>
                  <h3>{t('settings.character')}</h3>
                  <CharacterSettings
                    value={stage.settings}
                    busy={busy}
                    onChange={(v) =>
                      run(async () => {
                        for (const key of ['fanService', 'romance', 'display', 'partners'] as const)
                          if (v[key] !== stage.settings[key]) await jobs.run({ kind: 'setSetting', key, value: String(v[key]) });
                        setStage((await jobs.run({ kind: 'stage' })).data);
                      })
                    }
                  />
                  {/* T21-05: what is left to Hélène, per item. */}
                  <h3>{t('delegate.title')}</h3>
                  <DelegateSettings
                    value={stage.settings.delegate}
                    busy={busy}
                    onChange={(item, on) => run(async () => setStage((await jobs.run({ kind: 'setDelegate', item, on })).data))}
                  />
                  {/* The difficulty (T12-16): a switch of the four instead of a pull-down; the chosen one's line below. */}
                  <fieldset className="settings-difficulty">
                    <legend>{t('settings.difficulty')}</legend>
                    <Segmented
                      label={t('settings.difficulty')}
                      options={DIFFICULTIES.map((d) => ({ id: d, label: t(`difficulty.${d}`), disabled: busy }))}
                      value={stage.settings.difficulty}
                      onChange={(d) =>
                        run(async () => {
                          await jobs.run({ kind: 'setSetting', key: 'difficulty', value: d });
                          setStage((await jobs.run({ kind: 'stage' })).data);
                        })
                      }
                    />
                    <p className="help">{t(`difficulty.${stage.settings.difficulty}.desc`)}</p>
                  </fieldset>
                </>
              )}
              {data && (
                <ClubName
                  current={data.user.name}
                  busy={busy}
                  onRename={(nickname) => run(async () => setData((await jobs.run({ kind: 'renameClub', nickname })).data))}
                />
              )}
              <div className="actions">
                <Button variant="secondary" onClick={() => setScreen({ name: 'game', section: 'SETTINGS', slots: 'save' })}>
                  {t('settings.save')}
                </Button>
                <Button variant="secondary" onClick={() => setScreen({ name: 'game', section: 'SETTINGS', slots: 'load' })}>
                  {t('settings.load')}
                </Button>
                <Button
                  onClick={() => {
                    if (data) setResumable(data.user.name);
                    setScreen({ name: 'title' });
                  }}
                >
                  {t('settings.toTitle')}
                </Button>
              </div>
            </section>
          );
        else if (screen.section === 'ROSTER') {
          const sub = screen.sub ?? 'card';
          const p = screen.player && roster?.players.find((x) => x.id === screen.player);
          const openSub = (x: 'card' | 'list' | 'depth' | 'visual') => {
            setScreen({ name: 'game', section: 'ROSTER', sub: x });
            if (x === 'depth' && !depth)
              run(async () => setDepth((await jobs.run({ kind: 'depth' })).data));
            if (x === 'visual')
              run(async () => setVisualStatus((await jobs.run({ kind: 'visualStatus' })).data));
          };
          // T12-14: カード／一覧／デプス; the visual setup from the round button beside them.
          const tabs = (
            <div className="team-switch">
              <div role="tablist" className="tabs">
                {(['card', 'list', 'depth'] as const).map((x) => (
                  <button
                    key={x}
                    type="button"
                    role="tab"
                    aria-selected={sub === x && !p}
                    {...tapProps({ onClick: () => openSub(x) })}
                  >
                    {t(`roster.sub.${x}`)}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`ds-picker-round team-visual${sub === 'visual' && !p ? ' on' : ''}`}
                aria-label={t('team.visual')}
                aria-pressed={sub === 'visual' && !p}
                onClick={() => openSub('visual')}
              >
                <Icon name="image" size={22} />
              </button>
            </div>
          );
          const order = rosterOrderIds.length ? rosterOrderIds : (roster?.players.map((x) => x.id) ?? []);
          const at = p ? order.indexOf(p.id) : -1;
          const openPlayer = (id: string) => setScreen({ name: 'game', section: 'ROSTER', ...(sub === 'visual' ? { sub } : sub === 'list' ? { sub } : {}), player: id });
          main =
            sub === 'depth' ? (
              <>
                {tabs}
                {depth ? (
                  <DepthChart
                    data={depth}
                    onAuto={async () => (await jobs.run({ kind: 'autoDepth' })).depth}
                    onSave={async (chart) => {
                      const d = (await jobs.run({ kind: 'saveDepth', depth: chart })).data;
                      setDepth(d);
                      return d;
                    }}
                  />
                ) : (
                  <p>{t('app.loading')}</p>
                )}
              </>
            ) : sub === 'visual' && !p ? (
              <>
                {tabs}
                {visualStatus ? (
                  <VisualStatus
                    data={visualStatus}
                    now={now}
                    onOpen={(id) =>
                      setScreen({ name: 'game', section: 'ROSTER', sub: 'visual', player: id })
                    }
                    actions={{
                      saveSettings: async (settings) =>
                        afterStatus(
                          (await jobs.run({ kind: 'saveVisualSettings', settings })).data,
                        ),
                      bulk: async (items) =>
                        afterStatus((await jobs.run({ kind: 'bulkVisual', items })).data),
                      replace: async (from, to) =>
                        afterStatus((await jobs.run({ kind: 'replaceAsset', from, to })).data),
                    }}
                  />
                ) : (
                  <p>{t('app.loading')}</p>
                )}
              </>
            ) : !roster ? (
              <p>{t('app.loading')}</p>
            ) : p ? (
              <PlayerDetail
                key={p.id}
                p={p}
                club={roster.club}
                onBack={() => (sub === 'list' || sub === 'visual' ? openSub(sub) : go('ROSTER'))}
                {...(at >= 0 ? { index: at, total: order.length } : {})}
                {...(at > 0 ? { onPrev: () => openPlayer(order[at - 1]!) } : {})}
                {...(at >= 0 && at < order.length - 1 ? { onNext: () => openPlayer(order[at + 1]!) } : {})}
                {...(calendar?.actionSlot && !busy
                  ? {
                      onTalk: () => {
                        setScreen({ name: 'game', section: 'DASHBOARD' });
                        spend('TALK', async (genre, short) => (await jobs.run({ kind: 'stageAction', action: 'TALK', partner: p.id, ...(genre ? { genre } : {}), ...(short ? { short } : {}) })).data, p.id);
                      },
                    }
                  : {})}
                topics={topicGate}
                pairWords={learning?.pairWords}
                onAlbum={() => {
                  setScreen({ name: 'game', section: 'CHARACTERS', sub: 'album' });
                  run(async () => {
                    setCharacters((await jobs.run({ kind: 'characters' })).data);
                    setAlbum((await jobs.run({ kind: 'album' })).data);
                  });
                }}
                {...(visualActions(p.id) ? { visual: visualActions(p.id)! } : {})}
                now={now}
                {...(sub === 'visual' ? { initialTab: 'visual' as const } : {})}
                wardrobe={{
                  load: async () => (await jobs.run({ kind: 'wardrobe', player: p.id })).data,
                  dress: async (outfit) => (await jobs.run({ kind: 'setDress', player: p.id, outfit })).data,
                  buy: async (outfit, cost) =>
                    store?.learning
                      ? buyWithEtoiles(store.learning, store.executor, async ({ ref, amount }) => (await jobs.run({ kind: 'buyCostume', ref, player: p.id, outfit, amount })).data, cost)
                      : 'SHORT',
                  etoiles: async () => (learning ? (await learning.today(false)).wallet.ETOILE : null),
                }}
                onKnackFocus={(ability) =>
                  run(async () => {
                    await jobs.run({ kind: 'setKnackFocus', playerId: p.id, ...(ability ? { ability } : {}) });
                    setRoster((await jobs.run({ kind: 'roster' })).data);
                  })
                }
              />
            ) : (
              <>
                {tabs}
                <Roster
                  data={roster}
                  view={sub === 'list' ? 'list' : 'card'}
                  onOpen={(id, ids) => {
                    setRosterOrderIds(ids);
                    openPlayer(id);
                  }}
                  onDropMain={async (id, file) => {
                    const a = visualActions(id);
                    if (a) await saveMainFromFile(art, file, now(), a.save);
                  }}
                />
              </>
            );
        } else if (screen.section === 'TACTICS') {
          const sub = TACTICS_SUBS.includes(screen.sub as TacticsSub)
            ? (screen.sub as TacticsSub)
            : 'gameplan';
          const openSub = (x: TacticsSub) => {
            setScreen({ name: 'game', section: 'TACTICS', sub: x });
            if (x === 'playbook' && !playbook)
              run(async () => setPlaybook((await jobs.run({ kind: 'playbook' })).data));
            if (x !== 'playbook' && !gameplan)
              run(async () => setGameplan((await jobs.run({ kind: 'gameplan' })).data));
          };
          const loading = <p>{t('app.loading')}</p>;
          main = (
            <>
              <div role="tablist" className="tabs">
                {TACTICS_SUBS.map((x) => (
                  <button
                    key={x}
                    type="button"
                    role="tab"
                    aria-selected={sub === x}
                    {...tapProps({ onClick: () => openSub(x) })}
                  >
                    {t(`tactics.sub.${x}`)}
                  </button>
                ))}
              </div>
              {sub === 'playbook' ? (
                playbook ? (
                  <Playbook
                    data={playbook}
                    onSave={async (side, entries) => {
                      const d = (await jobs.run({ kind: 'savePlaybook', side, entries })).data;
                      setPlaybook(d);
                      // The playbook changes what the coach calls.
                      setGameplan(null);
                      return d;
                    }}
                  />
                ) : (
                  loading
                )
              ) : !gameplan ? (
                loading
              ) : sub === 'scouting' ? (
                <Scouting data={gameplan} />
              ) : (
                <Gameplan
                  data={gameplan}
                  onPreview={previewPlan}
                  onSave={async (plan, forOpponent) => {
                    const d = (await jobs.run({ kind: 'saveGameplan', plan, forOpponent })).data;
                    setGameplan(d);
                    return d;
                  }}
                />
              )}
            </>
          );
        } else if (screen.section === 'CONTRACTS') {
          // The item's 「エレーヌに任せる」 switch on its screen (T21-07), the settings' own.
          const delegateOf = (item: DelegateItem) =>
            stage ? { delegate: { on: stage.settings.delegate[item], busy, onChange: (on: boolean) => run(async () => setStage((await jobs.run({ kind: 'setDelegate', item, on })).data)) } } : {};
          const tab = screen.sub === 'fa' || screen.sub === 'trade' ? screen.sub : 'contracts';
          const faTab = tab === 'fa';
          const openTab = (x: 'contracts' | 'fa' | 'trade') => {
            setScreen({ name: 'game', section: 'CONTRACTS', sub: x });
            if (x === 'fa') run(async () => setFreeAgents((await jobs.run({ kind: 'freeAgents' })).data));
            else if (x === 'trade') run(async () => setTrades((await jobs.run({ kind: 'trade' })).data));
            else run(async () => setContracts((await jobs.run({ kind: 'contracts' })).data));
          };
          const tabs = <Tabs tabs={(['contracts', 'fa', 'trade'] as const).map((x) => ({ id: x, label: t(`contracts.tab.${x}`) }))} value={tab} onChange={openTab} />;
          main = tab === 'trade' ? (
            <>
              {tabs}
              {trades ? (
                <Trades
                  data={trades}
                  onPartner={async (partner) => setTrades((await jobs.run({ kind: 'trade', partner })).data)}
                  onEvaluate={async (deal) =>
                    (await jobs.run({ kind: 'tradeEvaluate', partner: trades.partner.team, ...deal })).verdict
                  }
                  onPropose={async (deal) => {
                    const r = await jobs.run({ kind: 'tradePropose', partner: trades.partner.team, ...deal });
                    setTrades(r.data);
                    if (r.verdict.accept) {
                      setContracts(null);
                      setRoster(null);
                    }
                    return r.verdict;
                  }}
                  onRespond={async (trade, accept) => {
                    setTrades((await jobs.run({ kind: 'tradeRespond', trade, accept })).data);
                    setContracts(null);
                    setRoster(null);
                  }}
                />
              ) : (
                <p>{t('app.loading')}</p>
              )}
            </>
          ) : faTab ? (
            <>
              {tabs}
              {freeAgents ? (
                <FreeAgents
                  data={freeAgents}
                  onOffer={async (player, offer) => {
                    const r = await jobs.run({ kind: 'faOffer', player, offer });
                    setFreeAgents(r.data);
                    setContracts(null);
                    setRoster(null);
                    return r.answer;
                  }}
                  onWithdraw={async (player) => setFreeAgents((await jobs.run({ kind: 'faWithdraw', player })).data)}
                  {...delegateOf('FA')}
                />
              ) : (
                <p>{t('app.loading')}</p>
              )}
            </>
          ) : contracts ? (
            <>
            {tabs}
            <Contracts
              data={contracts}
              onOffer={async (player, offer) => {
                const r = await jobs.run({ kind: 'negotiate', player, offer });
                setContracts(r.data);
                return r.answer;
              }}
              onRelease={async (player) => {
                setContracts((await jobs.run({ kind: 'releasePlayer', player })).data);
                setRoster(null);
              }}
              onPractice={async (player, on) => {
                setContracts((await jobs.run({ kind: 'setPractice', player, on })).data);
                setRoster(null);
              }}
              onOption={async (player) => setContracts((await jobs.run({ kind: 'exerciseOption', player })).data)}
              {...delegateOf('CONTRACTS')}
            />
            </>
          ) : (
            <p>{t('app.loading')}</p>
          );
        } else if (screen.section === 'SCOUTING') {
          const tab: ScoutingTab = screen.sub === 'prospects' || screen.sub === 'draft' ? screen.sub : 'scouts';
          main = (
            <ScoutingDraft
              tab={tab}
              onTab={(x) => {
                setScreen({ name: 'game', section: 'SCOUTING', sub: x });
                if (x === 'draft') run(async () => setDraft((await jobs.run({ kind: 'draft' })).data));
                else run(async () => setScouting((await jobs.run({ kind: 'scouting' })).data));
              }}
              scouting={scouting}
              draft={draft}
              onSaveScouts={async (scouts) => setScouting((await jobs.run({ kind: 'saveScouts', scouts })).data)}
              onSaveBoard={async (players) => setScouting((await jobs.run({ kind: 'saveBoard', players })).data)}
              onDraftAdvance={async () => {
                const d = (await jobs.run({ kind: 'draftAdvance' })).data;
                setDraft(d);
                return d.picks.filter((p) => p.player).length;
              }}
              onDraftPick={async (player) => {
                setDraft((await jobs.run({ kind: 'draftPick', player })).data);
                setRoster(null);
                setContracts(null);
              }}
              {...(stage ? { delegate: { on: stage.settings.delegate.DRAFT, busy, onChange: (on: boolean) => run(async () => setStage((await jobs.run({ kind: 'setDelegate', item: 'DRAFT', on })).data)) } } : {})}
            />
          );
        } else if (screen.section === 'FINANCE') {
          const tab = screen.sub === 'staff' ? 'staff' : 'money';
          const financeTabs = (
            <Tabs
              tabs={(['money', 'staff'] as const).map((x) => ({ id: x, label: t(`finance.tab.${x}`) }))}
              value={tab}
              onChange={(x) => {
                setScreen({ name: 'game', section: 'FINANCE', sub: x });
                if (x === 'staff') run(async () => setStaff((await jobs.run({ kind: 'staff' })).data));
                else run(async () => setFinance((await jobs.run({ kind: 'finance' })).data));
              }}
            />
          );
          main = (
            <>
              {financeTabs}
              {tab === 'staff' ? (
                staff ? (
                  <Staff
                    data={staff}
                    onHire={async (id) => setStaff((await jobs.run({ kind: 'hireStaff', staff: id })).data)}
                    onFire={async (id) => setStaff((await jobs.run({ kind: 'fireStaff', staff: id })).data)}
                    onExtend={async (id) => setStaff((await jobs.run({ kind: 'extendStaff', staff: id })).data)}
                  />
                ) : (
                  <p>{t('app.loading')}</p>
                )
              ) : finance ? (
                <Finance
                  data={finance}
                  onUpgrade={async (facility) => setFinance((await jobs.run({ kind: 'upgradeFacility', facility })).data)}
                  onUpgradeRecovery={async () => setFinance((await jobs.run({ kind: 'upgradeRecovery' })).data)}
                  onBudget={async (budget) => setFinance((await jobs.run({ kind: 'setScoutingBudget', budget })).data)}
                />
              ) : (
                <p>{t('app.loading')}</p>
              )}
            </>
          );
        } else if (screen.section === 'LEAGUE')
          main = league ? (
            <League data={league} onClub={async (team) => (await jobs.run({ kind: 'clubPlayers', team })).data} />
          ) : (
            <p>{t('app.loading')}</p>
          );
        else if (screen.section === 'HISTORY')
          main = history ? (
            <History data={history} onClub={(team) => run(async () => setHistory((await jobs.run({ kind: 'history', team })).data))} />
          ) : (
            <p>{t('app.loading')}</p>
          );
        else if (screen.section === 'TRAINING')
          main = practice ? (
            <Practice
              data={practice}
              {...(twStock ? { stock: twStock } : {})}
              onSave={async (plan, menus) => {
                const d = (await jobs.run({ kind: 'savePractice', plan, menus })).data;
                setPractice(d);
                return d;
              }}
            />
          ) : (
            <p>{t('app.loading')}</p>
          );
        else if (screen.section === 'CHARACTERS') main = characters ? <Characters
                key={screen.sub ?? 'list'}
                {...(screen.sub === 'album' ? { initialTab: 'album' as const } : {})}
                data={characters}
                album={album}
                onReplay={(id) => run(async () => setReplay((await jobs.run({ kind: 'replayEvent', id })).data))}
                memorials={memorials}
                memorialActions={{
                  onImage: async (id, hash) => {
                    setMemorials((await jobs.run({ kind: 'setMemorialImage', id, hash })).data);
                    unlock(unlockOf([wholeUrl(art, hash)]));
                    setAlbum((await jobs.run({ kind: 'album' })).data);
                  },
                  onStage: async (id) => setMemorials((await jobs.run({ kind: 'setStageMemorial', id })).data),
                }}
              /> : <p>{t('app.loading')}</p>;
        else if (screen.section === 'VOCABULARY')
          main = learning ? (
            <Vocabulary
              api={learning}
              firstStudy={Boolean(stage?.firstHour?.opening && stage.firstHour.talked && studied === false && stage.settings.display !== 'MINIMAL')}
              // T24-04: the main met in the prologue (else Eva) becomes the partner of the first training.
              firstPartner={stage?.firstHour?.met ?? 'eva'}
              voice={VOICE}
              time={stage?.scene.time}
              uses={uses}
              partner={
                partner && data
                  ? {
                      data: partner,
                      club: data.user,
                      choose: async (character) => {
                        await learning.setPartner(character);
                        setPartner((await jobs.run({ kind: 'setLearningPartner', character })).data);
                      },
                      // One of the club's French speakers, for this save alone: the others have none (T24-02).
                      choosePlayer: async (player) => {
                        await learning.setPartner(null);
                        setPartner((await jobs.run({ kind: 'setLearningPartner', character: null, player })).data);
                      },
                      session: async () => {
                        const r = (await jobs.run({ kind: 'partnerSession' })).data;
                        setPartner(r.data);
                        return r.outcome;
                      },
                    }
                  : null
              }
              study={study}
              day={stage && jobs ? { can: stage.calendar.actionSlot && !stage.event, end: studyDay } : null}
              letters={{ items: letters, onOpen: (id) => setSceneFlow({ id, ...(letters.find((l) => l.id === id)?.place ? { place: letters.find((l) => l.id === id)!.place! } : {}) }) }}
              messages={{
                draw: async (n) => (await jobs.run({ kind: 'drawMessage', n })).data,
                answer: async (id, reply) => {
                  const r = (await jobs.run({ kind: 'answerMessage', id, reply })).data;
                  // Her words in it go into the pair word book (T15-07).
                  const pair = r.pair;
                  if (pair && learning)
                    await learning
                      .itemsOfLemmas(pair.words)
                      .then((items) => learning.recordPairWords(pair.key, pair.speaker, items.map((x) => ({ itemId: x.id, line: pair.line, sceneTitle: pair.title }))))
                      .catch(() => undefined);
                  return r;
                },
              }}
              collab={{
                cards: async (partner, seed, recent) => (await jobs.run({ kind: 'collabCards', partner, seed, recent })).data,
                sheet: async (r) => (await jobs.run({ kind: 'collabSheet', ...collabKeys(r) })).data,
                labels: async (rows) => (await jobs.run({ kind: 'collabLabels', requests: rows.map(collabKeys) })).data,
              }}
            />
          ) : (
            <p>{t('learn.noDatabase')}</p>
          );
        else if (screen.section === 'MATCHES')
          main = report ? (
            <MatchReport data={report} onBack={() => setReport(null)} />
          ) : schedule ? (
            <Schedule data={schedule} onOpen={openReport} />
          ) : (
            <p>{t('app.loading')}</p>
          );
        else if (screen.sub === 'detail')
          main = data ? (
            <>
              <button type="button" onClick={() => setScreen({ name: 'game', section: 'DASHBOARD' })}>
                {t('stage.back')}
              </button>
              {notice && <p role="status">{notice}</p>}
              <Dashboard data={data} busy={busy} onWatch={watch} onAdvance={advance} ranks={stage?.team?.ranks} />
            </>
          ) : (
            <p>{t('app.loading')}</p>
          );
        else
          main =
            data && stage ? (
              <>
                {notice && <p role="status">{notice}</p>}
                <Stage
                  data={stage}
                  {...(guideFor('DASHBOARD') ? { guide: { lines: guideFor('DASHBOARD')!, onDone: () => seen('DASHBOARD') } } : {})}
                  partnerLine={partnerSay}
                  dashboard={data}
                  busy={busy}
                  onAdvance={(action) => day(async () => (await jobs.run({ kind: 'advanceDay', ...(action ? { action } : {}) })).data)}
                  onNextStop={() => day(async () => (await jobs.run({ kind: 'nextStop' })).data)}
                  onWatch={watch}
                  onOpen={(target) =>
                    target === 'DASHBOARD_DETAIL' ? setScreen({ name: 'game', section: 'DASHBOARD', sub: 'detail' }) : go(target)
                  }
                  outcome={outcome}
                  onAction={(action) => spend(action, async (genre, short) => (await jobs.run({ kind: 'stageAction', action, ...(genre && action === 'TALK' ? { genre } : {}), ...(short && action === 'TALK' ? { short } : {}) })).data)}
                  onOuting={(partner, spot) => spend('OUTING', async (genre) => (await jobs.run({ kind: 'stageAction', action: 'OUTING', partner, spot, ...(genre ? { genre } : {}) })).data, partner)}
                  onVenue={(venue, partner) => spend('VENUE', async () => (await jobs.run({ kind: 'visitVenue', venue, partner })).data)}
                  topics={topicGate}
                  studied={studied}
                  onGoalSeen={(year) => void jobs.run({ kind: 'goalSeen', year })}
                  onChapterSeen={(chapter) => void jobs.run({ kind: 'chapterSeen', chapter })}
                  onDecide={async (playerId, choice) => (await jobs.run({ kind: 'decide', playerId, choice })).data}
                  onDecided={() => void jobs.run({ kind: 'stage' }).then((r) => setStage(r.data))}
                  paris={learning ? { load: learning.parisMap } : undefined}
                  onHelp={() => setHelp('screen')}
                  onUnlock={(id) => {
                    // The answers first (the short study); without learning.db it opens at once.
                    const place = stage.lockedScene?.id === id ? stage.lockedScene.place : undefined;
                    if (learning) setSceneFlow({ id, ...(place ? { place } : {}) });
                    else openScene(id);
                  }}
                  onPromise={(p) =>
                    act(async () =>
                      p.kind === 'OUTING'
                        ? (await jobs.run({ kind: 'stageAction', action: 'OUTING', partner: p.with.playerId, spot: p.target, promise: p.id })).data
                        : (await jobs.run({ kind: 'visitVenue', venue: p.target, partner: p.with.playerId, promise: p.id })).data,
                    )
                  }
                  onPress={() => setPressOpen(true)}
                  onVenueChoice={(choice) => act(async () => (await jobs.run({ kind: 'chooseVenue', ...(choice ? { choice } : {}) })).data)}
                  onVenuePhoto={(hash) => void jobs.run({ kind: 'venuePhoto', hash }).catch(() => {})}
                  onChoose={(choice) => act(async () => (await jobs.run({ kind: 'chooseEvent', ...(choice ? { choice } : {}) })).data)}
                  onDismiss={() => setOutcome(null)}
                />
              </>
            ) : (
              <p>{t('app.loading')}</p>
            );
        if (replay)
          main = <Replay data={replay} club={data?.user} onClose={() => setReplay(null)} />;
        if (match)
          main = (
            <MatchViewer
              start={match}
              onFinish={async (plan) =>
                (await jobs.run({ kind: 'matchFinish', ...(plan ? { plan } : {}) })).data
              }
              onClose={() =>
                run(async () => {
                  setMatch(null);
                  await openGame();
                })
              }
              onReport={() => {
                const id = match.matchId;
                run(async () => {
                  setMatch(null);
                  await openGame();
                  setScreen({ name: 'game', section: 'MATCHES' });
                  setSchedule((await jobs.run({ kind: 'schedule' })).data);
                  setReport((await jobs.run({ kind: 'matchReport', matchId: id })).data);
                });
              }}
            />
          );
        // The assistant GM's guide on a screen's first visit (T7-04; the stage has her on it, the
        // first game the 「なぜ？」 panel's).
        const guideKey = match ? 'MATCH_WHY' : screen.section === 'DASHBOARD' && !screen.sub ? undefined : screen.section;
        const guide = guideKey ? guideFor(guideKey) : undefined;
        // The stage and the match have their own record (T11-07, T11-01): the bar does not repeat it.
        return (
          <Layout data={data} section={match ? 'MATCHES' : screen.section} compact={Boolean(match) || (screen.section === 'DASHBOARD' && screen.sub !== 'detail')} bare={!match && screen.section === 'DASHBOARD' && !screen.sub} available={AVAILABLE} onNavigate={go} onHelp={() => setHelp('screen')}>
            {guide && guideKey && data && <AssistantGuide lines={guide} club={data.user} onDone={() => seen(guideKey)} />}
            {main}
            {keys && !match && <MatchKeys data={keys} busy={busy} onChoose={startWith} onClose={() => setKeys(null)} />}
            {topicPick && (
              <TopicPicker
                held={topicPick.held}
                likes={topicPick.likes}
                lemmas={topicPick.lemmas}
                onPick={(id) => {
                  setTopicPick(null);
                  topicPick.go(id);
                }}
                onClose={() => setTopicPick(null)}
              />
            )}
            {topicFlow?.step === 'SHEET' && (
              <TopicShortSheet
                toGo={topicFlow.toGo}
                way={topicFlow.way}
                onStudy={() => setTopicFlow({ ...topicFlow, step: 'STUDY' })}
                onAddNew={() =>
                  void learning
                    ?.addNewToday(5)
                    .then((added) => setTopicFlow({ ...topicFlow, ...(added ? { step: 'STUDY' as const } : { way: 'TOMORROW' as const }) }))
                    .catch(() => setTopicFlow({ ...topicFlow, way: 'TOMORROW' }))
                }
                onClose={() => setTopicFlow(null)}
              />
            )}
            {topicFlow?.step === 'STUDY' && learning && (
              <QuickStudy
                api={learning}
                voice={VOICE}
                goal={{ kind: 'RIGHT', count: topicFlow.toGo }}
                title={t('topics.studyTitle')}
                onDone={() => {
                  setTopicFlow(null);
                  // Back where the GM was: the action goes on, or the sheet says what is left.
                  needTopics(topicFlow.action, topicFlow.go);
                }}
              />
            )}
            {pressOpen && stage?.press && (
              <PressConference
                press={stage.press}
                speak={canSpeak ? (text) => speak(text) : null}
                onAnswer={async (answers) => (await jobs!.run({ kind: 'answerPress', matchId: stage.press!.matchId, answers })).data}
                onSkip={() => {
                  const matchId = stage.press!.matchId;
                  setPressOpen(false);
                  run(async () => {
                    await jobs!.run({ kind: 'skipPress', matchId });
                    setStage((await jobs!.run({ kind: 'stage' })).data);
                  });
                }}
                onClose={() => {
                  setPressOpen(false);
                  reloadStage();
                }}
              />
            )}
            {sceneFlow && learning && (
              <QuickStudy
                api={learning}
                voice={VOICE}
                goal={{ kind: 'ANSWERS', count: LETTER_ANSWERS }}
                {...(sceneFlow.place ? { spot: sceneFlow.place } : {})}
                title={t('letters.studyTitle')}
                onDone={(reached) => {
                  setSceneFlow(null);
                  if (reached) openScene(sceneFlow.id);
                }}
              />
            )}
            {growth && data && <WeekGrowth ups={growth} club={data.user} onClose={() => setGrowth(null)} />}
            {!growth && dayGrowth && data && <PracticeResult ups={dayGrowth.ups} {...(dayGrowth.day ? { day: dayGrowth.day } : {})} club={data.user} onClose={() => setDayGrowth(null)} />}
            {help && (
              <HelpPanel
                screen={match ? 'MATCH_WHY' : screen.section}
                club={data?.user ?? { colors: { primary: '#23407a', secondary: '#c99a2e' } }}
                tab={help}
                onClose={() => setHelp(null)}
              />
            )}
          </Layout>
        );
      }
    }
  })();

  // The desktop's bulk add takes `collab_<id>.png` into that collab request (T12-09).
  const collabArt = learning
    ? async (id: number, hash: string) => {
        if (!(await learning.collab()).requests.some((r) => r.requestId === id)) return false;
        await learning.setRequestArt(id, hash);
        return true;
      }
    : null;
  // The album's collab pictures (T12-10): the finished requests, labelled, served from art/collab.
  const albumCollab = useMemo<AlbumCollabApi | null>(
    () =>
      learning && jobs
        ? {
            list: async () => {
              const done = (await learning.collab()).requests.filter((r) => r.artHash);
              const cards = done.length > 0 ? (await jobs.run({ kind: 'collabLabels', requests: done.map(collabKeys) })).data : [];
              return done.map((r, i) => ({ request: r, card: cards[i], url: art.collabUrl(r.artHash ?? '') }));
            },
            setFavorite: async (id) => {
              await learning.setFavorite(id);
              await refreshHomeCollab(learning, (h) => art.collabUrl(h));
            },
          }
        : null,
    [learning, jobs, art],
  );
  // The mains as the bulk add reads scene photos' names by (T13-03), once a game is open.
  const [sceneCharacters, setSceneCharacters] = useState<readonly SceneCharacterView[] | null>(null);
  useEffect(() => {
    if (screen.name !== 'game' || !jobs) {
      setSceneCharacters(null);
      return;
    }
    let live = true;
    void jobs
      .run({ kind: 'sceneCatalog' })
      .then((r) => live && setSceneCharacters(r.data.characters))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [screen.name, jobs]);
  const alert = error && <p role="alert">{t('error.generic', { message: error })}</p>;
  // The worker could not load (T10-01): say so over everything, with the one way out.
  if (broken)
    return (
      <main className="app worker-broken" role="alertdialog" aria-label={t('worker.broken')}>
        <h1>{t('worker.broken')}</h1>
        <p>{t('worker.brokenHelp')}</p>
        {/* The main step big (T11-06); the raw error folded away, for a report. */}
        <button type="button" className="primary main-action" onClick={() => window.location.reload()}>
          {t('worker.reload')}
        </button>
        <details className="worker-detail">
          <summary>{t('worker.detail')}</summary>
          <p className="muted">{broken}</p>
        </details>
      </main>
    );
  if (screen.name === 'game' && store && jobs)
    return (
      <CollabArtContext.Provider value={collabArt}>
        <AlbumCollabContext.Provider value={albumCollab}>
          <SceneCharactersContext.Provider value={sceneCharacters}>
            <div className="app-game">
              {body}
              {alert}
              <FxPlayer />
            </div>
          </SceneCharactersContext.Provider>
        </AlbumCollabContext.Provider>
      </CollabArtContext.Provider>
    );
  return (
    <main className={screen.name === 'title' ? 'app app-title' : 'app'}>
      {/* The title side scrolls on a portrait screen (T12-18); the title itself is laid out to one
          screen (T11-04), the picture taking what is left. */}
      <PagedFlow enabled={false}>
        <header>
          <h1>{t('app.title')}</h1>
          <p className="subtitle">{t('app.subtitle')}</p>
          <p className="env">{inTauri() ? t('env.tauri') : t('env.browser')}</p>
        </header>
        {body}
        {alert}
      </PagedFlow>
      <FxPlayer />
    </main>
  );
}
