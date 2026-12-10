/**
 * What the learning screen asks of learning.db (T5-07), over the UI thread's executor. The
 * device's clock and local date are read here (the packages take them as arguments).
 * @see docs/06_ui_ux.md §4.15, docs/02_gdd.md §10
 */
import {
  AUDIO_MODES,
  dayGoal,
  frenchRank,
  modeOffers,
  courseOffers,
  type CourseOffer,
  rankedUp,
  vocabFromCsv,
  type Cefr,
  type DayGoal,
  type FrenchRank,
  type ModeOffer,
  type CsvIssue,
  type Mode,
  type QueueCard,
  type Verdict,
  type VocabItem,
  type Wallet,
  tailwindDraw,
  inDayMs,
  roundLeft,
} from '@etoile/learning';
import {
  dayPoints,
  enabledItems,
  learnedItems,
  learnedWords,
  learnedOfDeck,
  partnerKey,
  partnerChosen,
  rankSeen,
  setPartnerKey,
  setRankSeen,
  installDeck,
  formsNotice,
  seeFormsNotice,
  learningSettings,
  learningStats,
  listDecks,
  nextUserDeckId,
  recordReview,
  saveLearningSettings,
  setDeckEnabled,
  todaysCards,
  walletBalances,
  type DeckRow,
  type LearningSettings,
  type LearningStats,
  type ReviewOutcome,
  type SqlExecutor,
  collabRequests,
  collabState,
  setCollabArt,
  setCollabFavorite,
  pickCollabToday,
  collabToday,
  collabRequest,
  useCollabTicket,
  addNewCardsToday,
  practiceCards,
  returnTopics,
  topicState,
  tailwindStock,
  drawTailwind,
  returnTailwind,
  useTopics,
  itemsByIds,
  itemsByLemmas,
  recordPairWords,
  pairWordsOf,
  pairLines,
  type PairLine,
  type PairWord,
  type PairWordEntry,
  type Topic,
  type TopicAction,
  type TopicState,
  type CollabRequestRow,
  type CollabState,
  learningCalendar,
  syncLearningCalendar,
  wordPace,
} from '@etoile/persistence';
import type { CollabProposal } from '@etoile/learning';
import { learningNumbers, prepareLearning } from './setup.ts';
import { PARIS_DECK, parisMapOf, wordsOfSpot, type DistrictView } from './paris.ts';

/** The device's local date 'YYYY-MM-DD'. */
export const localDateOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The device's local midnight of a 'YYYY-MM-DD' (ms). */
const localMidnight = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y!, m! - 1, d!).getTime();
};

/** The learning's moment (ADR-026): the learning calendar's date and the time within it. */
export interface LearningMoment {
  /** The time as ISO (the calendar's day plus the time studied into it). */
  readonly now: string;
  /** The learning calendar's date 'YYYY-MM-DD'. */
  readonly day: string;
}

export interface TodayView {
  readonly due: readonly QueueCard[];
  readonly fresh: readonly QueueCard[];
  /** Today's points (before the strength; no daily cap since T23-04). */
  readonly capped: number;
  readonly wallet: Wallet;
  /** Answers given today (T12-07). */
  readonly answered: number;
  /** The forms asked, each a big button: today's cards, the points' type and what they would bring. */
  readonly offers: readonly ModeOffer[];
  /** Today's goal: every card of today (docs/02 §10.10). */
  readonly goal: DayGoal;
  /** The courses of the start (T18-02): 3 and 10 minutes, what each would bring, the one recommended; then 「今日の分を全部」 (T23-02). */
  readonly courses: readonly CourseOffer[];
  /** The new words' pace (T23-02): the built-in words met, their number, and the time left to one round at the chosen pace. */
  readonly pace: { readonly met: number; readonly total: number; readonly years: number; readonly left: { readonly years: number; readonly months: number } };
}

/** Collab tickets and requests (T12-08). */
export interface CollabView extends CollabState {
  /** Every request, the latest first. */
  readonly requests: readonly CollabRequestRow[];
}

/** The French rank and the step last shown (T12-07). */
export interface RankView {
  readonly rank: FrenchRank;
  readonly seen: Cefr | null;
  /** A step above the one last shown (the rank-up to celebrate). */
  readonly up: boolean;
}

export interface LearningApi {
  /** Counts the open save's days into the learning calendar (docs/02 §10.14); the days added. */
  sync(): Promise<number>;
  /** The learning calendar's date and time (docs/02 §10.14). */
  moment(): Promise<LearningMoment>;
  today(audio: boolean): Promise<TodayView>;
  items(): Promise<VocabItem[]>;
  /** The words answered right, the latest first (the learning partner's lines, T6-14). */
  learned(limit: number): Promise<VocabItem[]>;
  answer(cardId: number, verdict: Verdict, responseMs: number, answerText?: string): Promise<ReviewOutcome>;
  stats(): Promise<LearningStats>;
  decks(): Promise<DeckRow[]>;
  setDeck(deckId: string, enabled: boolean): Promise<void>;
  importCsv(name: string, text: string): Promise<{ added: number; issues: CsvIssue[] }>;
  settings(): Promise<LearningSettings>;
  saveSettings(s: LearningSettings): Promise<void>;
  /** The forms the one-time switch set (T23-09), to tell once; `seeFormsNotice` marks it told. */
  formsNotice(): Promise<Mode[] | null>;
  seeFormsNotice(): Promise<void>;
  /** The French rank (T12-07) and the step last shown; `markRank` records one as shown. */
  rank(): Promise<RankView>;
  markRank(cefr: Cefr): Promise<void>;
  /** The learning partner, a main character's content id shared by every save (T12-07). */
  partner(): Promise<string | null>;
  /** Whether a partner (or 「なし」) was ever chosen (T17-07). */
  partnerChosen(): Promise<boolean>;
  setPartner(key: string | null): Promise<void>;
  /** Collab tickets (T12-08): the points toward the next one, the unused tickets, the requests. */
  collab(): Promise<CollabView>;
  /** Uses a ticket for one of its cards; the request's id (null: the ticket was already used). */
  useTicket(ticketId: number, card: CollabProposal, fanService: number): Promise<number | null>;
  /** Keeps a request's imported picture (T12-09). */
  setRequestArt(requestId: number, hash: string | null): Promise<void>;
  /** Fixes a finished picture as the home's background; null: today's picture only (T12-10). */
  setFavorite(requestId: number | null): Promise<void>;
  /**
   * Today's collab picture (T12-10): picked once the day's goal is met (a finished one with the
   * partner in it), kept all day; `fresh` the first time. Null: none.
   */
  pickToday(partner: string, lines: number): Promise<CollabToday | null>;
  /** Today's picture if one was picked today. */
  todayArt(): Promise<CollabToday | null>;
  /** Topics held and the count toward the next (ADR-021, T15-01). */
  topics(): Promise<TopicState>;
  /** Uses topics for an action in the game `save` (the chosen one first); null when short. */
  useTopics(count: number, action: TopicAction, save: string, first?: number): Promise<Topic[] | null>;
  /** Gives topics back (the game refused the action). */
  returnTopics(ids: readonly number[]): Promise<void>;
  /** The tailwind's stock (T19-05): graded right answers kept, the cap, the week's draw and the bonus strength. */
  tailwind(): Promise<{ readonly stock: number; readonly cap: number; readonly perWeek: number; readonly pct: number }>;
  /** Draws the week's share for a save's practice (T19-05); nothing at 「表示のみ」. */
  drawTailwind(): Promise<{ readonly use: number; readonly pct: number }>;
  /** Gives a draw back (the save already had the week's). */
  returnTailwind(answers: number): Promise<void>;
  /** Adds new cards for today (no card of today left, T15-02); false at the setting's bound. */
  addNewToday(count: number): Promise<boolean>;
  /** Practice cards of the words last answered right (a locked scene with no card left, T15-03; no points, no topic). */
  practice(count: number, spot?: string): Promise<QueueCard[]>;
  /** The Paris map (T15-06): the districts, their words and which are open. */
  parisMap(): Promise<DistrictView[]>;
  /** The items of these ids, in that order (a topic's words, T15-07). */
  itemsOf(ids: readonly string[]): Promise<VocabItem[]>;
  /** The items of these lemmas (`lemma` or `lemma:form`; a message's words, T15-07). */
  itemsOfLemmas(lemmas: readonly string[]): Promise<VocabItem[]>;
  /** Records words met in a scene with a character (the pair word book, T15-07). */
  recordPairWords(characterKey: string, speaker: string, words: readonly PairWordEntry[]): Promise<number>;
  /** A character's pair word book, the newest first. */
  pairWords(characterKey: string): Promise<PairWord[]>;
  /** Who said each word last (shown after its card instead of the example). */
  pairLines(): Promise<Map<string, PairLine>>;
}

/** Today's collab picture and the index of the line said with it (T12-10). */
export interface CollabToday {
  readonly request: CollabRequestRow;
  readonly line: number;
  readonly fresh: boolean;
}

/**
 * The API over learning.db; `clock` (the device's time) is injectable for tests. `game`, the open
 * save's database, moves the learning calendar on by the days the save moved on (ADR-026).
 * The learning's "today" is the learning calendar's date; its time is the real time passed since
 * the day's study began (from the day's last answer after a restart), stopping at 23:59, so
 * FSRS's minute steps come back the same day.
 * @see docs/02_gdd.md §10.14
 */
export function learningApi(db: SqlExecutor, clock: () => Date = () => new Date(), game?: SqlExecutor): LearningApi {
  const ready = () => prepareLearning(db, clock().toISOString());
  const cfg = learningNumbers;
  const sync = async () => (game ? syncLearningCalendar(game, db).catch(() => 0) : 0);
  let today: { date: string; base: number; startedAt: number } | null = null;
  const moment = async (): Promise<LearningMoment> => {
    await ready();
    await sync();
    const real = clock();
    const cal = await learningCalendar(db, localDateOf(real));
    if (!today || today.date !== cal.date) {
      // The time never goes back within a day: from the day's last answer (a restart, the switch's day).
      const [r] = await db.query('SELECT MAX(reviewed_at) AS at FROM review_logs WHERE local_date = ?', [cal.date]);
      const last = r?.['at'] ? Date.parse(String(r['at'])) - localMidnight(cal.date) : 0;
      today = { date: cal.date, base: Number.isFinite(last) ? Math.max(0, last) : 0, startedAt: real.getTime() };
    }
    const at = new Date(localMidnight(cal.date) + inDayMs(today.base, today.startedAt, real.getTime()));
    return { now: at.toISOString(), day: cal.date };
  };
  return {
    sync,
    moment,
    today: async (audio) => {
      const { now, day } = await moment();
      // Without any voice, audio cards are not asked (they wait, docs/02 §10.9), nor counted in the day's 100 (T23-09).
      const q = await todaysCards(db, now, day, cfg, { without: audio ? [] : [...AUDIO_MODES] });
      const keep = (c: QueueCard) => audio || !AUDIO_MODES.has(c.mode);
      const p = await dayPoints(db, day);
      const due = q.due.filter(keep);
      const fresh = q.fresh.filter(keep);
      const settings = await learningSettings(db, cfg);
      const cards = [...due, ...fresh].map((c) => ({ mode: c.mode, isNew: c.memory.state === 0 }));
      return {
        due,
        fresh,
        capped: p.capped,
        wallet: await walletBalances(db),
        answered: p.reviews,
        offers: modeOffers(settings.modes.filter((m) => audio || !AUDIO_MODES.has(m)), cards, settings.bonusStrength, cfg.rewards),
        goal: dayGoal(p.reviews, due.length + fresh.length, cfg.goal),
        pace: await (async () => {
          const p = await wordPace(db, day, cfg);
          return { met: p.met, total: p.total, years: p.years, left: roundLeft(p.met, p.total, p.perDay) };
        })(),
        courses: await (async () => {
          const ts = await topicState(db, cfg.topics);
          return courseOffers(cards, settings.bonusStrength, cfg.rewards, cfg.courses, { progress: ts.progress, held: ts.held.length, perTopic: ts.perTopic, cap: ts.cap });
        })(),
      };
    },
    items: async () => (await ready(), enabledItems(db)),
    learned: async (limit) => (await ready(), learnedItems(db, limit)),
    answer: async (cardId, verdict, responseMs, answerText) => {
      const { now, day } = await moment();
      return recordReview(db, { cardId, verdict, responseMs, ...(answerText !== undefined ? { answerText } : {}), now, localDate: day }, cfg);
    },
    stats: async () => {
      const { now, day } = await moment();
      return learningStats(db, now, day);
    },
    decks: async () => (await ready(), listDecks(db)),
    setDeck: (id, on) => setDeckEnabled(db, id, on),
    importCsv: async (name, text) => {
      await ready();
      const id = await nextUserDeckId(db);
      const { items, issues } = vocabFromCsv(text, id);
      if (items.length === 0) return { added: 0, issues };
      await installDeck(db, { id, name, source: 'USER', items }, (await moment()).now);
      return { added: items.length, issues };
    },
    settings: async () => (await ready(), learningSettings(db, cfg)),
    saveSettings: (s) => saveLearningSettings(db, s),
    formsNotice: async () => (await ready(), formsNotice(db)),
    seeFormsNotice: () => seeFormsNotice(db),
    rank: async () => {
      await ready();
      const rank = frenchRank(await learnedWords(db, cfg.rank), cfg.rank);
      const seen = await rankSeen(db);
      return { rank, seen, up: rankedUp(seen, rank.cefr, cfg.rank) };
    },
    markRank: async (cefr) => (await ready(), setRankSeen(db, cefr)),
    partner: async () => (await ready(), partnerKey(db)),
    partnerChosen: async () => (await ready(), partnerChosen(db)),
    setPartner: async (key) => (await ready(), setPartnerKey(db, key)),
    collab: async () => {
      await ready();
      return { ...(await collabState(db, cfg.collab.pointsPerTicket)), requests: await collabRequests(db) };
    },
    setRequestArt: async (id, hash) => (await ready(), setCollabArt(db, id, hash, clock().toISOString())),
    setFavorite: async (id) => (await ready(), setCollabFavorite(db, id)),
    pickToday: async (partner, lines) => {
      const { day } = await moment();
      const got = await pickCollabToday(db, day, partner, lines);
      const request = got ? await collabRequest(db, got.pick.requestId) : undefined;
      return got && request ? { request, line: got.pick.line, fresh: got.fresh } : null;
    },
    topics: async () => (await ready(), topicState(db, cfg.topics)),
    useTopics: async (count, action, save, first) => (await ready(), useTopics(db, { count, action, save, now: (await moment()).now, ...(first !== undefined ? { first } : {}) }, cfg.topics)),
    returnTopics: (ids) => returnTopics(db, ids),
    tailwind: async () => {
      await ready();
      const stock = await tailwindStock(db);
      const strength = (await learningSettings(db, cfg)).bonusStrength;
      return { stock, cap: cfg.tailwind.cap, perWeek: cfg.tailwind.perWeek, pct: tailwindDraw(stock, strength, cfg.tailwind).pct };
    },
    drawTailwind: async () => (await ready(), drawTailwind(db, (await learningSettings(db, cfg)).bonusStrength, cfg.tailwind)),
    returnTailwind: async (answers) => (await ready(), returnTailwind(db, answers, cfg.tailwind)),
    addNewToday: async (count) => addNewCardsToday(db, (await moment()).day, count, cfg),
    practice: async (count, spot) => (await ready(), practiceCards(db, count, spot ? wordsOfSpot(spot) : [])),
    parisMap: async () => (await ready(), parisMapOf(await learnedOfDeck(db, PARIS_DECK, cfg.rank))),
    itemsOf: async (ids) => (await ready(), itemsByIds(db, ids)),
    itemsOfLemmas: async (lemmas) => (await ready(), itemsByLemmas(db, lemmas)),
    recordPairWords: async (characterKey, speaker, words) => (await ready(), recordPairWords(db, { characterKey, speaker, now: clock().toISOString(), words })),
    pairWords: async (key) => (await ready(), pairWordsOf(db, key)),
    pairLines: async () => (await ready(), pairLines(db)),
    todayArt: async () => {
      const { day } = await moment();
      const got = await collabToday(db, day);
      const request = got ? await collabRequest(db, got.requestId) : undefined;
      return got && request ? { request, line: got.line, fresh: false } : null;
    },
    useTicket: async (ticketId, card, fanService) => (await ready(), useCollabTicket(db, ticketId, card, fanService, '', clock().toISOString())),
  };
}
