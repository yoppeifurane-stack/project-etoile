/**
 * The French learning screen (docs/06 §4.15, T5-07): sessions of 5/10/20 minutes or reviews
 * only, the question and its feedback, the statistics (no streak), the decks with the CSV import,
 * and the settings (new cards a day, the learning bonus).
 * @see docs/06_ui_ux.md §4.15, docs/02_gdd.md §10
 */
import { ParisMap } from './ParisMap.tsx';
import type { SceneLetterView } from '../ipc/protocol.ts';
import { LettersBar } from './Letters.tsx';
import { MessageCard, messageDue, shareOf, voiced, type MessagesApi } from './Messages.tsx';
import type { MessageView } from '../ipc/protocol.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StudyTogether, type StudyApi } from './StudyTogether.tsx';
import {
  TrainingPartner,
  TrainingSession,
  trainingHer,
  useStudyPlace,
  type TrainingHer,
  type TrainingSettings,
} from './Training.tsx';
import { PartnerPick } from './PartnerPick.tsx';
import type { StudyData } from '../ipc/protocol.ts';
import {
  BONUS_STRENGTHS,
  answerPoints,
  MODES,
  buildQuestion,
  scoreChoice,
  scoreTyped,
  withArticle,
  type BonusStrength,
  type FrenchRank,
  type Mode,
  type Question,
  type QueueCard,
  type Verdict,
  type VocabItem,
} from '@etoile/learning';
import type { CollabToday, CollabView } from './api.ts';
import type { DeckRow, LearningSettings, LearningStats, ReviewOutcome } from '@etoile/persistence';
import type { EventOutcome } from '../ipc/protocol.ts';
import { PartnerBox, type PartnerApi } from './Partner.tsx';
import { PartnerStage } from './PartnerStage.tsx';
import { partnerLine, pickBy } from './partnerLines.ts';
import { EndScreen } from './EndScreen.tsx';
import { Courses, GoalBar, ModeButtons, RankBadge, RankUp } from './Entrance.tsx';
import {
  CollabDraw,
  CollabRequests,
  CollabTodayView,
  TicketBar,
  TODAY_LINES,
  type CollabCardsApi,
} from './Collab.tsx';
import type { CollabCard } from '../worker/collab.ts';
import { useArt } from '../art/library.ts';
import { refreshHomeCollab } from '../home/background.ts';
import { CollabSheet } from './CollabSheet.tsx';
import type { CollabRequestRow } from '@etoile/persistence';
import { summarize, suggestUses, type Answered, type SessionSummary } from './endSummary.ts';
import {
  PARTNER_SIZES,
  TALK_START,
  afterAnswer,
  crossedMilestone,
  lineFor,
  loadLearnPrefs,
  partnerSizeFor,
  saveLearnPrefs,
  type LearnPrefs,
  type TalkState,
} from './partnerTalk.ts';
import { usePortrait } from '../ui/media.ts';
import { useOneScreen } from '../ui/PagedFlow.tsx';
import { Icon, posIcon } from '../ui/icons/index.ts';
import { feel, tapProps } from '../ui/feel.ts';
import { Ceremony } from '../ui/Ceremony.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import type { PartnerLine, PartnerMoment } from '@etoile/content';
import type { PartnerFace } from '../ipc/protocol.ts';
import type { SceneContext } from '@etoile/assets';
import { director } from '../scene/director.ts';
import { KEY_LAYER, typing, useKeyLayer, type KeyResult } from '../a11y/keys.ts';
import { useTapAnywhere } from '../ui/tapAnywhere.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import type { LearningApi, TodayView } from './api.ts';
import { learningNumbers } from './setup.ts';
import { Feedback, GenderBadge, fmt, type Said } from './Card.tsx';
import { POINT_ICON, Uses } from './Uses.tsx';
import type { UsesApi } from './uses.ts';
import { Loading } from '../ui/Loading.tsx';
import { Button, Segmented, Toggle } from '../ui/controls.tsx';
import learningJson from '../../../../content/learning.json';
import type { RewardConfig } from '@etoile/learning';

/** The reward's numbers (content/learning.json) for a card's worth. */
const REWARDS = (learningJson as unknown as { rewards: RewardConfig }).rewards;

const tk = (k: string) => t(k as MessageKey);

/**
 * The one-time line of the forms' switch (T23-09): 「1日100問に合わせて、出題する形式を「意味を選ぶ」と
 * 「聞いて意味を選ぶ」にしました（設定で変えられます）」.
 * @see docs/02_gdd.md §10.2
 */
export function formsNoticeLine(forms: readonly Mode[]): string {
  const names = forms.map((m) => `「${tk(`learn.mode.${m}`)}」`);
  const list =
    names.length === 1
      ? t('learn.formsNotice.only', { form: names[0]! })
      : names.join(t('learn.formsNotice.and'));
  return t('learn.formsNotice', { n: learningNumbers.pace.perDayMax, forms: list });
}

/** Sound for the screen: whether there is any, and saying a text. */
export interface Voice {
  readonly available: () => Promise<boolean>;
  readonly speak: (text: string) => Promise<void>;
}

const TABS = ['STUDY', 'USE', 'MAP', 'STATS', 'DECKS', 'SETTINGS'] as const;
type Tab = (typeof TABS)[number];

/** Plays a moment of the learning scene (a jingle, T9-02); the scene director by default. */
export type Cue = (key: 'learning.answer' | 'learning.end', ctx: SceneContext) => void;
const directorCue: Cue = (key, ctx) => director.cue(key, ctx);

export function Vocabulary({
  api,
  voice,
  uses = null,
  partner = null,
  collab = null,
  cue = directorCue,
  time,
  letters = null,
  messages = null,
  study = null,
  firstStudy = false,
  day = null,
}: {
  api: LearningApi;
  voice: Voice;
  uses?: UsesApi | null;
  partner?: PartnerApi | null;
  /** The three cards of a collab ticket (the worker, T12-08). */
  collab?: CollabCardsApi | null;
  cue?: Cue;
  /** The game's time of day (the place of the study: the library by day, the cafe after). */
  time?: StudyTime | undefined;
  /** The first hour's study (T22-05, docs/02 §17.7): the shortest course is the recommended one. */
  firstStudy?: boolean;
  /** The letters of the open save (T15-03): read with the same answers as a locked scene. */
  letters?: {
    readonly items: readonly SceneLetterView[];
    readonly onOpen: (id: number) => void;
  } | null;
  /** Messages from the open save's mains during a session (T15-04). */
  messages?: MessagesApi | null;
  /** Studying together with a main of the open save (T17-03). */
  study?: StudyApi | null;
  /**
   * The study day (T23-03, docs/02 §10.14): `can` while the game is in an action slot; `end` moves
   * the game to the next day's first slot (`home`: then to the home).
   */
  day?: { readonly can: boolean; readonly end: (home: boolean) => void } | null;
}) {
  const [tab, setTab] = useState<Tab>('STUDY');
  // A card of today graded here makes a study day; closing the screen (or 「今日はここまで」) ends it.
  const [graded, setGraded] = useState(false);
  const gradedRef = useRef(false);
  const ended = useRef(false);
  const dayRef = useRef(day);
  dayRef.current = day;
  const endDay = (home: boolean) => {
    const d = dayRef.current;
    if (!d?.can || !gradedRef.current || ended.current) return;
    ended.current = true;
    d.end(home);
  };
  const endRef = useRef(endDay);
  endRef.current = endDay;
  useEffect(() => () => endRef.current(false), []);
  const learnApi = useMemo<LearningApi>(
    () => ({
      ...api,
      answer: async (cardId, verdict, responseMs, answerText) => {
        const o = await api.answer(cardId, verdict, responseMs, answerText);
        if (o.graded && !gradedRef.current) {
          gradedRef.current = true;
          setGraded(true);
        }
        return o;
      },
    }),
    [api],
  );
  const dayEnd = day && graded ? { can: day.can, onEnd: () => endDay(true) } : undefined;
  // The study session takes the whole screen (T17-03).
  const [inStudy, setInStudy] = useState(false);
  const [prefs, setPrefsState] = useState<LearnPrefs>(() => loadLearnPrefs());
  // During a session the heading and the tabs step aside: the card and the partner take the screen.
  const [inSession, setInSession] = useState(false);
  const setPrefs = (p: LearnPrefs) => {
    setPrefsState(p);
    saveLearnPrefs(p);
  };
  return (
    <section
      className={`vocabulary${inSession ? ' in-session' : ''}${inStudy ? ' in-study' : ''}`}
      aria-label={t('learn.heading')}
    >
      <h2 className={inSession || inStudy ? 'visually-hidden' : undefined}>{t('learn.heading')}</h2>
      {!inSession && !inStudy && letters && (
        <LettersBar letters={letters.items} onOpen={letters.onOpen} />
      )}
      {!inSession && !inStudy && (
        <div role="tablist" className="tabs">
          {TABS.filter((x) => x !== 'USE' || uses).map((x) => (
            <button
              key={x}
              type="button"
              role="tab"
              aria-selected={x === tab}
              {...tapProps({ onClick: () => setTab(x) })}
            >
              {tk(`learn.tab.${x}`)}
            </button>
          ))}
        </div>
      )}
      {tab === 'STUDY' && (
        <Study
          api={learnApi}
          voice={voice}
          prefs={prefs}
          cue={cue}
          time={time}
          onSession={setInSession}
          onStudy={setInStudy}
          study={study}
          firstStudy={firstStudy}
          dayEnd={dayEnd}
          {...(uses ? { onUse: () => setTab('USE') } : {})}
          {...(partner ? { partner } : {})}
          {...(collab ? { collab } : {})}
          {...(messages ? { messages } : {})}
        />
      )}
      {tab === 'USE' && uses && (
        <Uses api={uses} wallet={async () => (await api.today(false)).wallet} />
      )}
      {tab === 'MAP' && <ParisMap load={api.parisMap} />}
      {tab === 'STATS' && <Stats api={api} />}
      {tab === 'DECKS' && <Decks api={api} />}
      {tab === 'SETTINGS' && <Settings api={api} prefs={prefs} onPrefs={setPrefs} />}
    </section>
  );
}

const ACCENTS = ['é', 'è', 'ê', 'à', 'ç', 'ô', 'û', 'î', 'ï', 'ë', 'ù', 'œ'] as const;
const MINUTES = [5, 10, 20] as const;
export type StudyTime = 'day' | 'evening' | 'night';
/** Seconds a card takes, for the estimate of today's study (T9-04): a review, a new card. */
const SECONDS_DUE = 8;
const SECONDS_FRESH = 15;
/** Today's study in minutes (at least one). */
export function estimateMinutes(due: number, fresh: number): number {
  return Math.max(1, Math.round((due * SECONDS_DUE + fresh * SECONDS_FRESH) / 60));
}

/** The points a session earned (one kind since T12-19). */
type Earned = number;
const noPoints: Earned = 0;

interface Session {
  readonly queue: readonly QueueCard[];
  readonly index: number;
  /** Ends at this time (ms), or with the queue (reviews only: no time). */
  readonly until: number | null;
  readonly earned: Earned;
  readonly answered: number;
  /** When it began (ms) and its answers (the end screen, T9-05). */
  readonly started: number;
  readonly log: readonly Answered[];
  /** This session's run of right answers (T18-02; not the days in a row, docs/02 §10.5). */
  readonly streak: number;
}

/** A session over: what the end screen shows. */
interface Done {
  readonly earned: Earned;
  readonly summary: SessionSummary;
}

/** The section is one screen while this is shown (no pages). */
function OneScreen() {
  useOneScreen();
  return null;
}

/**
 * The place of the study behind a portrait session (T10-06): the library or the cafe the scene
 * director chose (T9-02), blurred and darkened; the place's gradient without a picture.
 * @see docs/06_ui_ux.md §4.15
 */
function StudyBackdrop({
  time,
  picture,
}: {
  time: StudyTime | undefined;
  picture?: string | undefined;
}) {
  // Today's collab picture (T12-10) is the day's background once the goal is met.
  const css = useStudyPlace(time, picture);
  return <div className="learn-backdrop" aria-hidden="true" style={{ background: css }} />;
}

function Study({
  api,
  voice,
  prefs,
  cue,
  time,
  onSession,
  onUse,
  partner,
  collab,
  messages,
  study,
  firstStudy,
  onStudy,
  dayEnd,
}: {
  api: LearningApi;
  voice: Voice;
  prefs: LearnPrefs;
  cue: Cue;
  time: StudyTime | undefined;
  onSession: (on: boolean) => void;
  /** Studying together (T17-03): null without an open save. */
  study: StudyApi | null;
  firstStudy: boolean;
  onStudy: (on: boolean) => void;
  /** The study day's end (T23-03): present once a card of today was graded. */
  dayEnd: { readonly can: boolean; readonly onEnd: () => void } | undefined;
  onUse?: () => void;
  partner?: PartnerApi;
  collab?: CollabCardsApi;
  messages?: MessagesApi;
}) {
  // A message on the session (T15-04): shown in the card's place, the time it takes given back.
  const [message, setMessage] = useState<{ view: MessageView; since: number } | null>(null);
  const messagesShown = useRef(0);
  // A portrait screen (T10-06): the session is one screen (no pages); she stands small in a corner.
  const portrait = usePortrait();
  const size = partnerSizeFor(prefs, portrait);
  // Her face and her last line during a session (T9-01).
  const [talk, setTalk] = useState<TalkState>(TALK_START);
  const [face, setFace] = useState<PartnerFace>('NORMAL');
  const [line, setLine] = useState<PartnerLine | null>(null);
  const sessionKey = useRef('');
  const audioRef = useRef(false);
  const herTalk = partner?.data.partner ? partner.data.talk : undefined;
  /** She speaks at a moment: her line shown (and read aloud) if the settings say so. */
  const say = (moment: PartnerMoment, key: string) => {
    if (!herTalk || !prefs.lines) return;
    const l = lineFor(herTalk, moment, `${sessionKey.current}:${key}`);
    if (!l) return;
    setLine(l);
    if (prefs.speak && audioRef.current) void voice.speak(l.fr).catch(() => undefined);
  };
  const [word, setWord] = useState<VocabItem | undefined>(undefined);
  const [bond, setBond] = useState<EventOutcome | undefined>(undefined);
  const learnedBefore = useRef<number | null>(null);
  const [tomorrow, setTomorrow] = useState<number | undefined>(undefined);
  const [endLine, setEndLine] = useState<PartnerLine | null>(null);
  // The French rank (T12-07) and a rank-up waiting to be shown.
  const [rank, setRank] = useState<FrenchRank | null>(null);
  const [rankUp, setRankUp] = useState<FrenchRank | null>(null);
  // Collab tickets (T12-08): the tickets held, the draw open, the request just made.
  const [tickets, setTickets] = useState<CollabView | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [made, setMade] = useState(false);
  const [listing, setListing] = useState(false);
  const [sheet, setSheet] = useState<CollabRequestRow | null>(null);
  const loadTickets = () =>
    void api
      .collab()
      .then(setTickets)
      .catch(() => undefined);
  /** The rank read again; a step not yet shown is celebrated (the first one is recorded silently). */
  const checkRank = async () => {
    const r = await api.rank();
    setRank(r.rank);
    if (r.seen === null) await api.markRank(r.rank.cefr);
    else if (r.up) setRankUp(r.rank);
  };
  /**
   * A session over (T9-05): the jingle, tomorrow's reviews, her closing line (a milestone of words
   * learned has its own), her example of a word just learned and today's affinity (T6-14).
   */
  const finish = async (answered: number) => {
    setTomorrow(undefined);
    setEndLine(null);
    setWord(undefined);
    setBond(undefined);
    if (answered === 0) return;
    // The end's feel (T18-02): the medium tier; topics made, their own band.
    cue('learning.end', {});
    feel('session_complete', null);
    void api
      .topics()
      .then((ts) => {
        const gained = topicsBefore.current === null ? 0 : ts.held.length - topicsBefore.current;
        if (gained > 0) setTopicBand({ from: topicsBefore.current!, to: ts.held.length });
      })
      .catch(() => undefined);
    void checkRank().catch(() => undefined);
    loadTickets();
    const stats = await api.stats();
    setTomorrow(stats.dueForecast[1] ?? 0);
    const after = stats.learnedByCefr.reduce((a, r) => a + r.learned, 0);
    const milestone =
      learnedBefore.current !== null && crossedMilestone(learnedBefore.current, after);
    if (herTalk && prefs.lines) {
      const l = lineFor(herTalk, milestone ? 'MILESTONE' : 'END', sessionKey.current) ?? null;
      setEndLine(l);
      if (l && prefs.speak && audioRef.current) void voice.speak(l.fr).catch(() => undefined);
    }
    if (!partner) return;
    setWord(pickBy(await api.learned(5), new Date().toISOString().slice(0, 13)));
    setBond(await partner.session());
  };
  const [today, setToday] = useState<TodayView | null>(null);
  // The start's 「ほかの学び方」 sheet, the run's band and the topics made (T18-02).
  const [other, setOther] = useState(false);
  const [streakBand, setStreakBand] = useState<number | null>(null);
  const [topicBand, setTopicBand] = useState<{ from: number; to: number } | null>(null);
  const topicsBefore = useRef<number | null>(null);
  // The modes of the start screen (T17-03; the training T24-03): today's study, studying together, the training.
  const [mode, setMode] = useState<'NORMAL' | 'TOGETHER' | 'TRAINING'>('NORMAL');
  const together = mode === 'TOGETHER';
  // The training's run (T24-03): its cards, her, the save's settings; `n` a new session each time.
  const [trainingRun, setTrainingRun] = useState<{
    n: number;
    queue: readonly QueueCard[];
    her: TrainingHer | null;
    settings: TrainingSettings;
  } | null>(null);
  const [picking, setPicking] = useState(false);
  const training = trainingRun !== null;
  useEffect(() => {
    if (!training) return undefined;
    onStudy(true);
    return () => onStudy(false);
  }, [training, onStudy]);
  const [studyCap, setStudyCap] = useState<number | null>(null);
  useEffect(() => {
    if (!study) return;
    void study
      .load()
      .then((d: StudyData) => setStudyCap(d.cap))
      .catch(() => setStudyCap(0));
  }, [study]);
  const studyRunning = useCallback((on: boolean) => onStudy(on), [onStudy]);
  const [audio, setAudio] = useState(false);
  const [items, setItems] = useState<ReadonlyMap<string, VocabItem>>(new Map());
  /** Who said each word in a scene (the pair word book, T15-07), read again at each session. */
  const [saidBy, setSaidBy] = useState<ReadonlyMap<string, Said>>(new Map());
  const [session, setSession] = useState<Session | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = async () => {
    const a = await voice.available();
    setAudio(a);
    audioRef.current = a;
    setToday(await api.today(a));
    setItems(new Map((await api.items()).map((x) => [x.id, x])));
  };
  useEffect(() => {
    refresh().catch((e: unknown) => setError(String(e)));
    checkRank().catch(() => undefined);
    loadTickets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // T23-09: the forms switched to fit a day of 100, told once (on this visit; marked told at once).
  const [formsNote, setFormsNote] = useState<Mode[] | null>(null);
  useEffect(() => {
    void api
      .formsNotice()
      .then((list) => {
        if (!list) return;
        setFormsNote(list);
        void api.seeFormsNotice();
      })
      .catch(() => undefined);
  }, [api]);
  const running = session !== null;
  useEffect(() => {
    onSession(running);
    return () => onSession(false);
  }, [running, onSession]);
  // Today's collab picture (T12-10): picked once the day's goal is met, shown big the first time.
  const lib = useArt();
  const [todayArt, setTodayArt] = useState<{
    today: CollabToday;
    card: CollabCard | undefined;
  } | null>(null);
  const [showToday, setShowToday] = useState(false);
  const met = today?.goal.met ?? false;
  const partnerKey = partner?.data.key ?? null;
  const collabRef = useRef(collab);
  collabRef.current = collab;
  const hasCollab = Boolean(collab);
  useEffect(() => {
    const c = collabRef.current;
    if (!c) return;
    void (async () => {
      const got =
        met && partnerKey ? await api.pickToday(partnerKey, TODAY_LINES) : await api.todayArt();
      if (!got) return setTodayArt(null);
      const [card] = await c.labels([got.request]);
      setTodayArt({ today: got, card });
      if (got.fresh) setShowToday(true);
      await refreshHomeCollab(api, (h) => lib.collabUrl(h));
    })().catch(() => undefined);
  }, [met, partnerKey, hasCollab, api, lib]);
  const todayUrl = todayArt?.today.request.artHash
    ? lib.collabUrl(todayArt.today.request.artHash)
    : undefined;
  const todayView =
    showToday && todayArt && todayUrl ? (
      <CollabTodayView
        url={todayUrl}
        card={todayArt.card}
        partner={partnerKey ?? todayArt.today.request.partner}
        line={todayArt.today.line}
        onClose={() => setShowToday(false)}
      />
    ) : null;
  if (error) return <p role="alert">{error}</p>;
  if (!today) return <Loading text={t('learn.loading')} />;
  /**
   * A session: minutes, reviews only (`null`), today's study (every card, no time), or one form's
   * cards of today (T12-07).
   */
  const start = (minutes: number | null | 'TODAY', mode?: Mode, cards?: number) => {
    const all = minutes === null ? today.due : [...today.due, ...today.fresh];
    const picked = mode ? all.filter((c) => c.mode === mode) : all;
    // A course (T18-02) takes the first cards of today's queue (the same ones its preview counted).
    const queue = cards !== undefined ? picked.slice(0, cards) : picked;
    setOther(false);
    void api.topics().then(
      (ts) => (topicsBefore.current = ts.held.length),
      () => undefined,
    );
    if (queue.length === 0) return;
    setDone(null);
    sessionKey.current = new Date().toISOString();
    messagesShown.current = 0;
    setMessage(null);
    setTalk(TALK_START);
    setFace('NORMAL');
    setLine(null);
    say('START', 'start');
    learnedBefore.current = null;
    void api
      .stats()
      .then((st) => (learnedBefore.current = st.learnedByCefr.reduce((a, r) => a + r.learned, 0)));
    void api.pairLines().then(setSaidBy, () => undefined);
    setSession({
      queue,
      index: 0,
      until:
        typeof minutes === 'number' && cards === undefined ? Date.now() + minutes * 60_000 : null,
      earned: noPoints,
      answered: 0,
      started: Date.now(),
      log: [],
      streak: 0,
    });
  };
  /**
   * The training (T24-03, docs/02 §10.15): a course's first cards of today's queue (all of them
   * without `cards`), with the partner; her casual picture and the save's settings from the study's data.
   */
  const startTraining = async (cards?: number, view: TodayView = today) => {
    if (!partner || !study) return;
    const all = [...view.due, ...view.fresh];
    const queue = cards !== undefined ? all.slice(0, cards) : all;
    if (queue.length === 0) return;
    const d = await study.load(partner.data.key);
    void api.pairLines().then(setSaidBy, () => undefined);
    setTrainingRun((r) => ({
      n: (r?.n ?? 0) + 1,
      queue,
      her: trainingHer(partner.data, d.her),
      settings: { fanService: d.fanService, minimal: d.minimal, seed: d.seed, date: d.date },
    }));
  };
  /** The training over (its clear): today's affinity, the rank and the tickets, as after today's study. */
  const afterTraining = async (answered: number) => {
    if (answered === 0) return;
    void checkRank().catch(() => undefined);
    loadTickets();
    if (partner) await partner.session().catch(() => undefined);
  };
  /** 「もう少し続ける」 after a training: the shortest course of what is left of today. */
  const moreTraining = async () => {
    const view = await api.today(audioRef.current);
    setToday(view);
    setTrainingRun(null);
    const next = view.courses
      .filter((c) => !c.all && c.cards > 0)
      .sort((a, b) => a.cards - b.cards)[0];
    if (next) await startTraining(next.cards, view);
  };
  if (trainingRun && study)
    return (
      <TrainingSession
        key={trainingRun.n}
        api={api}
        voice={audio ? voice : null}
        her={trainingRun.her}
        settings={trainingRun.settings}
        club={partner?.club ?? study.club}
        time={time}
        queue={trainingRun.queue}
        items={items}
        capped={today.capped}
        said={saidBy}
        day={dayEnd}
        onClear={(n) => void afterTraining(n)}
        onMore={() => void moreTraining()}
        onBack={() => {
          setTrainingRun(null);
          void refresh();
        }}
      />
    );
  if (session) {
    const card = session.queue[session.index];
    const item = card ? items.get(card.itemId) : undefined;
    if (!card || !item) return null;
    const view = (
      <QuestionView
        key={`${card.cardId}:${session.index}`}
        card={card}
        item={item}
        pool={[...items.values()]}
        progress={{ at: session.index + 1, of: session.queue.length }}
        dayPoints={today.capped}
        voice={audio ? voice : null}
        time={time}
        autoNext={prefs.autoNext}
        cefr={rank?.cefr}
        streak={session.streak}
        said={saidBy.get(card.itemId)}
        onPaused={(ms) =>
          setSession((s) => (s && s.until !== null ? { ...s, until: s.until + ms } : s))
        }
        onAnswer={(verdict, ms, text) => {
          const next = afterAnswer(talk, verdict);
          setTalk(next.state);
          setFace(next.face);
          if (next.moment) say(next.moment, String(session.index));
          // The answer's feel (T18-02): its sound, the green and a light buzz; a miss the soft sound only.
          // The scene's cue plays the answer's jingle (docs/12); the feel adds the buzz.
          cue('learning.answer', { verdict });
          feel(verdict === 'WRONG' ? 'answer_wrong' : 'answer_correct', null);
          const run = verdict === 'WRONG' ? 0 : session.streak + 1;
          if (run === 5 || run === 10) setStreakBand(run);
          setSession((x) =>
            x
              ? {
                  ...x,
                  streak: run,
                  log: [...x.log, { itemId: card.itemId, right: verdict !== 'WRONG' }],
                }
              : x,
          );
          return api.answer(card.cardId, verdict, ms, text);
        }}
        onNext={(outcome) => {
          const earned = session.earned + (outcome?.earned ?? 0);
          // A card missed comes back once at the end of the session.
          const again =
            outcome?.rating === 'AGAIN' &&
            session.queue.filter((c) => c.cardId === card.cardId).length < 2;
          const queue = again
            ? [...session.queue, { ...card, memory: outcome.memory }]
            : session.queue;
          const index = session.index + 1;
          const over =
            index >= queue.length || (session.until !== null && Date.now() >= session.until);
          if (over) {
            setSession(null);
            setDone({ earned, summary: summarize(session.log, Date.now() - session.started) });
            void refresh();
            void finish(session.answered + 1);
          } else {
            setSession((x) => (x ? { ...x, queue, index, earned, answered: x.answered + 1 } : x));
            setFace('NORMAL');
            const answered = session.answered + 1;
            if (messages && messageDue(sessionKey.current, answered, messagesShown.current)) {
              messagesShown.current++;
              void messages
                .draw(Math.floor(shareOf(`${sessionKey.current}:draw:${answered}`) * 1e6))
                .then((v) => v && setMessage({ view: v, since: Date.now() }))
                .catch(() => undefined);
            }
          }
          // The day's points and the wallet move with each answer (the end's balance tile counts up to it, T18-02).
          if (outcome)
            setToday((d) =>
              d
                ? {
                    ...d,
                    capped: d.capped + outcome.earned,
                    wallet: { ...d.wallet, PT: d.wallet.PT + outcome.earned },
                  }
                : d,
            );
        }}
        onQuit={() => {
          setSession(null);
          setDone({
            earned: session.earned,
            summary: summarize(session.log, Date.now() - session.started),
          });
          void refresh();
          // Every answer given counts, the last one too (it may not have been moved past yet).
          void finish(session.log.length);
        }}
      />
    );
    const herLine = prefs.lines ? line : null;
    const standing = Boolean(partner?.data.partner) && (size !== 'none' || herLine !== null);
    return (
      <div className={`learn-session size-${size}${standing ? '' : ' solo'}`}>
        {portrait && <OneScreen />}
        {streakBand !== null && (
          <Ceremony
            key={streakBand}
            event="streak"
            title={t('learn.streakBand', { n: streakBand })}
            onClose={() => setStreakBand(null)}
          />
        )}
        {portrait && <StudyBackdrop time={time} picture={todayUrl} />}
        <div className="learn-main">
          {message && messages ? (
            <MessageCard
              key={message.view.id}
              message={message.view}
              speak={audio && voiced(message.view.id) ? (text) => voice.speak(text) : null}
              onAnswer={(reply) => messages.answer(message.view.id, reply)}
              onDone={() => {
                const ms = Date.now() - message.since;
                setSession((x) => (x && x.until !== null ? { ...x, until: x.until + ms } : x));
                setMessage(null);
              }}
            />
          ) : (
            view
          )}
        </div>
        {partner?.data.partner && (
          <PartnerStage
            data={partner.data}
            club={partner.club}
            face={face}
            line={herLine}
            size={size}
          />
        )}
      </div>
    );
  }
  const w = today.wallet;
  if (done && done.summary.answered > 0) {
    const key = `${partner?.data.partner?.playerId ?? ''}:DONE:${word?.id ?? ''}`;
    const example =
      partner && word
        ? partnerLine(pickBy(partner.data.lines.EXAMPLE, key) ?? '', word)
        : undefined;
    return (
      <>
        {todayView}
        <EndScreen
          summary={done.summary}
          earned={done.earned}
          items={items}
          suggestions={suggestUses(w, done.earned)}
          tomorrow={tomorrow}
          partner={partner}
          line={endLine}
          example={
            example
              ? { text: example, ...(word?.exampleFr ? { speak: word.exampleFr } : {}) }
              : undefined
          }
          bond={bond}
          onSpeak={audio ? (s) => void voice.speak(s).catch(() => undefined) : null}
          onMore={() => start(5)}
          onUse={onUse}
          onBack={() => (setDone(null), setTopicBand(null))}
          size={size}
          balance={w.PT}
          topics={topicBand}
          day={dayEnd}
        />
      </>
    );
  }
  const closeRankUp = () => {
    if (rankUp) void api.markRank(rankUp.cefr);
    setRankUp(null);
  };
  // The big buttons (T17-03): 「トレーニング」 (T24-03, with a partner api), 「ふつうの学習」 and
  // 「ふたりきりの勉強会」 (closed with a line at fan service 0 or the 「最小」 display).
  const canTrain = Boolean(partner && study);
  const modes = study && studyCap !== null && (
    <div className={`learn-twomodes${canTrain ? ' three' : ''}`}>
      {canTrain && (
        <button
          type="button"
          className={`learn-mode-big training${mode === 'TRAINING' ? ' on' : ''}`}
          aria-pressed={mode === 'TRAINING'}
          onClick={() => setMode('TRAINING')}
        >
          {t('study.mode.training')}
        </button>
      )}
      <button
        type="button"
        className={`learn-mode-big${mode === 'NORMAL' ? ' on' : ''}`}
        aria-pressed={mode === 'NORMAL'}
        onClick={() => setMode('NORMAL')}
      >
        {t('study.mode.normal')}
      </button>
      {studyCap > 0 ? (
        <button
          type="button"
          className={`learn-mode-big study${together ? ' on' : ''}`}
          aria-pressed={together}
          onClick={() => setMode('TOGETHER')}
        >
          {t('study.mode.together')}
        </button>
      ) : (
        <p className="muted study-closed">{t('study.closed')}</p>
      )}
    </div>
  );
  if (mode === 'TRAINING' && partner && study)
    return (
      <div className="learn-start training-start">
        {modes}
        <TrainingPartner
          partner={partner.data}
          club={partner.club}
          onPick={() => setPicking(true)}
        />
        {partner.data.partner &&
          (today.due.length + today.fresh.length === 0 ? (
            <p className="learn-courses-none">{t('learn.course.none')}</p>
          ) : (
            <Courses
              courses={firstStudy ? firstCourses(today.courses) : today.courses}
              onStart={(c) => void startTraining(c.all ? undefined : c.cards)}
            />
          ))}
        {picking && (
          <PartnerPick
            data={partner.data}
            club={partner.club}
            onMain={(k) => {
              setPicking(false);
              void partner.choose(k);
            }}
            onPlayer={(id) => {
              setPicking(false);
              void partner.choosePlayer?.(id);
            }}
            onNone={() => {
              setPicking(false);
              void partner.choose(null);
            }}
            onClose={() => setPicking(false)}
          />
        )}
      </div>
    );
  if (together && study && studyCap)
    return (
      <div className="learn-start study-start">
        {modes}
        <StudyTogether
          api={api}
          voice={voice}
          study={study}
          audio={audio}
          onRunning={studyRunning}
          onDone={() => (dayEnd?.can ? dayEnd.onEnd() : void refresh())}
        />
      </div>
    );
  return (
    <div className={`learn-start${todayUrl ? ' has-today' : ''}`}>
      {todayUrl && (
        <div
          className="learn-today-bg"
          aria-hidden="true"
          style={{ backgroundImage: `url("${todayUrl}")` }}
        />
      )}
      {modes}
      {todayView}
      {rankUp && <RankUp rank={rankUp} onClose={closeRankUp} />}
      {rank && <RankBadge rank={rank} />}
      <GoalBar goal={today.goal} />
      {formsNote && (
        <p className="learn-forms-notice" role="status">
          {formsNoticeLine(formsNote)}
        </p>
      )}
      <p className="learn-pace">
        {t('learn.pace.met', { n: today.pace.met, total: today.pace.total })}
        {today.pace.met < today.pace.total && (
          <>
            {' '}
            ·{' '}
            {t(
              today.pace.left.years === 0
                ? 'learn.pace.leftMonths'
                : today.pace.left.months === 0
                  ? 'learn.pace.leftYears'
                  : 'learn.pace.left',
              { y: today.pace.left.years, m: today.pace.left.months },
            )}
          </>
        )}
      </p>
      {todayUrl && (
        <button type="button" className="learn-today-open" onClick={() => setShowToday(true)}>
          <Icon name="star" size={16} /> {t('collab.today.open')}
        </button>
      )}
      {/* The courses (T18-02): the recommended one is the main button; the rest of the ways in a sheet. */}
      {today.due.length + today.fresh.length === 0 ? (
        <p className="learn-courses-none">{t('learn.course.none')}</p>
      ) : (
        <Courses
          courses={firstStudy ? firstCourses(today.courses) : today.courses}
          onStart={(c) => start(c.minutes, undefined, c.cards)}
        />
      )}
      <Button variant="secondary" className="learn-other" onClick={() => setOther(true)}>
        {t('learn.other')}
      </Button>
      {tickets && (
        <TicketBar
          view={tickets}
          onUse={collab ? () => (setMade(false), setDrawing(true)) : null}
          onRequests={collab ? () => setListing(true) : null}
        />
      )}
      {listing && tickets && collab && (
        <CollabRequests
          view={tickets}
          cardsApi={collab}
          onOpen={(r) => {
            setListing(false);
            setSheet(r);
          }}
          onClose={() => setListing(false)}
        />
      )}
      {sheet && collab && (
        <CollabSheet
          api={api}
          sheetApi={collab}
          request={sheet}
          onClose={() => setSheet(null)}
          onChanged={loadTickets}
        />
      )}
      {made && (
        <p className="note" role="status">
          {t('collab.made')}
        </p>
      )}
      {drawing && tickets && collab && (
        <CollabDraw
          api={api}
          cardsApi={collab}
          view={tickets}
          partner={partner?.data.key ?? null}
          onClose={() => setDrawing(false)}
          onMade={(id) => {
            setDrawing(false);
            setMade(true);
            loadTickets();
            // The new request's sheet opens at once (T12-09).
            void api
              .collab()
              .then((v) => setSheet(v.requests.find((r) => r.requestId === id) ?? null));
          }}
        />
      )}
      {partner && (
        <PartnerBox
          api={partner}
          moment="GREET"
          {...(audio ? { onSpeak: (s: string) => void voice.speak(s) } : {})}
        />
      )}
      {other && (
        <Sheet
          title={t('learn.otherTitle')}
          onClose={() => setOther(false)}
          className="learn-other-sheet"
        >
          <p>{t('learn.todayCards', { due: today.due.length, fresh: today.fresh.length })}</p>
          <button
            type="button"
            className="learn-today"
            onClick={() => start('TODAY')}
            disabled={today.due.length + today.fresh.length === 0}
          >
            <span className="learn-today-title">{t('learn.allToday')}</span>
            <span className="learn-today-est">
              {today.due.length + today.fresh.length === 0
                ? t('learn.todayNone')
                : t('learn.todayEstimate', {
                    min: estimateMinutes(today.due.length, today.fresh.length),
                    n: today.due.length + today.fresh.length,
                  })}
            </span>
          </button>
          <div className="learn-buttons learn-small">
            {MINUTES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => start(m)}
                disabled={today.due.length + today.fresh.length === 0}
              >
                {t('learn.minutes', { n: m })}
              </button>
            ))}
            <button type="button" onClick={() => start(null)} disabled={today.due.length === 0}>
              {t('learn.reviewOnly', { n: today.due.length })}
            </button>
          </div>
          <ModeButtons offers={today.offers} onStart={(m) => start('TODAY', m)} />
        </Sheet>
      )}
      <p>
        {t('learn.dayWallet', { n: fmt(today.capped), pt: fmt(w.PT) })}
        {w.ETOILE > 0 ? `・${t('learn.etoile', { n: fmt(w.ETOILE) })}` : ''}
      </p>
      {!audio && <p className="note">{t('learn.noVoice')}</p>}
    </div>
  );
}

const AUTO_NEXT_MS = 800;
/** The study session's next after a right answer (T17-09, docs/02 §10.13): always, a little sooner. */
export const STUDY_AUTO_NEXT_MS = 700;
const SWIPE_PX = 60;

export function QuestionView({
  card,
  item,
  pool,
  progress,
  dayPoints,
  voice,
  time,
  autoNext,
  cefr,
  said,
  streak = 0,
  bare = false,
  compact = false,
  onPaused,
  onAnswer,
  onNext,
  onQuit,
}: {
  card: QueueCard;
  item: VocabItem;
  pool: readonly VocabItem[];
  progress: { at: number; of: number };
  dayPoints: number;
  voice: Voice | null;
  time: StudyTime | undefined;
  /** Next by itself 0.8 s after a right answer (a setting, T9-04). */
  autoNext: boolean;
  /** The French rank's step (the gold badge on top, T12-15). */
  cefr?: string | undefined;
  /** A character said this word in a scene (shown after the answer instead of the example, T15-07). */
  said?: Said | undefined;
  /** This session's run of right answers, shown small from 2 (T18-02; never days in a row). */
  streak?: number;
  /** Without its top bar (the study session has its own, T17-03). */
  bare?: boolean;
  /**
   * The study session's small card over her photo (T17-09, docs/02 §10.13, docs/06 §4.15): the word
   * (and the mode's chip) and the choices only; after the answer no explanation and no 「次へ」 —
   * a right one stays lit green and goes on by itself, a wrong one folds the card to one line of the
   * answer that a tap anywhere (or a swipe left) takes on. Today's study never sets it.
   */
  compact?: boolean;
  /** A pause ended after this long (a timed session is lengthened by it). */
  onPaused: (ms: number) => void;
  onAnswer: (verdict: Verdict, ms: number, text?: string) => Promise<ReviewOutcome>;
  onNext: (outcome: ReviewOutcome | null) => void;
  onQuit: () => void;
}) {
  const q: Question = useMemo(
    () => buildQuestion(item, card.mode, pool, card.memory.reps),
    [item, card, pool],
  );
  const shown = useRef(performance.now());
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  const [result, setResult] = useState<{
    verdict: Verdict;
    outcome: ReviewOutcome | null;
    settled?: boolean;
  } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const say = (text: string) => void voice?.speak(text).catch(() => undefined);
  useEffect(() => {
    if (q.prompt.kind === 'AUDIO') say(q.prompt.speak);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const submit = async (verdict: Verdict, text?: string) => {
    const ms = performance.now() - shown.current;
    setResult({ verdict, outcome: null });
    try {
      setResult({ verdict, outcome: await onAnswer(verdict, ms, text), settled: true });
    } catch {
      setResult({ verdict, outcome: null, settled: true });
    }
  };
  const insert = (ch: string) => {
    const el = input.current;
    const at = el?.selectionStart ?? typed.length;
    const end = el?.selectionEnd ?? at;
    setTyped(typed.slice(0, at) + ch + typed.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + ch.length, at + ch.length);
    });
  };
  const [paused, setPaused] = useState<number | null>(null);
  const nexted = useRef(false);
  const goNext = () => {
    if (!result || nexted.current) return;
    // The study's card goes on only once the answer is scored (a missed card must come back, T17-09).
    if (compact && !result.settled) return;
    nexted.current = true;
    onNext(result.outcome);
  };
  const pause = () => setPaused(performance.now());
  const resume = () => {
    if (paused !== null) onPaused(performance.now() - paused);
    setPaused(null);
  };
  const pick = (i: number) => {
    if (result || q.answer.kind !== 'CHOICE' || i >= q.answer.choices.length) return;
    if (card.mode === 'SOUND' && voice === null) return;
    setPicked(i);
    void submit(scoreChoice(i, q.answer));
  };
  const replay = () => {
    if (q.prompt.kind === 'AUDIO') say(q.prompt.speak);
    else if (result) say(withArticle(item));
  };
  // The keys (T9-04): 1–4 answer, Enter next, Space hear again, Esc pause.
  const keys = useRef({ goNext, pick, replay, pause, resume, paused, result });
  keys.current = { goNext, pick, replay, pause, resume, paused, result };
  useKeyLayer(KEY_LAYER.screen, (e): KeyResult => {
    const k = keys.current;
    const el = e.target as HTMLElement | null;
    // a focused button takes its own Enter and Space
    const button = el?.tagName === 'BUTTON' && !(el as HTMLButtonElement).disabled;
    if (e.key === 'Escape') {
      if (k.paused !== null) k.resume();
      else k.pause();
      return 'taken';
    }
    if (k.paused !== null || typing(e)) return 'native';
    if (/^[1-4]$/.test(e.key) && !k.result) {
      k.pick(Number(e.key) - 1);
      return 'taken';
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (button) return 'native';
      if (e.key === 'Enter' && k.result) k.goNext();
      else if (e.key === ' ') k.replay();
      return 'taken';
    }
    return 'pass';
  });
  // Next by itself after a right answer, once the points are in (never after a wrong one).
  // The study session always goes on by itself after a right answer, a little sooner (T17-09).
  useEffect(() => {
    if (
      !(autoNext || compact) ||
      paused !== null ||
      result?.verdict !== 'CORRECT' ||
      !result.outcome
    )
      return;
    const id = setTimeout(() => keys.current.goNext(), compact ? STUDY_AUTO_NEXT_MS : AUTO_NEXT_MS);
    return () => clearTimeout(id);
  }, [autoNext, compact, paused, result]);
  // The study's wrong answer: a tap anywhere on the screen goes on (never by itself, T17-09).
  const missed = compact && result !== null && result.verdict !== 'CORRECT';
  useTapAnywhere(
    missed && result?.settled === true && paused === null,
    () => keys.current.goNext(),
    result,
  );
  // A swipe to the left after the answer is next (the iPhone).
  const touch = useRef<{ x: number; y: number } | null>(null);
  const p = q.prompt;
  // What the card brings if answered right (the reward's own calculation, before the strength).
  const worth = answerPoints(
    {
      mode: card.mode,
      rating: 'GOOD',
      wasDue: card.memory.state !== 0,
      wasNew: card.memory.state === 0,
    },
    REWARDS,
  );
  return (
    <div
      className={`learn-question${result ? ' answered' : ''}${compact ? ' compact' : ''}${missed ? ' missed' : ''}`}
      onTouchStart={(e) => {
        const tch = e.touches[0];
        touch.current = tch ? { x: tch.clientX, y: tch.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const from = touch.current;
        const tch = e.changedTouches[0];
        touch.current = null;
        if (!from || !tch) return;
        const dx = tch.clientX - from.x;
        if (dx < -SWIPE_PX && Math.abs(tch.clientY - from.y) < Math.abs(dx) / 2) goNext();
      }}
    >
      {!bare && (
        <div className="learn-topbar ds-learn-top">
          <Button className="learn-quit" onClick={onQuit}>
            {t('learn.quitShort')}
          </Button>
          <span className="learn-progress">
            <span className="learn-progress-text">
              {t('learn.todayProgress')}{' '}
              <b className="ds-num">{t('learn.progress', { at: progress.at, of: progress.of })}</b>
            </span>
            <span
              className="learn-bar"
              role="progressbar"
              aria-label={t('learn.progress', { at: progress.at, of: progress.of })}
              aria-valuemin={0}
              aria-valuemax={progress.of}
              aria-valuenow={progress.at - 1}
            >
              <span style={{ width: `${((progress.at - 1) / Math.max(1, progress.of)) * 100}%` }} />
            </span>
          </span>
          {streak >= 2 && <span className="learn-streak">{t('learn.streak', { n: streak })}</span>}
          {/* The points of a right answer rise by the bar (the small tier, T18-02; its sound is the answer's). */}
          {result?.outcome && result.outcome.earned > 0 && (
            <span className="learn-gain">
              <Ceremony
                event="points_gain"
                from={0}
                to={result.outcome.earned}
                silent
                onClose={() => undefined}
              />
            </span>
          )}
          {cefr && (
            <span className="learn-rank-mini" aria-label={t('learn.rank.title', { cefr })}>
              <span aria-hidden="true">{cefr}</span>
            </span>
          )}
        </div>
      )}
      {(!result || (compact && !missed)) && (
        <div
          className={`learn-card${item.gender && card.mode !== 'GENDER' ? ` gender-${item.gender}` : ''}`}
        >
          <div className="learn-card-head">
            <span className="ds-chip-static learn-mode-chip">{tk(`learn.mode.${card.mode}`)}</span>
            {compact ? (
              // The study's card: only the points of a right answer (the small tier, T18-02), no worth
              // line; 「わからない」 small on the chip's row (no footer row of its own).
              result ? (
                result.outcome &&
                result.outcome.earned > 0 && (
                  <span className="learn-gain">
                    <Ceremony
                      event="points_gain"
                      from={0}
                      to={result.outcome.earned}
                      silent
                      onClose={() => undefined}
                    />
                  </span>
                )
              ) : (
                <Button
                  variant="secondary"
                  className="learn-giveup"
                  disabled={card.mode === 'SOUND' && voice === null}
                  onClick={() => void submit('WRONG')}
                >
                  {t('learn.giveUp')}
                </Button>
              )
            ) : (
              <span
                className="learn-card-points"
                title={t('learn.dayPoints', { n: fmt(dayPoints) })}
              >
                <Icon name={POINT_ICON} size={16} />{' '}
                {worth > 0 ? t('learn.earned', { n: fmt(worth) }) : t('learn.cardPractice')}
              </span>
            )}
            {item.gender && card.mode === 'RECOG' && p.kind === 'WORD' && (
              <GenderBadge gender={item.gender} />
            )}
          </div>
          <div className="learn-prompt">
            {p.kind === 'WORD' && (
              <p className="learn-word" lang="fr">
                {p.text}
              </p>
            )}
            {p.kind === 'WORD' && card.mode === 'RECOG' && !compact && (
              // The word's sound and kind (not in the sound and le/la questions, where they would give it away).
              <p className="learn-entry-info">
                {item.ipa && <span className="learn-ipa">/{item.ipa}/</span>}
                <span className="learn-pos">
                  <Icon name={posIcon(item.pos)} size={14} /> {tk(`learn.pos.${item.pos}`)}
                </span>
              </p>
            )}
            {p.kind === 'MEANING' && (
              <p className="learn-word">
                {p.text} <small>（{tk(`learn.pos.${p.pos}`)}）</small>
              </p>
            )}
            {p.kind === 'AUDIO' && (
              <p className="learn-word learn-listen">
                <Icon name="speaker" size={40} />
              </p>
            )}
            {p.kind === 'SENTENCE' && (
              <>
                <p className="learn-word learn-sentence" lang="fr">
                  {p.text}
                </p>
                <p className="learn-translation">{p.translation}</p>
              </>
            )}
          </div>
          {voice && (p.kind === 'AUDIO' || (p.kind === 'WORD' && card.mode === 'RECOG')) && (
            <button
              type="button"
              className="learn-say"
              onClick={() => say(p.kind === 'AUDIO' ? p.speak : withArticle(item))}
              aria-label={t(p.kind === 'AUDIO' ? 'learn.play' : 'learn.playWord')}
            >
              <Icon name="speaker" size={22} />
            </button>
          )}
        </div>
      )}
      {result && !compact && (
        <Feedback
          item={item}
          verdict={result.verdict}
          outcome={result.outcome}
          say={voice ? say : null}
          said={said}
        />
      )}
      {missed ? (
        // One line of the answer at the bottom; the photo stays seen (T17-09). A tap anywhere goes on.
        <button
          type="button"
          className="study-wrong"
          onClick={goNext}
          aria-label={`${t('study.wrongLine', { answer: withArticle(item), meaning: item.meanings[0] ?? '' })}　${t('study.tapNext')}`}
        >
          <span className="study-wrong-text">
            {t('study.wrongLine', { answer: withArticle(item), meaning: item.meanings[0] ?? '' })}
          </span>
          <span className="study-wrong-next" aria-hidden="true">
            <Icon name="chevronRight" size={18} />
          </span>
        </button>
      ) : q.answer.kind === 'CHOICE' && card.mode === 'SOUND' ? (
        <div className="learn-choices learn-sounds">
          {q.answer.choices.map((c, i) => (
            <span
              key={i}
              className={`learn-sound${result ? (i === (q.answer as { correct: number }).correct ? ' right' : picked === i ? ' wrong' : '') : ''}`}
            >
              <button
                type="button"
                className="learn-sound-play"
                onClick={() => say(c.speak ?? c.label)}
                aria-label={t('learn.playChoice', { n: i + 1 })}
              >
                <Icon name="speaker" size={18} /> {i + 1}
              </button>
              <button
                type="button"
                className="learn-choice"
                disabled={result !== null || voice === null}
                aria-pressed={picked === i}
                onClick={() => pick(i)}
              >
                {t('learn.pick', { n: i + 1 })}
                {result && i === (q.answer as { correct: number }).correct && (
                  <span className="learn-right-mark">{t('learn.right')}</span>
                )}
              </button>
            </span>
          ))}
        </div>
      ) : q.answer.kind === 'CHOICE' ? (
        <div className="learn-choices grid">
          {q.answer.choices.map((c, i) => {
            const right = result !== null && i === (q.answer as { correct: number }).correct;
            return (
              <button
                key={i}
                type="button"
                disabled={result !== null}
                aria-pressed={picked === i}
                className={`learn-choice${result ? (right ? ' right' : picked === i ? ' wrong' : '') : ''}`}
                // The development server marks the right choice for the UI's screenshots (T18-05); never in a built app.
                {...(import.meta.env.DEV && i === (q.answer as { correct: number }).correct
                  ? { 'data-dev-right': '' }
                  : {})}
                onClick={() => pick(i)}
              >
                <kbd className="learn-key" aria-hidden="true">
                  {i + 1}
                </kbd>
                <span
                  className="learn-choice-label"
                  {...(card.mode === 'GENDER' ? { lang: 'fr' } : {})}
                >
                  {c.label}
                </span>
                {right && <span className="learn-right-mark">{t('learn.right')}</span>}
              </button>
            );
          })}
        </div>
      ) : (
        <form
          className="learn-typed"
          onSubmit={(e) => {
            e.preventDefault();
            if (result || q.answer.kind !== 'TYPED') return;
            void submit(scoreTyped(typed, q.answer), typed);
          }}
        >
          <input
            ref={input}
            lang="fr"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={result !== null}
            aria-label={t('learn.answer')}
            autoFocus
          />
          <div className="learn-accents" aria-label={t('learn.accents')}>
            {ACCENTS.map((a) => (
              <button key={a} type="button" onClick={() => insert(a)} disabled={result !== null}>
                {a}
              </button>
            ))}
          </div>
          <Button type="submit" variant="primary" disabled={result !== null}>
            {t('learn.check')}
          </Button>
        </form>
      )}
      {!compact && (
        <div className="learn-footer">
          <span className="learn-keys" aria-hidden="true">
            {t(
              result
                ? 'learn.keysAfter'
                : q.answer.kind === 'TYPED'
                  ? 'learn.keysTyped'
                  : 'learn.keys',
            )}
          </span>
          {result ? (
            <Button variant="primary" chevron className="learn-next" onClick={goNext}>
              {t('learn.next')}
            </Button>
          ) : (
            // 「わからない」: the answer shown, scored as missed (no points, the card comes back).
            <Button
              variant="secondary"
              className="learn-giveup"
              disabled={card.mode === 'SOUND' && voice === null}
              onClick={() => void submit('WRONG')}
            >
              {t('learn.giveUp')}
            </Button>
          )}
        </div>
      )}
      {paused !== null && (
        <div className="learn-pause" role="dialog" aria-modal="true" aria-label={t('learn.paused')}>
          <p>{t('learn.paused')}</p>
          <button type="button" onClick={resume} autoFocus>
            {t('learn.resume')}
          </button>
          <button type="button" onClick={onQuit}>
            {t('learn.quit')}
          </button>
        </div>
      )}
    </div>
  );
}

function Stats({ api }: { api: LearningApi }) {
  const [s, setS] = useState<LearningStats | null>(null);
  // Only the forms asked (T9-09).
  const [asked, setAsked] = useState<readonly Mode[] | null>(null);
  useEffect(() => {
    void api.stats().then(setS);
    void api.settings().then((x) => setAsked(x.modes));
  }, [api]);
  if (!s) return <Loading text={t('app.loading')} />;
  return (
    <div className="learn-stats">
      <p>{t('learn.stats.days', { n: s.daysThisMonth })}</p>
      <p>
        {s.retention === null
          ? t('learn.stats.noRetention')
          : t('learn.stats.retention', { n: Math.round(s.retention * 100) })}
      </p>
      {/* T12-16: row cards in white panels instead of tables. */}
      <div className="ds-panel learn-stats-panel">
        <h4>{t('learn.stats.learned')}</h4>
        <ul className="ds-rowcards" aria-label={t('learn.stats.learned')}>
          {s.learnedByCefr.map((r) => (
            <li key={r.cefr ?? '-'} className="ds-rowcard learn-stat-row">
              <b className="learn-stat-name">{r.cefr ?? t('learn.stats.userWords')}</b>
              <span className="learn-stat-value">
                {t('learn.stats.words', { n: r.learned, of: r.total })}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="ds-panel learn-stats-panel">
        <h4>{t('learn.stats.forecast')}</h4>
        <ul className="learn-forecast" aria-label={t('learn.stats.forecast')}>
          {s.dueForecast.map((n, i) => (
            <li key={i}>
              <span className="learn-forecast-day">
                {i === 0 ? t('learn.stats.today') : t('learn.stats.inDays', { n: i })}
              </span>
              <b className="ds-num">{n}</b>
            </li>
          ))}
        </ul>
      </div>
      <div className="ds-panel learn-stats-panel">
        <h4>{t('learn.stats.byMode')}</h4>
        <ul className="ds-rowcards" aria-label={t('learn.stats.byMode')}>
          {s.byMode
            .filter((m) => !asked || asked.includes(m.mode))
            .map((m) => (
              <li key={m.mode} className="ds-rowcard learn-stat-row">
                <b className="learn-stat-name">{tk(`learn.mode.${m.mode}`)}</b>
                <span className="learn-stat-value">
                  {m.reviews === 0
                    ? '—'
                    : t('learn.stats.accuracy', {
                        n: Math.round((m.correct / m.reviews) * 100),
                        of: m.reviews,
                      })}
                </span>
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}

function Decks({ api }: { api: LearningApi }) {
  const [decks, setDecks] = useState<DeckRow[] | null>(null);
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const load = () => void api.decks().then(setDecks);
  useEffect(load, [api]);
  if (!decks) return <Loading text={t('app.loading')} />;
  return (
    <div className="learn-decks">
      {/* T12-16: a toggle per deck instead of a checkbox. */}
      <ul className="ds-rowcards learn-deck-list" aria-label={t('learn.tab.DECKS')}>
        {decks.map((d) => (
          <li key={d.id} className="ds-rowcard learn-deck">
            <Toggle
              label={d.name}
              note={t('learn.decks.words', { n: d.words })}
              checked={d.enabled}
              onChange={(on) => void api.setDeck(d.id, on).then(load)}
            />
          </li>
        ))}
      </ul>
      <h3>{t('learn.decks.import')}</h3>
      <p className="note">{t('learn.decks.format')}</p>
      <label>
        {t('learn.decks.name')} <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {/* T12-16: a button opens the file picker (no bare file input). */}
      <Button variant="secondary" onClick={() => file.current?.click()}>
        {t('learn.decks.file')}
      </Button>
      <input
        ref={file}
        type="file"
        accept=".csv,text/csv"
        hidden
        aria-label={t('learn.decks.file')}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const r = await api.importCsv(
            name.trim() || f.name.replace(/\.csv$/i, ''),
            await readText(f),
          );
          setMessage(
            t('learn.decks.imported', { n: r.added }) +
              (r.issues.length > 0
                ? ` ${t('learn.decks.issues', { lines: r.issues.map((x) => `${x.line}（${tk(`learn.csv.${x.problem}`)}）`).join('、') })}`
                : ''),
          );
          e.target.value = '';
          load();
        }}
      />
      {message && <p role="status">{message}</p>}
    </div>
  );
}

/** A file's text (FileReader: in every webview, and in the tests' DOM). */
const readText = (f: Blob) =>
  new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsText(f, 'utf-8');
  });

function Settings({
  api,
  prefs,
  onPrefs,
}: {
  api: LearningApi;
  prefs: LearnPrefs;
  onPrefs: (p: LearnPrefs) => void;
}) {
  const sizeNow = partnerSizeFor(prefs, usePortrait());
  const [s, setS] = useState<LearningSettings | null>(null);
  useEffect(() => {
    void api.settings().then(setS);
  }, [api]);
  if (!s) return <Loading text={t('app.loading')} />;
  const save = (v: LearningSettings) => {
    setS(v);
    void api.saveSettings(v);
  };
  return (
    <div className="learn-settings">
      <label>
        {t('learn.settings.pace')}{' '}
        <select
          value={s.paceYears}
          onChange={(e) => save({ ...s, paceYears: Number(e.target.value) })}
        >
          {learningNumbers.pace.years.choices.map((y) => (
            <option key={y} value={y}>
              {t(
                y === learningNumbers.pace.years.default
                  ? 'learn.settings.paceDefault'
                  : 'learn.settings.paceYears',
                { n: y },
              )}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="learn-modes">
        <legend>{t('learn.settings.modes')}</legend>
        {MODES.map((m) => (
          <Toggle
            key={m}
            label={tk(`learn.mode.${m}`)}
            checked={s.modes.includes(m)}
            // at least one form stays on
            disabled={s.modes.length === 1 && s.modes.includes(m)}
            onChange={(on) =>
              save({ ...s, modes: MODES.filter((x) => (x === m ? on : s.modes.includes(x))) })
            }
          />
        ))}
        <p className="help">
          {t(s.modes.includes('RECOG') ? 'learn.settings.modesHelp' : 'learn.settings.noRecog')}
        </p>
        {/* T23-09: more forms than a day of 100 holds put reviews off to the next study day. */}
        <p className="help learn-forms-day">
          {t('learn.settings.formsDay', { n: learningNumbers.pace.perDayMax })}
        </p>
      </fieldset>
      <fieldset>
        <legend>{t('learn.settings.partner')}</legend>
        <Toggle
          label={t('learn.settings.lines')}
          checked={prefs.lines}
          onChange={(lines) => onPrefs({ ...prefs, lines })}
        />
        <Toggle
          label={t('learn.settings.speak')}
          checked={prefs.speak}
          disabled={!prefs.lines}
          onChange={(speak) => onPrefs({ ...prefs, speak })}
        />
      </fieldset>
      <fieldset className="learn-size">
        <legend>{t('learn.settings.size')}</legend>
        <Segmented
          label={t('learn.settings.size')}
          options={PARTNER_SIZES.map((x) => ({ id: x, label: tk(`learn.size.${x}`) }))}
          value={sizeNow}
          onChange={(x) => onPrefs({ ...prefs, partnerSize: x })}
        />
        <p className="help">{t('learn.settings.sizeHelp')}</p>
      </fieldset>
      <fieldset>
        <legend>{t('learn.settings.flow')}</legend>
        <Toggle
          label={t('learn.settings.autoNext')}
          checked={prefs.autoNext}
          onChange={(autoNext) => onPrefs({ ...prefs, autoNext })}
        />
      </fieldset>
      <fieldset>
        <legend>{t('learn.settings.bonus')}</legend>
        <Segmented<BonusStrength>
          label={t('learn.settings.bonus')}
          options={BONUS_STRENGTHS.map((b) => ({ id: b, label: tk(`learn.bonus.${b}`) }))}
          value={s.bonusStrength}
          onChange={(b) => save({ ...s, bonusStrength: b })}
        />
      </fieldset>
    </div>
  );
}

/**
 * The first study of the first hour (T22-05): the shortest course (3 minutes) recommended, whatever
 * today's cards left; the courses' numbers are the same.
 * @see docs/02_gdd.md §17.7
 */
export function firstCourses<
  C extends { readonly minutes: number; readonly recommended: boolean; readonly all?: boolean },
>(courses: readonly C[]): C[] {
  const short = Math.min(...courses.filter((c) => !c.all).map((c) => c.minutes));
  return courses.map((c) => ({ ...c, recommended: !c.all && c.minutes === short }));
}
