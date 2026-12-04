import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  actionSlot,
  addDays,
  dateOf,
  dayKind,
  dayNumber,
  gameDate,
  nextTurnStart,
  preseasonDates,
  TURN_CODES,
  turnOfDate,
  turnStarts,
  weekday,
} from '../src/index.ts';

describe('the year by the day (T6-03, docs/02 §16)', () => {
  it('civil dates without Date', () => {
    assert.equal(dayNumber('1970-01-01'), 0);
    assert.equal(dateOf(dayNumber('2028-02-29')), '2028-02-29');
    assert.equal(addDays('2027-12-31', 1), '2028-01-01');
    assert.equal(weekday('2027-03-01'), 0); // a Monday
    assert.equal(weekday('2027-09-12'), 6); // a Sunday
  });
  it('every turn starts on a Monday, in order, each season into the next', () => {
    for (const y of [2027, 2028, 2031]) {
      const s = turnStarts(y);
      let prev = -Infinity;
      for (const code of TURN_CODES) {
        const d = s.get(code)!;
        assert.equal(weekday(d), 0, `${y} ${code} ${d}`);
        assert.ok(dayNumber(d) > prev);
        prev = dayNumber(d);
      }
      assert.ok(dayNumber(nextTurnStart(y, 'PO4')) > dayNumber(s.get('PO4')!) + 6);
      // W1's game Sunday is September's second Sunday; the Bowl in February.
      const w1Sunday = addDays(s.get('W1')!, 6);
      assert.ok(w1Sunday >= `${y}-09-08` && w1Sunday <= `${y}-09-14`);
      assert.match(addDays(s.get('PO4')!, 6), new RegExp(`^${y + 1}-02-`));
      assert.equal(turnOfDate(y, addDays(s.get('O7')!, 30)), 'O7');
    }
  });
  it('a game week: Monday recovery, Tuesday off, practice, travel, the game', () => {
    const start = turnStarts(2027).get('W3')!;
    const sunday = addDays(start, 6);
    const kinds = [0, 1, 2, 3, 4, 5, 6].map((i) => dayKind(addDays(start, i), 2027, 'W3', sunday));
    assert.deepEqual(kinds, ['RECOVERY', 'OFF', 'PRACTICE', 'PRACTICE', 'PRACTICE', 'TRAVEL', 'GAME']);
    assert.equal(actionSlot('PRACTICE', 'DAY'), false);
    assert.equal(actionSlot('PRACTICE', 'NIGHT'), true);
    assert.equal(actionSlot('OFF', 'DAY'), true);
    assert.equal(actionSlot('GAME', 'NIGHT'), false);
  });
  it('some games on Thursday or Monday night, by the seed; three preseason Saturdays in August', () => {
    const share = { thursday: 0.1, monday: 0.1 };
    const days = Array.from({ length: 18 }, (_, i) => weekday(gameDate(7n, 2027, `W${i + 1}`, share)));
    assert.ok(days.every((d) => d === 6 || d === 3 || d === 0));
    assert.deepEqual(days, Array.from({ length: 18 }, (_, i) => weekday(gameDate(7n, 2027, `W${i + 1}`, share))));
    const many = [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n].flatMap((s) => Array.from({ length: 18 }, (_, i) => weekday(gameDate(s, 2027, `W${i + 1}`, share))));
    assert.ok(many.some((d) => d === 3) && many.some((d) => d === 0) && many.filter((d) => d === 6).length > many.length / 2);
    const pre = preseasonDates(2027);
    assert.equal(pre.length, 3);
    assert.ok(pre.every((d) => weekday(d) === 5 && d.startsWith('2027-08')));
    assert.equal(dayKind(pre[0]!, 2027, 'P1', undefined), 'PRESEASON_GAME');
  });
});
