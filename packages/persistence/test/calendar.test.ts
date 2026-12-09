/**
 * The learning calendar (T23-01, ADR-026): it moves on by the days the played save moves on, never
 * back, whichever save is played; a save new or from before the switch only marks its date.
 * @see docs/02 §10.14
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { advanceLearningCalendar, learningCalendar, LEARNING_COUNTED_KEY, migrate, migrateLearning, syncLearningCalendar } from '../src/index.ts';
import { nodeSqliteExecutor } from '../src/node.ts';
import type { SqlExecutor } from '../src/index.ts';

async function learningDb() {
  const db = nodeSqliteExecutor();
  await migrateLearning(db);
  return db;
}

/** A save with only its calendar at `date`. */
async function save(date: string) {
  const db = nodeSqliteExecutor();
  await migrate(db);
  await db.query('PRAGMA foreign_keys = OFF');
  await db.execBatch([{ sql: `INSERT INTO calendar_state (id, date, slot) VALUES (1, ?, 'DAY')`, params: [date] }]);
  return db;
}
const moveTo = (db: SqlExecutor, date: string) => db.execBatch([{ sql: 'UPDATE calendar_state SET date = ? WHERE id = 1', params: [date] }]);

describe('the learning calendar (T23-01)', () => {
  it('starts on the device date the first time, and keeps that start', async () => {
    const l = await learningDb();
    assert.deepEqual(await learningCalendar(l, '2026-12-09'), { start: '2026-12-09', days: 0, date: '2026-12-09' });
    assert.equal((await learningCalendar(l, '2027-03-01')).date, '2026-12-09');
    await advanceLearningCalendar(l, 3);
    assert.equal((await learningCalendar(l, '2027-03-01')).date, '2026-12-12');
  });

  it('a new save marks its date and adds nothing; its days then move the calendar by as many', async () => {
    const l = await learningDb();
    await learningCalendar(l, '2026-12-09');
    const g = await save('2027-02-19');
    assert.equal(await syncLearningCalendar(g, l), 0);
    const [m] = await g.query('SELECT value FROM game_settings WHERE key = ?', [LEARNING_COUNTED_KEY]);
    assert.equal(m?.['value'], '2027-02-19');
    await moveTo(g, '2027-02-20');
    assert.equal(await syncLearningCalendar(g, l), 1);
    assert.equal(await syncLearningCalendar(g, l), 0, 'counted once');
    assert.equal((await learningCalendar(l, 'x')).date, '2026-12-10');
  });

  it('「次の予定へ」 over many days adds them all at once', async () => {
    const l = await learningDb();
    await learningCalendar(l, '2026-12-09');
    const g = await save('2027-02-19');
    await syncLearningCalendar(g, l);
    await moveTo(g, '2027-03-21');
    assert.equal(await syncLearningCalendar(g, l), 30);
    assert.equal((await learningCalendar(l, 'x')).date, '2027-01-08');
  });

  it('never goes back: an older save, or two saves played in turn, only add their own days', async () => {
    const l = await learningDb();
    await learningCalendar(l, '2026-12-09');
    const a = await save('2028-05-01');
    const b = await save('2027-02-19');
    await syncLearningCalendar(a, l);
    await syncLearningCalendar(b, l);
    await moveTo(a, '2028-05-11');
    await syncLearningCalendar(a, l); // +10
    await moveTo(b, '2027-02-24');
    await syncLearningCalendar(b, l); // +5, although b's date is far earlier
    assert.equal((await learningCalendar(l, 'x')).days, 15);
    // A save put back (an older slot of a) adds nothing until it passes its own mark.
    await moveTo(a, '2028-05-05');
    assert.equal(await syncLearningCalendar(a, l), 0);
    assert.equal((await learningCalendar(l, 'x')).days, 15);
  });

  it('no game open: nothing moves', async () => {
    const l = await learningDb();
    await learningCalendar(l, '2026-12-09');
    assert.equal(await syncLearningCalendar(nodeSqliteExecutor(), l), 0);
    assert.equal((await learningCalendar(l, 'x')).days, 0);
  });
});
