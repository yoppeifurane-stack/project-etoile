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
  rankedUp,
  vocabFromCsv,
  type Cefr,
  type DayGoal,
  type FrenchRank,
  type ModeOffer,
  type CsvIssue,
  type QueueCard,
  type Verdict,
  type VocabItem,
  type Wallet,
} from '@etoile/learning';
import {
  dayPoints,
  enabledItems,
  learnedItems,
  learnedWords,
  exchangePoints,
  partnerKey,
  rankSeen,
  setPartnerKey,
  setRankSeen,
  installDeck,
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
  setCollabPrompt,
  useCollabTicket,
  type CollabRequestRow,
  type CollabState,
} from '@etoile/persistence';
import type { CollabProposal } from '@etoile/learning';
import { learningNumbers, prepareLearning } from './setup.ts';

/** The device's local date 'YYYY-MM-DD'. */
export const localDateOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export interface TodayView {
  readonly due: readonly QueueCard[];
  readonly fresh: readonly QueueCard[];
  /** Points counted today against the cap, and the cap. */
  readonly capped: number;
  readonly cap: number;
  readonly wallet: Wallet;
  /** Answers given today (T12-07). */
  readonly answered: number;
  /** The forms asked, each a big button: today's cards, the points' type and what they would bring. */
  readonly offers: readonly ModeOffer[];
  /** Today's goal: every card of today (docs/02 §10.10). */
  readonly goal: DayGoal;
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
  exchange(from: 'IT' | 'TD' | 'MP', to: 'IT' | 'TD' | 'MP', get: number): Promise<boolean>;
  /** The French rank (T12-07) and the step last shown; `markRank` records one as shown. */
  rank(): Promise<RankView>;
  markRank(cefr: Cefr): Promise<void>;
  /** The learning partner, a main character's content id shared by every save (T12-07). */
  partner(): Promise<string | null>;
  setPartner(key: string | null): Promise<void>;
  /** Collab tickets (T12-08): the points toward the next one, the unused tickets, the requests. */
  collab(): Promise<CollabView>;
  /** Uses a ticket for one of its cards; the request's id (null: the ticket was already used). */
  useTicket(ticketId: number, card: CollabProposal, fanService: number, prompt?: string): Promise<number | null>;
  /** Keeps a request's prompt and its imported picture (T12-09). */
  setRequestPrompt(requestId: number, prompt: string): Promise<void>;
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
}

/** Today's collab picture and the index of the line said with it (T12-10). */
export interface CollabToday {
  readonly request: CollabRequestRow;
  readonly line: number;
  readonly fresh: boolean;
}

/** The API over learning.db; `clock` is injectable for tests. */
export function learningApi(db: SqlExecutor, clock: () => Date = () => new Date()): LearningApi {
  const now = () => clock().toISOString();
  const day = () => localDateOf(clock());
  const ready = () => prepareLearning(db, now());
  const cfg = learningNumbers;
  return {
    today: async (audio) => {
      await ready();
      const q = await todaysCards(db, now(), day(), cfg);
      // Without any voice, audio cards are not asked (they wait, docs/02 §10.9).
      const keep = (c: QueueCard) => audio || !AUDIO_MODES.has(c.mode);
      const p = await dayPoints(db, day());
      const due = q.due.filter(keep);
      const fresh = q.fresh.filter(keep);
      const settings = await learningSettings(db, cfg);
      const cards = [...due, ...fresh].map((c) => ({ mode: c.mode, isNew: c.memory.state === 0 }));
      return {
        due,
        fresh,
        capped: p.capped,
        cap: cfg.rewards.dailyCap,
        wallet: await walletBalances(db),
        answered: p.reviews,
        offers: modeOffers(settings.modes.filter((m) => audio || !AUDIO_MODES.has(m)), cards, cfg.rewards.dailyCap - p.capped, settings.bonusStrength, cfg.rewards),
        goal: dayGoal(p.reviews, due.length + fresh.length, cfg.goal),
      };
    },
    items: async () => (await ready(), enabledItems(db)),
    learned: async (limit) => (await ready(), learnedItems(db, limit)),
    answer: (cardId, verdict, responseMs, answerText) =>
      recordReview(db, { cardId, verdict, responseMs, ...(answerText !== undefined ? { answerText } : {}), now: now(), localDate: day() }, cfg),
    stats: async () => (await ready(), learningStats(db, now(), day())),
    decks: async () => (await ready(), listDecks(db)),
    setDeck: (id, on) => setDeckEnabled(db, id, on),
    importCsv: async (name, text) => {
      await ready();
      const id = await nextUserDeckId(db);
      const { items, issues } = vocabFromCsv(text, id);
      if (items.length === 0) return { added: 0, issues };
      await installDeck(db, { id, name, source: 'USER', items }, now());
      return { added: items.length, issues };
    },
    settings: async () => (await ready(), learningSettings(db, cfg)),
    saveSettings: (s) => saveLearningSettings(db, s),
    exchange: (from, to, get) => exchangePoints(db, from, to, get, now(), cfg),
    rank: async () => {
      await ready();
      const rank = frenchRank(await learnedWords(db, cfg.rank), cfg.rank);
      const seen = await rankSeen(db);
      return { rank, seen, up: rankedUp(seen, rank.cefr, cfg.rank) };
    },
    markRank: async (cefr) => (await ready(), setRankSeen(db, cefr)),
    partner: async () => (await ready(), partnerKey(db)),
    setPartner: async (key) => (await ready(), setPartnerKey(db, key)),
    collab: async () => {
      await ready();
      return { ...(await collabState(db, cfg.collab.pointsPerTicket)), requests: await collabRequests(db) };
    },
    setRequestPrompt: async (id, prompt) => (await ready(), setCollabPrompt(db, id, prompt)),
    setRequestArt: async (id, hash) => (await ready(), setCollabArt(db, id, hash, now())),
    setFavorite: async (id) => (await ready(), setCollabFavorite(db, id)),
    pickToday: async (partner, lines) => {
      await ready();
      const got = await pickCollabToday(db, day(), partner, lines);
      const request = got ? await collabRequest(db, got.pick.requestId) : undefined;
      return got && request ? { request, line: got.pick.line, fresh: got.fresh } : null;
    },
    todayArt: async () => {
      await ready();
      const got = await collabToday(db, day());
      const request = got ? await collabRequest(db, got.requestId) : undefined;
      return got && request ? { request, line: got.line, fresh: false } : null;
    },
    useTicket: async (ticketId, card, fanService, prompt = '') => (await ready(), useCollabTicket(db, ticketId, card, fanService, prompt, now())),
  };
}
