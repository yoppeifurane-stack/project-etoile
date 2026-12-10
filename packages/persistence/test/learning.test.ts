/**
 * learning.db (T5-04): a deck into cards, reviews with points, the wallet, and the two-phase
 * spend across learning.db and a save, with the reconcile on start.
 * @see docs/08 §11, §11.1
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  askedModes,
  beginSpend,
  formsNotice,
  seeFormsNotice,
  switchForms,
  enabledItems,
  LEARNING_MIGRATIONS,
  gameKey,
  installDeck,
  learningSettings,
  migrate,
  migrateLearning,
  reconcileSpends,
  recordReview,
  saveLearningSettings,
  spendPoints,
  todaysCards,
  walletBalances,
  learnedWords,
  learningStats,
  wordPace,
  partnerKey,
  partnerChosen,
  rankSeen,
  setPartnerKey,
  setRankSeen,
  collabRequests,
  collabState,
  useCollabTicket,
  setCollabArt,
  setCollabFavorite,
  pickCollabToday,
  collabToday,
  type DeckInput,
  type LearningNumbers,
} from '../src/index.ts';
import { nodeSqliteExecutor } from '../src/node.ts';
import { dayLimit, todaysQueue, MODES, type CardMemory, type Mode } from '@etoile/learning';

const root = new URL('../../../content/', import.meta.url);
const cfg = JSON.parse(readFileSync(new URL('learning.json', root), 'utf8')) as LearningNumbers;
const cfg0 = cfg;
const raw = JSON.parse(readFileSync(new URL('vocab/core_a1.json', root), 'utf8')) as { id: string; name: string; cefr: string; source: string; license: string; items: DeckInput['items'] };
const deck: DeckInput = { id: raw.id, name: raw.name, source: 'BUILTIN', cefr: raw.cefr, dataSource: raw.source, license: raw.license, items: raw.items };
const NOW = '2027-01-05T09:00:00.000Z';
const later = (min: number) => new Date(Date.parse(NOW) + min * 60_000).toISOString();
/** The four forms of Phase 23 (recognition only by default since T23-09): to see the other forms open. */
const FOUR_FORMS: Mode[] = ['RECOG', 'RECALL', 'LISTEN', 'CONTEXT'];

async function learningDb() {
  const db = nodeSqliteExecutor();
  await migrateLearning(db);
  return db;
}

/** `n` new words waiting on `day` (T23-02), as if the days had brought them. */
const wordsWaitingNow = (db: Awaited<ReturnType<typeof learningDb>>, n: number, day = '2027-01-05') =>
  db.execBatch([{ sql: 'UPDATE learning_profile SET word_bank = ?, word_bank_date = ? WHERE id = 1', params: [n, day] }]);

/** A save with only its meta row (the spends need the game's key and turn). */
async function tinySave() {
  const db = nodeSqliteExecutor();
  await migrate(db);
  await db.query('PRAGMA foreign_keys = OFF'); // no clubs or seasons in this save
  await db.execBatch([
    {
      sql: `INSERT INTO save_meta (id, schema_version, content_version, engine_version, balance_version, master_seed, user_team_id,
              current_season_id, turn_index, turn_code, turn_stage, difficulty, settings_json, created_at, updated_at)
            VALUES (1, 18, '1', '1', '1', '7', 1, 1, 3, 'W1', 'PRE', 'NORMAL', '{}', '2027-01-01', '2027-01-01')`,
    },
  ]);
  return db;
}

describe('learning.db', () => {
  it('a deck becomes words and a card per form; installing again adds nothing', async () => {
    const db = await learningDb();
    const added = await installDeck(db, deck, NOW);
    assert.ok(added > deck.items.length * 5, `${added} cards`);
    assert.equal(await installDeck(db, deck, NOW), 0);
    assert.equal((await enabledItems(db)).length, deck.items.length);
    // A later build adds words to the deck: only those go in, with their cards (T7-10).
    const more = { ...deck, items: [...deck.items, { ...deck.items[0]!, id: 'a1-9999', lemma: 'nouveau-mot' }] };
    assert.ok((await installDeck(db, more, NOW)) >= 5);
    assert.equal((await enabledItems(db)).length, deck.items.length + 1);
  });

  it('today: the new words waiting by rank (T23-02); the pace follows the setting', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    // 600 built-in words in 4 years: 14 days' worth waits the first time (5.75 words).
    const q = await todaysCards(db, NOW, '2027-01-05', cfg);
    assert.equal(q.due.length, 0);
    assert.equal(q.fresh.length, 5);
    assert.ok(q.fresh.every((c) => c.mode === 'RECOG'));
    assert.equal(q.fresh[0]!.itemId, 'a1-0001');
    await saveLearningSettings(db, { ...(await learningSettings(db, cfg)), paceYears: 3 });
    assert.equal((await todaysCards(db, NOW, '2027-01-05', cfg)).fresh.length, 7);
    const pace = await wordPace(db, '2027-01-05', cfg);
    assert.deepEqual([pace.years, pace.total, pace.met], [3, 600, 0]);
  });

  it('a word met takes one of the words waiting; the days bring more, up to 14 days\' worth (T23-02)', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    await saveLearningSettings(db, { ...(await learningSettings(db, cfg)), modes: FOUR_FORMS });
    const first = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh[0]!;
    await recordReview(db, { cardId: first.cardId, verdict: 'CORRECT', responseMs: 2000, now: NOW, localDate: '2027-01-05' }, cfg);
    const p = await wordPace(db, '2027-01-05', cfg);
    assert.ok(Math.abs(p.waiting - (14 * 600) / 1460 + 1) < 1e-9);
    assert.equal(p.met, 1);
    // An answer of the word's other form is not a word.
    const form = (await todaysCards(db, later(2), '2027-01-05', cfg)).fresh.find((c) => c.mode !== 'RECOG')!;
    await recordReview(db, { cardId: form.cardId, verdict: 'CORRECT', responseMs: 2000, now: later(2), localDate: '2027-01-05' }, cfg);
    assert.equal((await wordPace(db, '2027-01-05', cfg)).waiting, p.waiting);
    // Ten days later the bank is full again (5.75), no more.
    assert.equal((await wordPace(db, '2027-01-15', cfg)).waiting, (14 * 600) / 1460);
  });

  it('a review moves the card, earns points into the wallet and counts against the new cards', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    await saveLearningSettings(db, { ...(await learningSettings(db, cfg)), modes: FOUR_FORMS });
    const first = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh[0]!;
    const r = await recordReview(db, { cardId: first.cardId, verdict: 'CORRECT', responseMs: 2000, now: NOW, localDate: '2027-01-05' }, cfg);
    assert.equal(r.rating, 'GOOD');
    assert.equal(r.earned, 3);
    assert.equal(r.graded, true, 'a card of today makes a study day (T23-03)');
    assert.equal((await walletBalances(db)).PT, 3);
    assert.deepEqual(await db.query(`SELECT points, capped FROM daily_learning`), [{ points: 3, capped: 3 }]);
    // The same card again before it is due: free practice.
    const again = await recordReview(db, { cardId: first.cardId, verdict: 'CORRECT', responseMs: 2000, now: later(1), localDate: '2027-01-05' }, cfg);
    assert.equal(again.earned, 0);
    assert.equal(again.graded, false, 'early practice alone is no study day (T23-03)');
    const q = await todaysCards(db, later(2), '2027-01-05', cfg);
    assert.equal(q.fresh.filter((c) => c.mode === 'RECOG').length, 4, 'one new word met today');
    // Its other forms opened.
    assert.ok(q.fresh.some((c) => c.itemId === first.itemId && c.mode !== 'RECOG'));
  });

  it('the queue read from the cards it can take is the queue of every card (T7-10)', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    await saveLearningSettings(db, { bonusStrength: 'STANDARD', paceYears: 4, modes: MODES });
    await wordsWaitingNow(db, 40);
    // Some words met (right and wrong), some of their other forms too, over two days.
    for (const [i, c] of (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh.entries())
      await recordReview(db, { cardId: c.cardId, verdict: i % 3 ? 'CORRECT' : 'WRONG', responseMs: 2000, now: NOW, localDate: '2027-01-05' }, cfg);
    const day2 = later(60 * 24 * 2);
    for (const c of (await todaysCards(db, day2, '2027-01-07', cfg)).fresh.slice(0, 12))
      await recordReview(db, { cardId: c.cardId, verdict: 'CORRECT', responseMs: 2000, now: day2, localDate: '2027-01-07' }, cfg);
    const t = later(60 * 24 * 6);
    const q = await todaysCards(db, t, '2027-01-11', cfg);
    const all = (await db.query(`SELECT c.*, i.freq_rank FROM vocab_cards c JOIN vocab_items i ON i.item_id = c.item_id`)).map((r) => ({
      cardId: Number(r['card_id']),
      itemId: String(r['item_id']),
      mode: String(r['mode']) as Mode,
      memory: { state: Number(r['state']), due: String(r['due']) } as CardMemory,
      rank: Number(r['freq_rank']),
    }));
    const pace = await wordPace(db, '2027-01-11', cfg);
    const full = todaysQueue(all, t, pace.now, dayLimit(pace.perDay, MODES, cfg.pace));
    const ids = (xs: readonly { cardId: number }[]) => xs.map((x) => x.cardId);
    assert.ok(q.due.length > 10 && q.fresh.some((c) => c.mode !== 'RECOG'), 'a queue with due cards and opened forms');
    assert.deepEqual(ids(q.due), ids(full.due));
    assert.deepEqual(ids(q.fresh), ids(full.fresh));
  });

  it('only the forms asked come; the others wait as they are and come back (T9-09)', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    assert.deepEqual((await learningSettings(db, cfg)).modes, MODES.filter((m) => cfg.forms.default.includes(m)));
    await saveLearningSettings(db, { bonusStrength: 'STANDARD', paceYears: 4, modes: MODES });
    await wordsWaitingNow(db, 40);
    for (const c of (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh)
      await recordReview(db, { cardId: c.cardId, verdict: 'CORRECT', responseMs: 2000, now: NOW, localDate: '2027-01-05' }, cfg);
    const t = later(60 * 24 * 10);
    const all = await todaysCards(db, t, '2027-01-15', cfg);
    const modesOf = (q: typeof all) => new Set([...q.due, ...q.fresh].map((c) => c.mode));
    assert.ok(modesOf(all).has('SOUND') || modesOf(all).has('GENDER') || modesOf(all).has('DICTATION'), 'every form while all are on');
    await saveLearningSettings(db, { bonusStrength: 'STANDARD', paceYears: 4, modes: cfg.forms.default });
    const four = await todaysCards(db, t, '2027-01-15', cfg);
    for (const m of modesOf(four)) assert.ok(cfg.forms.default.includes(m), m);
    const [kept] = await db.query(`SELECT COUNT(*) AS n FROM vocab_cards WHERE mode = 'SOUND'`);
    assert.ok(Number(kept!['n']) > 0, 'the cards are kept');
    await saveLearningSettings(db, { bonusStrength: 'STANDARD', paceYears: 4, modes: MODES });
    assert.deepEqual([...(await todaysCards(db, t, '2027-01-15', cfg)).due].map((c) => c.cardId), all.due.map((c) => c.cardId), 'back on: where they were');
    assert.deepEqual(askedModes(['SOUND', 'junk'], cfg.forms.default), ['SOUND']);
    assert.deepEqual(askedModes([], cfg.forms.default), MODES.filter((m) => cfg.forms.default.includes(m)));
  });

  it('a study day is 100 questions at most; those graded today count (T23-09)', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    await saveLearningSettings(db, { bonusStrength: 'STANDARD', paceYears: 4, modes: ['RECOG'] });
    // 150 words met long ago, all due now.
    const met = await db.query(`SELECT card_id FROM vocab_cards WHERE mode = 'RECOG' ORDER BY card_id LIMIT 150`);
    await db.execBatch(
      met.map((r, i) => ({ sql: `UPDATE vocab_cards SET state = 2, due = ?, stability = 10, difficulty = 5, reps = 3, scheduled_days = 10, last_review = '2026-12-20T09:00:00.000Z' WHERE card_id = ?`, params: [new Date(Date.parse(NOW) - (200 - i) * 3_600_000).toISOString(), Number(r['card_id'])] })),
    );
    await wordsWaitingNow(db, 20);
    const q = await todaysCards(db, NOW, '2027-01-05', cfg);
    // The day's share rounded up (one deck of 500 words here: 1 a day; the built-in 6,160: 5).
    const share = Math.ceil((await wordPace(db, '2027-01-05', cfg)).perDay - 1e-9);
    assert.equal(q.due.length + q.fresh.length, 100);
    assert.equal(q.fresh.length, share, 'the day\'s share of new words first');
    assert.deepEqual(q.due.map((c) => c.cardId), met.slice(0, 100 - share).map((r) => Number(r['card_id'])), 'then the oldest due');
    // 30 answered today: 70 left today.
    for (const c of q.due.slice(0, 30)) await recordReview(db, { cardId: c.cardId, verdict: 'CORRECT', responseMs: 2000, now: later(1), localDate: '2027-01-05' }, cfg);
    const after = await todaysCards(db, later(2), '2027-01-05', cfg);
    assert.equal(after.due.length + after.fresh.length, 70);
    // The next study day: 100 again, the reviews left first by their age.
    const next = await todaysCards(db, '2027-01-06T09:00:00.000Z', '2027-01-06', cfg);
    assert.equal(next.due.length + next.fresh.length, 100);
  });

  it('the forms switched once to the new default, with a notice; the cards kept (T23-09)', async () => {
    const v1: LearningNumbers = { ...cfg, forms: { default: ['RECOG', 'LISTEN'], version: cfg.forms.version + 1 } };
    // A learner of the four forms who has studied.
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    await saveLearningSettings(db, { bonusStrength: 'MODEST', paceYears: 6, modes: FOUR_FORMS });
    const [c] = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh;
    await recordReview(db, { cardId: c!.cardId, verdict: 'CORRECT', responseMs: 2000, now: NOW, localDate: '2027-01-05' }, cfg);
    const [before] = await db.query('SELECT COUNT(*) AS n FROM vocab_cards');
    await switchForms(db, v1);
    const s = await learningSettings(db, v1);
    assert.deepEqual(s.modes, ['RECOG', 'LISTEN']);
    assert.equal(s.bonusStrength, 'MODEST', 'the other settings kept');
    assert.equal(s.paceYears, 6);
    assert.deepEqual(await formsNotice(db), ['RECOG', 'LISTEN']);
    const [kept] = await db.query('SELECT COUNT(*) AS n FROM vocab_cards');
    assert.equal(kept!['n'], before!['n'], 'no card removed');
    assert.equal((await db.query(`SELECT COUNT(*) AS n FROM review_logs`))[0]!['n'], 1, 'the records kept');
    await seeFormsNotice(db);
    assert.equal(await formsNotice(db), null, 'told once');
    // Once: forms chosen after the switch stay.
    await saveLearningSettings(db, { ...s, modes: ['RECOG', 'RECALL', 'LISTEN'] });
    await switchForms(db, v1);
    assert.deepEqual((await learningSettings(db, v1)).modes, ['RECOG', 'RECALL', 'LISTEN']);
    assert.equal(await formsNotice(db), null);
    // A new learner: the default, nothing to tell.
    const fresh = await learningDb();
    await switchForms(fresh, v1);
    assert.deepEqual((await learningSettings(fresh, v1)).modes, ['RECOG', 'LISTEN']);
    assert.equal(await formsNotice(fresh), null);
    // Already asking exactly the new forms: nothing to tell.
    const same = await learningDb();
    await saveLearningSettings(same, { ...(await learningSettings(same, v1)), modes: ['LISTEN', 'RECOG'] });
    await switchForms(same, v1);
    assert.equal(await formsNotice(same), null);
  });

  it('no daily cap (T23-04)', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    await saveLearningSettings(db, { bonusStrength: 'STANDARD', paceYears: 4, modes: cfg.forms.default });
    const cards = await db.query(`SELECT card_id FROM vocab_cards WHERE mode = 'RECOG' ORDER BY card_id LIMIT 80`);
    let total = 0;
    for (const c of cards) total += (await recordReview(db, { cardId: Number(c['card_id']), verdict: 'CORRECT', responseMs: 2000, now: NOW, localDate: '2027-01-05' }, cfg)).earned;
    assert.equal(total, 240, '80 new words right, 3 each: no cap at 150');
    assert.deepEqual(await db.query(`SELECT local_date, points FROM daily_learning`), [{ local_date: '2027-01-05', points: 240 }]);
  });

  it('the study days of the game month: days with a graded answer, early practice alone does not count (T23-05)', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    const [a, b, c] = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh;
    const answer = (cardId: number, now: string, localDate: string) => recordReview(db, { cardId, verdict: 'CORRECT', responseMs: 2000, now, localDate }, cfg);
    await answer(a!.cardId, NOW, '2027-01-05');
    await answer(a!.cardId, later(1), '2027-01-05');
    // The 9th: only the same card again before it is due (practice).
    await db.execBatch([{ sql: 'UPDATE vocab_cards SET due = ? WHERE card_id = ?', params: ['2027-03-01T00:00:00.000Z', a!.cardId] }]);
    await answer(a!.cardId, '2027-01-09T09:00:00.000Z', '2027-01-09');
    await answer(b!.cardId, '2027-01-20T09:00:00.000Z', '2027-01-20');
    await answer(c!.cardId, '2027-02-02T09:00:00.000Z', '2027-02-02');
    assert.equal((await learningStats(db, '2027-01-20T10:00:00.000Z', '2027-01-20')).daysThisMonth, 2, 'the 5th and the 20th');
    assert.equal((await learningStats(db, '2027-02-02T10:00:00.000Z', '2027-02-02')).daysThisMonth, 1, 'a new month');
  });

});

describe('one kind of points (T12-19, ADR-019): learning.db 0005', () => {
  /** A learning.db as before T12-19 (migrations 0001–0004) with three wallets and a pending spend. */
  async function oldDb(it: number, td: number, mp: number) {
    const db = nodeSqliteExecutor();
    await migrate(db, LEARNING_MIGRATIONS.slice(0, 4));
    await db.execBatch([
      { sql: `UPDATE wallet SET balance = ?, lifetime_earned = ? WHERE point_type = 'IT'`, params: [it, it + 100] },
      { sql: `UPDATE wallet SET balance = ?, lifetime_earned = ? WHERE point_type = 'TD'`, params: [td, td] },
      { sql: `UPDATE wallet SET balance = ?, lifetime_earned = ? WHERE point_type = 'MP'`, params: [mp, mp] },
      { sql: `UPDATE wallet SET balance = 2 WHERE point_type = 'ETOILE'` },
      { sql: `INSERT INTO daily_learning (local_date, points_it, points_td, points_mp, capped, reviews) VALUES ('2027-01-04', 10, 4, 2, 16, 8)` },
    ]);
    return db;
  }
  it('adds the three wallets up into one, keeps the day and the ledger adding up', async () => {
    const db = await oldDb(1200, 800, 300);
    await migrateLearning(db);
    assert.deepEqual(await walletBalances(db), { PT: 2300, ETOILE: 2 });
    assert.deepEqual(await db.query(`SELECT point_type FROM wallet ORDER BY point_type`), [{ point_type: 'ETOILE' }, { point_type: 'PT' }]);
    assert.deepEqual(await db.query(`SELECT lifetime_earned FROM wallet WHERE point_type = 'PT'`), [{ lifetime_earned: 2400 }]);
    assert.deepEqual(await db.query(`SELECT points, capped FROM daily_learning`), [{ points: 16, capped: 16 }]);
    const ledger = await db.query(`SELECT point_type, SUM(delta) AS d FROM wallet_ledger WHERE reason = 'MERGE' GROUP BY point_type ORDER BY point_type`);
    assert.deepEqual(ledger, [
      { point_type: 'IT', d: -1200 },
      { point_type: 'MP', d: -300 },
      { point_type: 'PT', d: 2300 },
      { point_type: 'TD', d: -800 },
    ]);
  });
  it('above 4,500, étoiles at 10:1 (the rule of earning)', async () => {
    const db = await oldDb(2000, 1500, 1500);
    await migrateLearning(db);
    assert.deepEqual(await walletBalances(db), { PT: 4500, ETOILE: 52 });
    assert.deepEqual(await db.query(`SELECT delta FROM wallet_ledger WHERE reason = 'OVERFLOW'`), [{ delta: 50 }]);
  });
  it('a fresh learning.db has the one wallet', async () => {
    assert.deepEqual(await walletBalances(await learningDb()), { PT: 0, ETOILE: 0 });
  });
  it('a pending spend of an old kind: confirmed if the save has it, else refunded in the one kind', async () => {
    const learn = await oldDb(100, 100, 100);
    const save = await tinySave();
    const key = await gameKey(save);
    await beginSpend(learn, { ref: 'old-a', type: 'MP' as never, amount: 40, action: 'SCOUT_FOCUS', target: {}, now: NOW }, key);
    await beginSpend(learn, { ref: 'old-b', type: 'IT' as never, amount: 30, action: 'SPECIAL_TRAINING', target: {}, now: NOW }, key);
    await save.execBatch([{ sql: `INSERT INTO learning_spends (ref, team_id, season_id, turn_index, point_type, amount, action, target_json, status) VALUES ('old-a', 1, 1, 3, 'MP', 40, 'SCOUT_FOCUS', '{}', 'APPLIED')` }]);
    await migrateLearning(learn);
    assert.equal((await walletBalances(learn)).PT, 100 + 100 + 100 - 40 - 30);
    assert.deepEqual(await reconcileSpends(learn, save), { confirmed: 1, cancelled: 1 });
    assert.equal((await walletBalances(learn)).PT, 300 - 40);
  });
});

describe('the two-phase spend (docs/08 §11.1)', () => {
  it('debits the wallet and records the same ref in the save, with the effect', async () => {
    const learn = await learningDb();
    const save = await tinySave();
    await learn.execBatch([{ sql: `UPDATE wallet SET balance = 100 WHERE point_type = 'PT'` }]);
    const sp = { ref: 'r1', type: 'PT' as const, amount: 30, action: 'SPECIAL_TRAINING', target: { playerId: 9 }, now: NOW };
    assert.equal(await spendPoints(learn, save, sp, [{ sql: 'CREATE TABLE effect_done (x)' }]), true);
    assert.equal((await walletBalances(learn)).PT, 70);
    assert.deepEqual(await learn.query(`SELECT status FROM wallet_ledger WHERE ref = 'r1'`), [{ status: 'CONFIRMED' }]);
    assert.deepEqual(await save.query(`SELECT status, turn_index, amount FROM learning_spends WHERE ref = 'r1'`), [{ status: 'APPLIED', turn_index: 3, amount: 30 }]);
    assert.equal(await spendPoints(learn, save, { ...sp, ref: 'r2', amount: 80 }, []), false, 'short');
  });

  it('a failed save batch gives the points back', async () => {
    const learn = await learningDb();
    const save = await tinySave();
    await learn.execBatch([{ sql: `UPDATE wallet SET balance = 50 WHERE point_type = 'PT'` }]);
    const sp = { ref: 'r3', type: 'PT' as const, amount: 40, action: 'CHEMISTRY', target: {}, now: NOW };
    await assert.rejects(spendPoints(learn, save, sp, [{ sql: 'INSERT INTO no_such_table VALUES (1)' }]));
    assert.equal((await walletBalances(learn)).PT, 50);
    assert.deepEqual(await learn.query(`SELECT status FROM wallet_ledger WHERE ref = 'r3'`), [{ status: 'CANCELLED' }]);
  });

  it('on start: a pending spend the save has is confirmed; one it lacks is refunded; other games wait', async () => {
    const learn = await learningDb();
    const save = await tinySave();
    const key = await gameKey(save);
    await learn.execBatch([{ sql: `UPDATE wallet SET balance = 200 WHERE point_type = 'PT'` }]);
    const sp = (ref: string) => ({ ref, type: 'PT' as const, amount: 40, action: 'SCOUT', target: {}, now: NOW });
    await beginSpend(learn, sp('a'), key); // crashed after the save's batch
    await save.execBatch([{ sql: `INSERT INTO learning_spends (ref, team_id, season_id, turn_index, point_type, amount, action, target_json, status) VALUES ('a', 1, 1, 3, 'PT', 40, 'SCOUT', '{}', 'APPLIED')` }]);
    await beginSpend(learn, sp('b'), key); // crashed before it
    await beginSpend(learn, sp('c'), 'another-game');
    assert.deepEqual(await reconcileSpends(learn, save), { confirmed: 1, cancelled: 1 });
    assert.equal((await walletBalances(learn)).PT, 200 - 40 - 40);
    assert.deepEqual(await learn.query(`SELECT ref, status FROM wallet_ledger ORDER BY entry_id`), [
      { ref: 'a', status: 'CONFIRMED' },
      { ref: 'b', status: 'CANCELLED' },
      { ref: 'c', status: 'PENDING' },
    ]);
  });
});

describe('the learning profile (T12-07)', () => {
  it('the partner is one content id for every save; the rank last shown', async () => {
    const db = await learningDb();
    assert.equal(await partnerKey(db), null);
    assert.equal(await partnerChosen(db), false);
    await setPartnerKey(db, 'sunny');
    assert.equal(await partnerKey(db), 'sunny');
    // 「なし」 is a choice too (T17-07): no partner, but chosen (Eva is not named again).
    await setPartnerKey(db, null);
    assert.equal(await partnerKey(db), null);
    assert.equal(await partnerChosen(db), true);
    assert.equal(await rankSeen(db), null);
    await setRankSeen(db, 'A2');
    assert.equal(await rankSeen(db), 'A2');
  });
  it('a word learned: its recognition card in Review and stable enough', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    assert.equal(await learnedWords(db, cfg.rank), 0);
    const ids = (await db.query(`SELECT card_id FROM vocab_cards WHERE mode = 'RECOG' ORDER BY card_id LIMIT 3`)).map((r) => Number(r['card_id']));
    await db.execBatch([
      { sql: 'UPDATE vocab_cards SET state = 2, stability = 5 WHERE card_id = ?', params: [ids[0]!] },
      { sql: 'UPDATE vocab_cards SET state = 2, stability = 1 WHERE card_id = ?', params: [ids[1]!] },
      { sql: 'UPDATE vocab_cards SET state = 3, stability = 9 WHERE card_id = ?', params: [ids[2]!] },
      { sql: `UPDATE vocab_cards SET state = 2, stability = 9 WHERE mode = 'RECALL'` },
    ]);
    assert.equal(await learnedWords(db, cfg.rank), 1);
  });
});

describe('collab tickets (T12-08)', () => {
  it("300 points earned make a ticket, the partner's; free practice adds nothing; a ticket is used once", async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    await setPartnerKey(db, 'chloe');
    await db.execBatch([{ sql: 'UPDATE collab_progress SET points = 298 WHERE id = 1' }]);
    const [first, second] = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh;
    const r = await recordReview(db, { cardId: first!.cardId, verdict: 'CORRECT', responseMs: 2000, now: NOW, localDate: '2027-01-05' }, cfg);
    assert.equal(r.earned, 3);
    let st = await collabState(db, cfg.collab.pointsPerTicket);
    assert.equal(st.points, 1);
    assert.equal(st.tickets.length, 1);
    assert.equal(st.tickets[0]!.partner, 'chloe');
    // The same card before it is due earns 0: no point toward a ticket.
    await recordReview(db, { cardId: first!.cardId, verdict: 'CORRECT', responseMs: 2000, now: later(1), localDate: '2027-01-05' }, cfg);
    assert.equal((await collabState(db, 300)).points, 1);
    // Another answer: exactly what it earned is counted.
    const r2 = await recordReview(db, { cardId: second!.cardId, verdict: 'WRONG', responseMs: 2000, now: later(2), localDate: '2027-01-05' }, cfg);
    assert.equal((await collabState(db, 300)).points, 1 + r2.earned);
    const card = { partner: 'chloe', guest: 'eva', relations: [], rarity: 'SR' as const, scene: 'CAFE_STUDY', place: 'CAFE', season: 'ANY', costume: 'CASUAL', pose: 'SELFIE', framing: 'LOW_ANGLE' };
    const id = await useCollabTicket(db, st.tickets[0]!.ticketId, card, 1, '', later(3));
    assert.ok(id !== null);
    assert.equal(await useCollabTicket(db, st.tickets[0]!.ticketId, card, 1, '', later(4)), null);
    st = await collabState(db, 300);
    assert.equal(st.tickets.length, 0);
    const [req] = await collabRequests(db);
    assert.deepEqual([req!.partner, req!.guest, req!.scene, req!.rarity, req!.fanService, req!.artHash, req!.favorite], ['chloe', 'eva', 'CAFE_STUDY', 'SR', 1, null, false]);
    // T12-10: no picture yet → no today's picture, no favourite.
    assert.equal(await pickCollabToday(db, '2027-01-05', 'eva', 4), null);
    await setCollabFavorite(db, id);
    assert.equal((await collabRequests(db))[0]!.favorite, false);
    await setCollabArt(db, id!, 'a'.repeat(64), later(5));
    // Eva is the guest: her picture is today's, once, the same all day.
    const first1 = await pickCollabToday(db, '2027-01-05', 'eva', 4);
    assert.equal(first1?.pick.requestId, id);
    assert.equal(first1?.fresh, true);
    assert.deepEqual(await pickCollabToday(db, '2027-01-05', 'eva', 4), { pick: first1!.pick, fresh: false });
    assert.deepEqual(await collabToday(db, '2027-01-05'), first1!.pick);
    assert.equal(await collabToday(db, '2027-01-06'), undefined);
    await setCollabFavorite(db, id);
    assert.equal((await collabRequests(db))[0]!.favorite, true);
    await setCollabFavorite(db, null);
    assert.equal((await collabRequests(db))[0]!.favorite, false);
    // The picture taken off: today's is gone too.
    await setCollabArt(db, id!, null, later(6));
    assert.equal(await collabToday(db, '2027-01-05'), undefined);
  });
});

describe('the tailwind (T19-05, docs/02 §17.2)', () => {
  it('graded right answers fill the stock up to the cap; a week draws up to 50; given back; D-09', async () => {
    const { tailwindStock, drawTailwind, returnTailwind } = await import('../src/index.ts');
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    const cards = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh;
    await recordReview(db, { cardId: cards[0]!.cardId, verdict: 'WRONG', responseMs: 2000, now: later(0), localDate: '2027-01-05' }, cfg);
    for (let i = 1; i <= 3; i++) await recordReview(db, { cardId: cards[i]!.cardId, verdict: 'CORRECT', responseMs: 2000, now: later(i), localDate: '2027-01-05' }, cfg);
    assert.equal(await tailwindStock(db), 3, 'the wrong answer does not count');
    await db.execBatch([{ sql: 'UPDATE learning_profile SET tailwind = ? WHERE id = 1', params: [cfg.tailwind.cap] }]);
    await recordReview(db, { cardId: cards[4]!.cardId, verdict: 'CORRECT', responseMs: 2000, now: later(5), localDate: '2027-01-05' }, cfg);
    assert.equal(await tailwindStock(db), cfg.tailwind.cap, 'at the cap');
    assert.deepEqual(await drawTailwind(db, 'DISPLAY_ONLY', cfg.tailwind), { use: 0, pct: 0 });
    assert.equal(await tailwindStock(db), cfg.tailwind.cap, 'display only draws nothing');
    const d = await drawTailwind(db, 'STANDARD', cfg.tailwind);
    assert.deepEqual(d, { use: cfg.tailwind.perWeek, pct: cfg.tailwind.maxPct });
    assert.equal(await tailwindStock(db), cfg.tailwind.cap - cfg.tailwind.perWeek);
    await returnTailwind(db, d.use, cfg.tailwind);
    assert.equal(await tailwindStock(db), cfg.tailwind.cap);
    assert.equal((await drawTailwind(db, 'MODEST', cfg.tailwind)).pct, cfg.tailwind.maxPct / 2);
  });
});

describe('topics (T15-01, ADR-021, docs/02 §10.12)', () => {
  // The mechanism with ten answers a topic (the tuned number lives in learning.json, T15-10).
  const cfg = { ...cfg0, topics: { ...cfg0.topics, perTopic: 10 } };
  it('ten graded right answers make a topic with its latest three words; wrong and early answers do not count', async () => {
    const { topicState } = await import('../src/index.ts');
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    await wordsWaitingNow(db, 40);
    const cards = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh;
    const answer = (i: number, verdict: 'CORRECT' | 'WRONG' | 'ACCENT', at: number) =>
      recordReview(db, { cardId: cards[i]!.cardId, verdict, responseMs: 2000, now: later(at), localDate: '2027-01-05' }, cfg);
    await answer(0, 'WRONG', 0); // Again: no count
    for (let i = 1; i <= 9; i++) await answer(i, i === 5 ? 'ACCENT' : 'CORRECT', i); // Hard counts
    let s = await topicState(db, cfg.topics);
    assert.equal(s.held.length, 0);
    assert.equal(s.progress, 9);
    await answer(9, 'CORRECT', 9.5); // the same card half a minute later: early, free practice, no count
    assert.equal((await topicState(db, cfg.topics)).progress, 9);
    await answer(10, 'CORRECT', 21);
    s = await topicState(db, cfg.topics);
    assert.equal(s.progress, 0);
    assert.equal(s.held.length, 1);
    assert.deepEqual(s.held[0]!.words, [cards[10]!.itemId, cards[9]!.itemId, cards[8]!.itemId]);
  });

  it('the bonus set to display only still counts topics', async () => {
    const { topicState } = await import('../src/index.ts');
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    await saveLearningSettings(db, { ...(await learningSettings(db, cfg)), bonusStrength: 'DISPLAY_ONLY' });
    const [c] = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh;
    const r = await recordReview(db, { cardId: c!.cardId, verdict: 'CORRECT', responseMs: 2000, now: NOW, localDate: '2027-01-05' }, cfg);
    assert.equal(r.earned, 0);
    assert.equal((await topicState(db, cfg.topics)).progress, 1);
  });

  it('at the cap the count stops; topics are used for an action, the chosen one first, and given back', async () => {
    const { topicState, useTopics, returnTopics, topicAnswersToGo } = await import('../src/index.ts');
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    const st = Array.from({ length: 12 }, (_, k) => ({ sql: `INSERT INTO topics (earned_at, local_date, words) VALUES (?, '2027-01-04', ?)`, params: [`2027-01-04T${String(k).padStart(2, '0')}:00:00Z`, JSON.stringify([`w${k}`])] }));
    await db.execBatch([...st, { sql: 'UPDATE learning_profile SET topic_progress = 4 WHERE id = 1' }]);
    const [c] = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh;
    await recordReview(db, { cardId: c!.cardId, verdict: 'CORRECT', responseMs: 2000, now: NOW, localDate: '2027-01-05' }, cfg);
    let s = await topicState(db, cfg.topics);
    assert.equal(s.held.length, 12, 'the cap is 12 (T23-04)');
    assert.equal(s.progress, 4, 'held at the cap: the count stops');
    const chosen = s.held[3]!.topicId;
    const used = await useTopics(db, { count: 2, action: 'OUTING', save: 'g1', now: later(1), first: chosen }, cfg.topics);
    assert.deepEqual(used!.map((t) => t.topicId), [chosen, s.held[0]!.topicId]);
    s = await topicState(db, cfg.topics);
    assert.equal(s.held.length, 10);
    assert.equal(await useTopics(db, { count: 11, action: 'VENUE', save: 'g1', now: later(2) }, cfg.topics), null);
    assert.equal((await topicState(db, cfg.topics)).held.length, 10, 'nothing used when short');
    assert.equal(await topicAnswersToGo(db, 11, cfg.topics), 6);
    await returnTopics(db, used!.map((t) => t.topicId));
    assert.equal((await topicState(db, cfg.topics)).held.length, 12);
    assert.deepEqual(await db.query(`SELECT used_action FROM topics WHERE topic_id = ?`, [chosen]), [{ used_action: null }]);
  });
});

describe('new cards added for today (T15-02)', () => {
  it('five more new words borrowed ahead, once above a full bank (T23-02)', async () => {
    const { addNewCardsToday } = await import('../src/index.ts');
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    assert.equal((await todaysCards(db, NOW, '2027-01-05', cfg)).fresh.length, 5);
    assert.equal(await addNewCardsToday(db, '2027-01-05', 5, cfg), true);
    assert.equal((await todaysCards(db, NOW, '2027-01-05', cfg)).fresh.length, 10);
    assert.equal((await todaysCards(db, NOW, '2027-01-06', cfg)).fresh.length, 10, 'kept, not lost');
    assert.equal(await addNewCardsToday(db, '2027-01-06', 5, cfg), false, 'a full bank and more is waiting');
  });
});

describe('practice cards for a locked scene (T15-03)', () => {
  it('the words last answered right, the latest first; answered, no points and no topic', async () => {
    const { practiceCards, topicState } = await import('../src/index.ts');
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    assert.deepEqual(await practiceCards(db, 3), [], 'nothing answered right yet');
    const cards = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh;
    for (let i = 0; i < 4; i++) await recordReview(db, { cardId: cards[i]!.cardId, verdict: i === 2 ? 'WRONG' : 'CORRECT', responseMs: 2000, now: later(i), localDate: '2027-01-05' }, cfg);
    const p = await practiceCards(db, 3);
    assert.deepEqual(p.map((c) => c.itemId), [cards[3]!.itemId, cards[1]!.itemId, cards[0]!.itemId]);
    const before = (await topicState(db, cfg.topics)).progress;
    const r = await recordReview(db, { cardId: p[0]!.cardId, verdict: 'CORRECT', responseMs: 2000, now: later(5), localDate: '2027-01-05' }, cfg);
    assert.equal(r.earned, 0);
    assert.equal((await topicState(db, cfg.topics)).progress, before);
  });
});

describe('the pair word book (T15-07, ADR-021, docs/02 §10.12 の5)', () => {
  it("a word met in her scene is kept with her line; a newer scene writes over it; the latest speaker's line", async () => {
    const { recordPairWords, pairWordsOf, pairLines } = await import('../src/index.ts');
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    const [a, b] = deck.items;
    const n = await recordPairWords(db, {
      characterKey: 'sophie',
      speaker: 'ソフィー',
      now: NOW,
      words: [
        { itemId: a!.id, line: 'first', sceneTitle: 'カフェ' },
        { itemId: 'nope-0001', line: 'x', sceneTitle: 'x' },
        { itemId: a!.id, line: 'dup', sceneTitle: 'x' },
      ],
    });
    assert.equal(n, 1, 'only words learning.db holds, once');
    await recordPairWords(db, { characterKey: 'sophie', speaker: 'ソフィー', now: later(1), words: [{ itemId: b!.id, line: 'second', sceneTitle: '散歩' }] });
    let book = await pairWordsOf(db, 'sophie');
    assert.deepEqual(book.map((w) => [w.itemId, w.line]), [[b!.id, 'second'], [a!.id, 'first']]);
    assert.equal(book[0]!.lemma, b!.lemma);
    await recordPairWords(db, { characterKey: 'sophie', speaker: 'ソフィー', now: later(2), words: [{ itemId: a!.id, line: 'again', sceneTitle: '夜' }] });
    book = await pairWordsOf(db, 'sophie');
    assert.deepEqual(book.map((w) => [w.itemId, w.line, w.sceneTitle]), [[a!.id, 'again', '夜'], [b!.id, 'second', '散歩']]);
    await recordPairWords(db, { characterKey: 'nico', speaker: 'ニコ', now: later(3), words: [{ itemId: b!.id, line: 'hers', sceneTitle: '買い物' }] });
    const lines = await pairLines(db);
    assert.equal(lines.get(b!.id)?.speaker, 'ニコ', 'the latest');
    assert.equal(lines.get(a!.id)?.line, 'again');
    assert.equal((await pairWordsOf(db, 'nico')).length, 1);
  });
});

describe("topics' genres (T15-08, docs/02 §10.12 の6)", () => {
  it("a word's genre comes from the deck, is written again when the deck changes it; a topic takes its answers' genre", async () => {
    const { topicState } = await import('../src/index.ts');
    const db = await learningDb();
    const withGenre = { ...deck, items: deck.items.map((x, i) => ({ ...x, genre: i % 3 === 0 ? 'food' : 'life' })) };
    await installDeck(db, withGenre, NOW);
    assert.deepEqual(await db.query("SELECT genre FROM vocab_items WHERE item_id = ?", [deck.items[0]!.id]), [{ genre: 'food' }]);
    await installDeck(db, { ...withGenre, items: withGenre.items.map((x, i) => (i === 0 ? { ...x, genre: 'art' } : x)) }, NOW);
    assert.deepEqual(await db.query("SELECT genre FROM vocab_items WHERE item_id = ?", [deck.items[0]!.id]), [{ genre: 'art' }], 'written again');
    // Ten graded right answers: all food words → a food topic.
    await db.execBatch([{ sql: "UPDATE vocab_items SET genre = 'food'" }]);
    await wordsWaitingNow(db, 40);
    const cards = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh.slice(0, cfg.topics.perTopic);
    let k = 0;
    for (const c of cards) await recordReview(db, { cardId: c.cardId, verdict: 'CORRECT', responseMs: 2000, now: later(++k), localDate: '2027-01-05' }, cfg);
    const s = await topicState(db, cfg.topics);
    assert.equal(s.held.length, 1);
    assert.equal(s.held[0]!.genre, 'food');
  });
});
