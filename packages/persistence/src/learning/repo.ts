/**
 * learning.db repositories (T5-04): decks into cards, the day's queue, a review (schedule,
 * points, the day, the wallet), and the two-phase spend across learning.db and a save.
 * Times and the local date come from the caller.
 * @see docs/08_data_model.md §11, §11.1, docs/02_gdd.md §10.3–10.5
 */
import {
  addToWallet,
  answerPoints,
  cardModes,
  creditDay,
  MODES,
  newCardMemory,
  rateAnswer,
  RATINGS,
  reviewCard,
  speedLines,
  startDay,
  type BonusStrength,
  type CardMemory,
  type DayState,
  type Mode,
  type PartOfSpeech,
  type QueueCard,
  type RewardConfig,
  type SrsConfig,
  type SrsRating,
  type Verdict,
  type VocabItem,
  type Wallet,
  type RankConfig,
  type TopicConfig,
  type TailwindConfig,
  type CourseConfig,
  type PaceConfig,
  dayLimit,
  paceYears,
  todaysQueue,
  wordsNow,
  wordsPerDay,
  wordsWaiting,
} from '@etoile/learning';
import { collabCredit } from './collab.ts';
import { topicStatements } from './topics.ts';
import { tailwindStatements } from './tailwind.ts';
import type { SqlExecutor, SqlRow, SqlStatement, SqlValue } from '../index.ts';
import { migrate } from '../migrate.ts';
import { LEARNING_MIGRATIONS } from './schema.ts';

/** The numbers of `content/learning.json`. */
export interface LearningNumbers {
  readonly srs: SrsConfig;
  readonly rewards: RewardConfig;
  /** The French rank and today's goal (T12-07). */
  readonly rank: RankConfig;
  readonly goal: { readonly emptyDayAnswers: number };
  /** Collab tickets (T12-08). */
  readonly collab: { readonly pointsPerTicket: number };
  /** Topics (T15-01, ADR-021). */
  readonly topics: TopicConfig;
  /** The learning's tailwind (T19-05). */
  readonly tailwind: TailwindConfig;
  /** The courses of the start (T18-02). */
  readonly courses: CourseConfig;
  /** The new words' pace (T23-02, ADR-026). */
  readonly pace: PaceConfig;
  /** The forms asked by default and their version (T23-09, ADR-028). */
  readonly forms: FormsConfig;
}

/**
 * `content/learning.json` `forms` (T23-09, ADR-028): the forms asked by default, and their version.
 * A learner's settings from an older version are switched once to the default (`switchForms`).
 */
export interface FormsConfig {
  readonly default: readonly Mode[];
  readonly version: number;
}

/** Brings learning.db up to date. */
export const migrateLearning = (db: SqlExecutor) => migrate(db, LEARNING_MIGRATIONS);

/** A deck as in `content/vocab/*.json` (or made from a user's CSV). */
export interface DeckInput {
  readonly id: string;
  readonly name: string;
  readonly source: 'BUILTIN' | 'USER';
  readonly cefr?: string;
  readonly dataSource?: string;
  readonly license?: string;
  readonly items: readonly Omit<VocabItem, 'deckId'>[];
}

const n = (v: SqlValue | undefined) => Number(v ?? 0);
const s = (v: SqlValue | undefined) => (v === null || v === undefined ? null : String(v));

/**
 * Puts a deck in (or adds its new words): the words, and a New card for each of their forms.
 * Words already there keep their cards (and are not written again). Returns the cards added.
 * @see docs/08 §11
 */
export async function installDeck(db: SqlExecutor, deck: DeckInput, now: string): Promise<number> {
  const before = n((await db.query('SELECT COUNT(*) AS c FROM vocab_cards'))[0]?.['c']);
  const m = newCardMemory(now);
  // Only the words not there yet (T7-10: six decks, about 6,000 words, put in on every start).
  const have = new Set(
    (await db.query('SELECT item_id FROM vocab_items WHERE deck_id = ?', [deck.id])).map((r) => String(r['item_id'])),
  );
  const fresh = deck.items.filter((x) => !have.has(x.id));
  // The genres (T15-08) of the words already there: written when the deck's JSON gives another.
  const genreOf = new Map(
    (await db.query('SELECT item_id, genre FROM vocab_items WHERE deck_id = ?', [deck.id])).map((r) => [String(r['item_id']), s(r['genre'])]),
  );
  const regenre = deck.items.filter((x) => have.has(x.id) && (x.genre ?? null) !== (genreOf.get(x.id) ?? null));
  if (regenre.length)
    await db.execBatch(regenre.map((x) => ({ sql: 'UPDATE vocab_items SET genre = ? WHERE item_id = ?', params: [x.genre ?? null, x.id] })));
  const known = n((await db.query('SELECT COUNT(*) AS c FROM vocab_decks WHERE deck_id = ?', [deck.id]))[0]?.['c']) > 0;
  if (known && fresh.length === 0) return 0;
  const st: SqlStatement[] = [
    { sql: 'INSERT OR IGNORE INTO vocab_decks (deck_id, name, source) VALUES (?, ?, ?)', params: [deck.id, deck.name, deck.source] },
  ];
  for (const x of fresh) {
    st.push({
      sql: `INSERT OR IGNORE INTO vocab_items (item_id, deck_id, lemma, pos, gender, plural, plural_only, feminine, ipa,
              meanings_ja_json, example_fr, example_ja, example_form, cefr, freq_rank, notes, tags_json, source, license, genre)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        x.id, deck.id, x.lemma, x.pos, x.gender ?? null, x.plural ?? null, x.pluralOnly ? 1 : 0, x.feminine ?? null, x.ipa ?? null,
        JSON.stringify(x.meanings), x.exampleFr ?? null, x.exampleJa ?? null, x.exampleForm ?? null, x.cefr ?? deck.cefr ?? null,
        x.freqRank ?? null, x.notes ?? null, x.tags ? JSON.stringify(x.tags) : null, deck.dataSource ?? null, deck.license ?? null, x.genre ?? null,
      ],
    });
    for (const mode of cardModes({ ...x, deckId: deck.id }))
      st.push({
        sql: `INSERT OR IGNORE INTO vocab_cards (item_id, mode, due, stability, difficulty, elapsed_days, scheduled_days,
                learning_steps, reps, lapses, state, last_review) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [x.id, mode, m.due, m.stability, m.difficulty, m.elapsedDays, m.scheduledDays, m.learningSteps, m.reps, m.lapses, m.state, m.lastReview],
      });
  }
  await db.execBatch(st);
  return n((await db.query('SELECT COUNT(*) AS c FROM vocab_cards'))[0]?.['c']) - before;
}

const itemOf = (r: SqlRow): VocabItem => ({
  id: String(r['item_id']),
  deckId: String(r['deck_id']),
  lemma: String(r['lemma']),
  pos: String(r['pos']) as PartOfSpeech,
  gender: s(r['gender']) as 'm' | 'f' | null,
  plural: s(r['plural']),
  pluralOnly: n(r['plural_only']) === 1,
  feminine: s(r['feminine']),
  ipa: s(r['ipa']),
  meanings: JSON.parse(String(r['meanings_ja_json'])) as string[],
  exampleFr: s(r['example_fr']),
  exampleJa: s(r['example_ja']),
  exampleForm: s(r['example_form']),
  cefr: s(r['cefr']),
  freqRank: r['freq_rank'] === null ? null : n(r['freq_rank']),
  notes: s(r['notes']),
  ...(r['tags_json'] ? { tags: JSON.parse(String(r['tags_json'])) as string[] } : {}),
  genre: s(r['genre']),
});

/** The words of the enabled decks (the choices of the questions are drawn from them). */
/**
 * The words the user has answered right, the latest first (docs/02 §10.8: the learning partner
 * brings them back in her lines).
 */
export async function learnedItems(db: SqlExecutor, limit: number): Promise<VocabItem[]> {
  const rows = await db.query(
    `SELECT i.* FROM vocab_items i JOIN (
       SELECT c.item_id, MAX(l.reviewed_at) AS at FROM review_logs l JOIN vocab_cards c ON c.card_id = l.card_id
        WHERE l.correct = 1 GROUP BY c.item_id
     ) r ON r.item_id = i.item_id ORDER BY r.at DESC, i.item_id LIMIT ?`,
    [limit],
  );
  return rows.map(itemOf);
}

/** The items of these ids, in the order given (unknown ids skipped; T15-07: a topic's words). */
export async function itemsByIds(db: SqlExecutor, ids: readonly string[]): Promise<VocabItem[]> {
  if (!ids.length) return [];
  const rows = await db.query(`SELECT * FROM vocab_items WHERE item_id IN (${ids.map(() => '?').join(', ')})`, [...ids]);
  const by = new Map(rows.map((r) => [String(r['item_id']), itemOf(r)]));
  return ids.flatMap((id) => (by.has(id) ? [by.get(id)!] : []));
}

/** The items of these lemmas (a message's words, `lemma` or `lemma:form`), the first item a lemma has. */
export async function itemsByLemmas(db: SqlExecutor, lemmas: readonly string[]): Promise<VocabItem[]> {
  const keys = [...new Set(lemmas.map((l) => l.split(':')[0]!))];
  if (!keys.length) return [];
  const rows = await db.query(`SELECT * FROM vocab_items WHERE lemma IN (${keys.map(() => '?').join(', ')}) ORDER BY item_id`, keys);
  const by = new Map<string, VocabItem>();
  for (const r of rows) if (!by.has(String(r['lemma']))) by.set(String(r['lemma']), itemOf(r));
  return keys.flatMap((k) => (by.has(k) ? [by.get(k)!] : []));
}

export async function enabledItems(db: SqlExecutor): Promise<VocabItem[]> {
  const rows = await db.query(
    `SELECT i.* FROM vocab_items i JOIN vocab_decks d ON d.deck_id = i.deck_id WHERE d.enabled = 1 ORDER BY i.item_id`,
  );
  return rows.map(itemOf);
}

const memoryOf = (r: SqlRow): CardMemory => ({
  due: String(r['due']),
  stability: n(r['stability']),
  difficulty: n(r['difficulty']),
  elapsedDays: n(r['elapsed_days']),
  scheduledDays: n(r['scheduled_days']),
  learningSteps: n(r['learning_steps']),
  reps: n(r['reps']),
  lapses: n(r['lapses']),
  state: n(r['state']),
  lastReview: s(r['last_review']),
});

/** The learner's settings (`learning_profile.settings_json`). */
export interface LearningSettings {
  readonly bonusStrength: BonusStrength;
  /** The years for one round of the built-in words (T23-02: 3 / 4 / 6; the old daily cap is dropped). */
  readonly paceYears: number;
  /** The question forms asked (T9-09); the cards of the others wait, kept as they are. */
  readonly modes: readonly Mode[];
}

/** The forms asked, in the order of MODES (unknown names dropped; none → the defaults, `forms.default`). */
export function askedModes(raw: unknown, defaults: readonly Mode[]): Mode[] {
  const list = Array.isArray(raw) ? MODES.filter((m) => raw.includes(m)) : [];
  return list.length > 0 ? list : MODES.filter((m) => defaults.includes(m));
}

export async function learningSettings(db: SqlExecutor, cfg: LearningNumbers): Promise<LearningSettings> {
  const [row] = await db.query('SELECT settings_json FROM learning_profile WHERE id = 1');
  const raw = JSON.parse(String(row?.['settings_json'] ?? '{}')) as Partial<LearningSettings>;
  return { bonusStrength: raw.bonusStrength ?? 'STANDARD', paceYears: paceYears(raw.paceYears, cfg.pace), modes: askedModes(raw.modes, cfg.forms.default) };
}

/**
 * The forms' switch (T23-09, ADR-028), once a version of `forms`: a learner who has studied or
 * chosen the forms before gets the new default (the cards of the others are kept as they are, and
 * come back when switched on), with a one-time notice; a new learner just takes the version.
 * @see docs/02_gdd.md §10.2
 */
export async function switchForms(db: SqlExecutor, cfg: LearningNumbers): Promise<void> {
  const [row] = await db.query('SELECT settings_json, forms_version FROM learning_profile WHERE id = 1');
  if (!row || n(row['forms_version']) >= cfg.forms.version) return;
  const raw = JSON.parse(String(row['settings_json'] ?? '{}')) as Record<string, unknown>;
  const [logs] = await db.query('SELECT EXISTS (SELECT 1 FROM review_logs) AS any');
  const modes = MODES.filter((m) => cfg.forms.default.includes(m));
  // Already asking exactly these forms: nothing to switch or tell.
  const same = Array.isArray(raw['modes']) && raw['modes'].length === modes.length && modes.every((m) => (raw['modes'] as unknown[]).includes(m));
  const before = !same && ('modes' in raw || n(logs?.['any']) > 0);
  await db.execBatch([
    before
      ? {
          sql: 'UPDATE learning_profile SET settings_json = ?, forms_version = ?, forms_notice = ? WHERE id = 1',
          params: [JSON.stringify({ ...raw, modes }), cfg.forms.version, JSON.stringify(modes)],
        }
      : { sql: 'UPDATE learning_profile SET forms_version = ? WHERE id = 1', params: [cfg.forms.version] },
  ]);
}

/** The forms the switch set, to tell once (T23-09); null when there is nothing to tell. */
export async function formsNotice(db: SqlExecutor): Promise<Mode[] | null> {
  const [row] = await db.query('SELECT forms_notice FROM learning_profile WHERE id = 1');
  const v = row?.['forms_notice'];
  if (v === null || v === undefined) return null;
  const list = JSON.parse(String(v)) as unknown;
  return Array.isArray(list) ? MODES.filter((m) => list.includes(m)) : null;
}

/** The forms' notice told (T23-09): not again. */
export async function seeFormsNotice(db: SqlExecutor): Promise<void> {
  await db.execBatch([{ sql: 'UPDATE learning_profile SET forms_notice = NULL WHERE id = 1' }]);
}

export async function saveLearningSettings(db: SqlExecutor, v: LearningSettings): Promise<void> {
  await db.execBatch([{ sql: 'UPDATE learning_profile SET settings_json = ? WHERE id = 1', params: [JSON.stringify(v)] }]);
}

/** The day's row, or a new day's counters. */
async function dayState(db: SqlExecutor, date: string): Promise<DayState & { exists: boolean; newCards: number }> {
  const [row] = await db.query('SELECT * FROM daily_learning WHERE local_date = ?', [date]);
  if (row)
    return {
      date,
      capped: n(row['capped']),
      exists: true,
      newCards: n(row['new_cards']),
    };
  return { ...startDay(date), exists: false, newCards: 0 };
}

/**
 * Today's cards: those due, then new ones up to the cap (setting) less those started today.
 * @see docs/02 §10.3
 */
/**
 * Practice cards (a locked scene on a day with no card left, T15-03): the recognition cards of the
 * words last answered right, the latest first. Answered, they count as an early practice: no
 * points, no topic (rule 9). The words of `prefer` (the scene's place in the Paris deck, T15-06)
 * come first when already met (a new word is not started by a practice).
 * @see docs/02_gdd.md §10.12 の2
 */
export async function practiceCards(db: SqlExecutor, limit: number, prefer: readonly string[] = []): Promise<QueueCard[]> {
  const place = prefer.length
    ? await db.query(
        `SELECT c.*, i.freq_rank FROM vocab_cards c JOIN vocab_items i ON i.item_id = c.item_id
          WHERE c.mode = 'RECOG' AND c.suspended = 0 AND c.state <> 0 AND c.item_id IN (${prefer.map(() => '?').join(', ')})
          ORDER BY c.last_review DESC, c.card_id LIMIT ?`,
        [...prefer, limit],
      )
    : [];
  const recent = await db.query(
    `SELECT c.*, i.freq_rank FROM vocab_cards c JOIN vocab_items i ON i.item_id = c.item_id JOIN (
       SELECT c2.item_id, MAX(l.reviewed_at) AS at FROM review_logs l JOIN vocab_cards c2 ON c2.card_id = l.card_id
        WHERE l.correct = 1 GROUP BY c2.item_id
     ) r ON r.item_id = c.item_id
      WHERE c.mode = 'RECOG' AND c.suspended = 0 ORDER BY r.at DESC, c.card_id LIMIT ?`,
    [limit],
  );
  const taken = new Set(place.map((r) => n(r['card_id'])));
  const rows = [...place, ...recent.filter((r) => !taken.has(n(r['card_id'])))].slice(0, limit);
  return rows.map((r) => ({
    cardId: n(r['card_id']),
    itemId: String(r['item_id']),
    mode: String(r['mode']) as Mode,
    memory: memoryOf(r),
    rank: r['freq_rank'] === null ? 1e9 : n(r['freq_rank']),
  }));
}

/**
 * Today's cards (docs/02 §10.14) of the forms asked: every due card and the new words waiting, at
 * most `pace.perDayMax` a study day less those graded today (T23-09, ADR-028; `todaysQueue`). The
 * forms of `without` (the audio ones without a voice) wait outside the day's count.
 * @see docs/02_gdd.md §10.14
 */
export async function todaysCards(
  db: SqlExecutor,
  now: string,
  localDate: string,
  cfg: LearningNumbers,
  o: { readonly without?: readonly Mode[] } = {},
): Promise<{ due: QueueCard[]; fresh: QueueCard[] }> {
  const day = localDate;
  const asked0 = await learningSettings(db, cfg);
  // The forms that cannot be asked now (the audio ones without a voice) wait, outside the day's 100 (T23-09).
  const settings = { ...asked0, modes: asked0.modes.filter((m) => !(o.without ?? []).includes(m)) };
  if (settings.modes.length === 0) return { due: [], fresh: [] };
  const pace = await wordPace(db, day, cfg);
  const newWords = pace.now;
  // A study day's limit (T23-09, ADR-028): the cards graded today count (a miss due again comes free).
  const answered = new Set(
    (await db.query('SELECT DISTINCT card_id FROM review_logs WHERE local_date = ? AND (was_due = 1 OR was_new = 1)', [day])).map((r) => n(r['card_id'])),
  );
  // Only the cards the queue can take (T7-10: 6,000 words are ~39,000 cards): those already seen, the
  // new forms of words already met, and the first new words by rank — as many as are waiting (T23-02).
  // The same queue as from every card (todaysQueue sorts and cuts the same way).
  // Only the forms asked (T9-09): the others' cards keep their place and come back when switched on.
  const asked = settings.modes.map((m) => `'${m}'`).join(', ');
  const live = `FROM vocab_cards c JOIN vocab_items i ON i.item_id = c.item_id
       JOIN vocab_decks d ON d.deck_id = i.deck_id WHERE d.enabled = 1 AND c.suspended = 0 AND c.mode IN (${asked})`;
  const rows = [
    ...(await db.query(`SELECT c.*, i.freq_rank ${live} AND c.state <> 0`)),
    ...(await db.query(
      `SELECT c.*, i.freq_rank ${live} AND c.state = 0 AND c.mode <> 'RECOG'
         AND EXISTS (SELECT 1 FROM vocab_cards r WHERE r.item_id = c.item_id AND r.mode = 'RECOG' AND r.state <> 0 AND r.suspended = 0)`,
    )),
    ...(await db.query(
      `SELECT c.*, i.freq_rank ${live} AND c.state = 0 AND c.mode = 'RECOG'
        ORDER BY i.freq_rank IS NULL, i.freq_rank, c.card_id LIMIT ?`,
      [newWords],
    )),
  ];
  const cards: QueueCard[] = rows.map((r) => ({
    cardId: n(r['card_id']),
    itemId: String(r['item_id']),
    mode: String(r['mode']) as Mode,
    memory: memoryOf(r),
    rank: r['freq_rank'] === null ? 1e9 : n(r['freq_rank']),
  }));
  return todaysQueue(cards, now, newWords, dayLimit(pace.perDay, settings.modes, cfg.pace, answered));
}

/** The new words' pace on a learning-calendar day (T23-02). */
export interface WordPace {
  /** The years chosen and the words a day brings. */
  readonly years: number;
  readonly perDay: number;
  /** The words waiting (a fraction kept) and the whole ones that can be met now. */
  readonly waiting: number;
  readonly now: number;
  /** The built-in words met (their recognition card answered) and their number. */
  readonly met: number;
  readonly total: number;
}

/**
 * The new words' pace (docs/02 §10.14): the built-in words over the chosen years, the words waiting
 * on `day` (up to `pace.bankDays` days' worth), and the built-in words met so far.
 * @see docs/02 §10.14
 */
export async function wordPace(db: SqlExecutor, day: string, cfg: LearningNumbers): Promise<WordPace> {
  const years = (await learningSettings(db, cfg)).paceYears;
  const [c] = await db.query(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN c.state <> 0 THEN 1 ELSE 0 END) AS met
       FROM vocab_items i JOIN vocab_decks d ON d.deck_id = i.deck_id
       LEFT JOIN vocab_cards c ON c.item_id = i.item_id AND c.mode = 'RECOG'
      WHERE d.source = 'BUILTIN'`,
  );
  const total = n(c?.['total']);
  const perDay = wordsPerDay(total, years);
  const [p] = await db.query('SELECT word_bank, word_bank_date FROM learning_profile WHERE id = 1');
  const bank = p?.['word_bank'] === null || p?.['word_bank'] === undefined || !p['word_bank_date'] ? null : { words: n(p['word_bank']), date: String(p['word_bank_date']) };
  const waiting = wordsWaiting(bank, day, perDay, cfg.pace);
  return { years, perDay, waiting, now: wordsNow(waiting), met: n(c?.['met']), total };
}

/**
 * Adds `count` new words for today (ADR-021, docs/02 §10.12 の1: a topic short and no card of
 * today left): words borrowed ahead into the waiting ones (T23-02). False when a full bank
 * (`pace.bankDays` days' worth) is waiting already.
 * @see docs/02 §10.12, §10.14
 */
export async function addNewCardsToday(db: SqlExecutor, localDate: string, count: number, cfg: LearningNumbers): Promise<boolean> {
  const day = localDate;
  const p = await wordPace(db, day, cfg);
  if (p.waiting >= cfg.pace.bankDays * p.perDay + count) return false;
  await db.execBatch([{ sql: 'UPDATE learning_profile SET word_bank = ?, word_bank_date = ? WHERE id = 1', params: [p.waiting + count, day] }]);
  return true;
}


export async function walletBalances(db: SqlExecutor): Promise<Wallet> {
  const rows = await db.query('SELECT point_type, balance FROM wallet');
  const get = (t: string) => n(rows.find((r) => r['point_type'] === t)?.['balance']);
  return { PT: get('PT'), ETOILE: get('ETOILE') };
}

/** What a review did. */
export interface ReviewOutcome {
  readonly rating: SrsRating;
  /** Points of the answer before the day (0 for an early card), and what reached the wallet. */
  readonly points: number;
  readonly earned: number;
  readonly overflow: number;
  readonly memory: CardMemory;
  /** A card of today (due or new) was graded: it makes a study day (T23-03); early practice does not. */
  readonly graded: boolean;
}

/**
 * Records an answer: the rating (from the verdict and the speed), the card's next date, the
 * points (× the bonus strength), the wallet.
 * One transaction. `localDate` is the device's date; the date guard applies (docs/05 §8.2).
 * @see docs/02 §10.3–10.5
 */
export async function recordReview(
  db: SqlExecutor,
  a: { cardId: number; verdict: Verdict; responseMs: number; answerText?: string; now: string; localDate: string },
  cfg: LearningNumbers,
): Promise<ReviewOutcome> {
  const [row] = await db.query('SELECT * FROM vocab_cards WHERE card_id = ?', [a.cardId]);
  if (!row) throw new Error(`no card ${a.cardId}`);
  const mode = String(row['mode']) as Mode;
  const memory = memoryOf(row);
  const wasNew = memory.state === 0;
  const wasDue = !wasNew && Date.parse(memory.due) <= Date.parse(a.now);
  const times = await db.query(
    `SELECT response_ms FROM (SELECT log_id, response_ms FROM review_logs WHERE mode = ? AND correct = 1 ORDER BY log_id DESC LIMIT ?) ORDER BY log_id`,
    [mode, cfg.srs.speed.window],
  );
  const rating = rateAnswer(a.verdict, a.responseMs, speedLines(times.map((t) => n(t['response_ms'])), cfg.srs));
  const next = reviewCard(memory, rating, a.now, cfg.srs);
  const points = answerPoints({ mode, rating, wasDue, wasNew }, cfg.rewards);

  // The learning calendar never goes back (T23-01), so the day is the calendar's (the old device-date
  // guard is gone, T23-05; `learning_profile.max_seen_date` is no longer written).
  const date = a.localDate;
  const settings = await learningSettings(db, cfg);
  let earned = 0;
  let overflow = 0;
  const st: SqlStatement[] = [
    {
      sql: `UPDATE vocab_cards SET due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?, learning_steps = ?,
              reps = ?, lapses = ?, state = ?, last_review = ? WHERE card_id = ?`,
      params: [next.due, next.stability, next.difficulty, next.elapsedDays, next.scheduledDays, next.learningSteps, next.reps, next.lapses, next.state, next.lastReview, a.cardId],
    },
  ];
  const day = await dayState(db, date);
  const credit = creditDay(day, points, settings.bonusStrength, cfg.rewards);
  earned = credit.earned;
  if (!day.exists)
    st.push({
      sql: 'INSERT INTO daily_learning (local_date) VALUES (?)',
      params: [date],
    });
  st.push({
    sql: `UPDATE daily_learning SET points = points + ?, capped = ?, reviews = reviews + 1,
            new_cards = new_cards + ? WHERE local_date = ?`,
    params: [earned, credit.day.capped, wasNew ? 1 : 0, date],
  });
  // A new word met (its first recognition card, T23-02) takes one of the words waiting.
  if (wasNew && mode === 'RECOG') {
    const pace = await wordPace(db, date, cfg);
    st.push({ sql: 'UPDATE learning_profile SET word_bank = ?, word_bank_date = ? WHERE id = 1', params: [Math.max(0, pace.waiting - 1), date] });
  }
  if (earned > 0) {
    const w = await walletBalances(db);
    const added = addToWallet(w, earned, cfg.rewards);
    overflow = added.overflow;
    st.push(
      { sql: `UPDATE wallet SET balance = ?, lifetime_earned = lifetime_earned + ? WHERE point_type = 'PT'`, params: [added.wallet.PT, earned] },
      { sql: `INSERT INTO wallet_ledger (at, point_type, delta, reason) VALUES (?, 'PT', ?, 'EARN')`, params: [a.now, earned - overflow * cfg.rewards.overflowRate] },
    );
    if (overflow > 0)
      st.push(
        { sql: `UPDATE wallet SET balance = balance + ?, lifetime_earned = lifetime_earned + ? WHERE point_type = 'ETOILE'`, params: [overflow, overflow] },
        { sql: `INSERT INTO wallet_ledger (at, point_type, delta, reason) VALUES (?, 'ETOILE', ?, 'OVERFLOW')`, params: [a.now, overflow] },
      );
  }
  // Collab tickets (T12-08): the points earned count toward a ticket per 300, in the same batch.
  st.push(...(await collabCredit(db, earned, { now: a.now, localDate: date }, cfg.collab.pointsPerTicket)));
  // Topics (T15-01, ADR-021): a graded right answer of today's cards (not an early one), in the same batch;
  // counted even when the bonus strength earns no points.
  st.push(
    ...(await topicStatements(db, { counts: (wasDue || wasNew) && a.verdict !== 'WRONG', itemId: String(row['item_id']), now: a.now, localDate: date }, cfg.topics)),
    // The tailwind's stock (T19-05): the same graded right answers.
    ...(await tailwindStatements(db, (wasDue || wasNew) && a.verdict !== 'WRONG', cfg.tailwind)),
  );
  st.push({
    sql: `INSERT INTO review_logs (card_id, reviewed_at, local_date, mode, correct, accent_only_error, answer_text, response_ms,
            rating, was_due, was_new, points, point_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      a.cardId, a.now, date, mode, a.verdict === 'WRONG' ? 0 : 1, a.verdict === 'ACCENT' ? 1 : 0, a.answerText ?? null,
      Math.round(a.responseMs), RATINGS.indexOf(rating) + 1, wasDue ? 1 : 0, wasNew ? 1 : 0, earned, earned > 0 ? 'PT' : null,
    ],
  });
  await db.execBatch(st);
  return { rating, points, earned, overflow, memory: next, graded: wasDue || wasNew };
}
