/**
 * learning.db (T5-04): a deck into cards, reviews with points, the wallet, and the two-phase
 * spend across learning.db and a save, with the reconcile on start.
 * @see docs/08 §11, §11.1
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  beginSpend,
  enabledItems,
  exchangePoints,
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
  type DeckInput,
  type LearningNumbers,
} from '../src/index.ts';
import { nodeSqliteExecutor } from '../src/node.ts';

const root = new URL('../../../content/', import.meta.url);
const cfg = JSON.parse(readFileSync(new URL('learning.json', root), 'utf8')) as LearningNumbers;
const raw = JSON.parse(readFileSync(new URL('vocab/core_a1.json', root), 'utf8')) as {
  id: string;
  name: string;
  cefr: string;
  source: string;
  license: string;
  items: DeckInput['items'];
};
const deck: DeckInput = {
  id: raw.id,
  name: raw.name,
  source: 'BUILTIN',
  cefr: raw.cefr,
  dataSource: raw.source,
  license: raw.license,
  items: raw.items,
};
const NOW = '2027-01-05T09:00:00.000Z';
const later = (min: number) => new Date(Date.parse(NOW) + min * 60_000).toISOString();

async function learningDb() {
  const db = nodeSqliteExecutor();
  await migrateLearning(db);
  return db;
}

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
    assert.ok(added > 500 * 5, `${added} cards`);
    assert.equal(await installDeck(db, deck, NOW), 0);
    assert.equal((await enabledItems(db)).length, 500);
  });

  it('today: 15 new recognition cards by rank; the cap follows the setting', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    const q = await todaysCards(db, NOW, '2027-01-05', cfg);
    assert.equal(q.due.length, 0);
    assert.equal(q.fresh.length, 15);
    assert.ok(q.fresh.every((c) => c.mode === 'RECOG'));
    assert.equal(q.fresh[0]!.itemId, 'a1-0001');
    await saveLearningSettings(db, { ...(await learningSettings(db, cfg)), newPerDay: 5 });
    assert.equal((await todaysCards(db, NOW, '2027-01-05', cfg)).fresh.length, 5);
  });

  it('a review moves the card, earns points into the wallet and counts against the new cards', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    const first = (await todaysCards(db, NOW, '2027-01-05', cfg)).fresh[0]!;
    const r = await recordReview(
      db,
      {
        cardId: first.cardId,
        verdict: 'CORRECT',
        responseMs: 2000,
        now: NOW,
        localDate: '2027-01-05',
      },
      cfg,
    );
    assert.equal(r.rating, 'GOOD');
    assert.equal(r.type, 'IT');
    assert.equal(r.earned, 3);
    assert.equal((await walletBalances(db)).IT, 3);
    // The same card again before it is due: free practice.
    const again = await recordReview(
      db,
      {
        cardId: first.cardId,
        verdict: 'CORRECT',
        responseMs: 2000,
        now: later(1),
        localDate: '2027-01-05',
      },
      cfg,
    );
    assert.equal(again.earned, 0);
    const q = await todaysCards(db, later(2), '2027-01-05', cfg);
    assert.equal(q.fresh.length, 14, 'one new card started today');
    // Its other forms opened.
    assert.ok(q.fresh.some((c) => c.itemId === first.itemId && c.mode !== 'RECOG'));
  });

  it('the day stops at 150; a day back counts on the latest day; the strength setting', async () => {
    const db = await learningDb();
    await installDeck(db, deck, NOW);
    await saveLearningSettings(db, { bonusStrength: 'STANDARD', newPerDay: 40 });
    const cards = await db.query(
      `SELECT card_id FROM vocab_cards WHERE mode = 'RECOG' ORDER BY card_id LIMIT 80`,
    );
    let total = 0;
    for (const c of cards)
      total += (
        await recordReview(
          db,
          {
            cardId: Number(c['card_id']),
            verdict: 'CORRECT',
            responseMs: 2000,
            now: NOW,
            localDate: '2027-01-05',
          },
          cfg,
        )
      ).earned;
    assert.equal(total, 150);
    const [more] = await db.query(
      `SELECT card_id FROM vocab_cards WHERE state = 0 AND mode = 'RECOG' LIMIT 1`,
    );
    const back = await recordReview(
      db,
      {
        cardId: Number(more!['card_id']),
        verdict: 'CORRECT',
        responseMs: 2000,
        now: NOW,
        localDate: '2027-01-02',
      },
      cfg,
    );
    assert.equal(back.earned, 0, 'the date put back is on the 5th, already capped');
  });

  it('exchanges 2:1', async () => {
    const db = await learningDb();
    await db.execBatch([{ sql: `UPDATE wallet SET balance = 100 WHERE point_type = 'IT'` }]);
    assert.equal(await exchangePoints(db, 'IT', 'TD', 30, NOW, cfg), true);
    assert.deepEqual(await walletBalances(db), { IT: 40, TD: 30, MP: 0, ETOILE: 0 });
    assert.equal(await exchangePoints(db, 'IT', 'TD', 30, NOW, cfg), false);
  });
});

describe('the two-phase spend (docs/08 §11.1)', () => {
  it('debits the wallet and records the same ref in the save, with the effect', async () => {
    const learn = await learningDb();
    const save = await tinySave();
    await learn.execBatch([{ sql: `UPDATE wallet SET balance = 100 WHERE point_type = 'IT'` }]);
    const sp = {
      ref: 'r1',
      type: 'IT' as const,
      amount: 30,
      action: 'SPECIAL_TRAINING',
      target: { playerId: 9 },
      now: NOW,
    };
    assert.equal(
      await spendPoints(learn, save, sp, [{ sql: 'CREATE TABLE effect_done (x)' }]),
      true,
    );
    assert.equal((await walletBalances(learn)).IT, 70);
    assert.deepEqual(await learn.query(`SELECT status FROM wallet_ledger WHERE ref = 'r1'`), [
      { status: 'CONFIRMED' },
    ]);
    assert.deepEqual(
      await save.query(`SELECT status, turn_index, amount FROM learning_spends WHERE ref = 'r1'`),
      [{ status: 'APPLIED', turn_index: 3, amount: 30 }],
    );
    assert.equal(
      await spendPoints(learn, save, { ...sp, ref: 'r2', amount: 80 }, []),
      false,
      'short',
    );
  });

  it('a failed save batch gives the points back', async () => {
    const learn = await learningDb();
    const save = await tinySave();
    await learn.execBatch([{ sql: `UPDATE wallet SET balance = 50 WHERE point_type = 'TD'` }]);
    const sp = {
      ref: 'r3',
      type: 'TD' as const,
      amount: 40,
      action: 'CHEMISTRY',
      target: {},
      now: NOW,
    };
    await assert.rejects(
      spendPoints(learn, save, sp, [{ sql: 'INSERT INTO no_such_table VALUES (1)' }]),
    );
    assert.equal((await walletBalances(learn)).TD, 50);
    assert.deepEqual(await learn.query(`SELECT status FROM wallet_ledger WHERE ref = 'r3'`), [
      { status: 'CANCELLED' },
    ]);
  });

  it('on start: a pending spend the save has is confirmed; one it lacks is refunded; other games wait', async () => {
    const learn = await learningDb();
    const save = await tinySave();
    const key = await gameKey(save);
    await learn.execBatch([{ sql: `UPDATE wallet SET balance = 200 WHERE point_type = 'MP'` }]);
    const sp = (ref: string) => ({
      ref,
      type: 'MP' as const,
      amount: 40,
      action: 'SCOUT',
      target: {},
      now: NOW,
    });
    await beginSpend(learn, sp('a'), key); // crashed after the save's batch
    await save.execBatch([
      {
        sql: `INSERT INTO learning_spends (ref, team_id, season_id, turn_index, point_type, amount, action, target_json, status) VALUES ('a', 1, 1, 3, 'MP', 40, 'SCOUT', '{}', 'APPLIED')`,
      },
    ]);
    await beginSpend(learn, sp('b'), key); // crashed before it
    await beginSpend(learn, sp('c'), 'another-game');
    assert.deepEqual(await reconcileSpends(learn, save), { confirmed: 1, cancelled: 1 });
    assert.equal((await walletBalances(learn)).MP, 200 - 40 - 40);
    assert.deepEqual(await learn.query(`SELECT ref, status FROM wallet_ledger ORDER BY entry_id`), [
      { ref: 'a', status: 'CONFIRMED' },
      { ref: 'b', status: 'CANCELLED' },
      { ref: 'c', status: 'PENDING' },
    ]);
  });
});
