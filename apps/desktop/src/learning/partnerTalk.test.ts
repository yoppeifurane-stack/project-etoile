/** T9-01: her face and when she speaks during a session. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_LEARN_PREFS, TALK_START, afterAnswer, crossedMilestone, isStreak, lineFor, loadLearnPrefs, partnerSizeFor, type TalkState } from './partnerTalk.ts';

const run = (verdicts: ('CORRECT' | 'ACCENT' | 'WRONG')[]) => {
  let s: TalkState = TALK_START;
  return verdicts.map((v) => {
    const r = afterAnswer(s, v);
    s = r.state;
    return [r.face, r.moment];
  });
};

describe('partner talk (T9-01)', () => {
  it('a right answer smiles; she praises once, then at 3 in a row (shy)', () => {
    expect(run(['CORRECT', 'ACCENT', 'CORRECT', 'CORRECT'])).toEqual([
      ['SMILE', 'CORRECT'],
      ['SMILE', null],
      ['SHY', 'STREAK'],
      ['SMILE', null],
    ]);
  });
  it('a wrong answer: surprised and encouraged; two misses in a row frustrated, encouraged again; the streak restarts', () => {
    expect(run(['WRONG', 'CORRECT', 'WRONG', 'WRONG', 'CORRECT', 'CORRECT', 'CORRECT'])).toEqual([
      ['SURPRISED', 'WRONG'],
      ['SMILE', 'CORRECT'],
      ['SURPRISED', null],
      ['FRUSTRATED', 'WRONG'],
      ['SMILE', null],
      ['SMILE', null],
      ['SHY', 'STREAK'],
    ]);
  });
  it('streaks at 3, 5, 10, 15', () => {
    expect([1, 2, 3, 4, 5, 6, 10, 15].map(isStreak)).toEqual([false, false, true, false, true, false, true, true]);
  });
  it('the milestone is crossing a multiple of 50 points', () => {
    expect(crossedMilestone(40, 52)).toBe(true);
    expect(crossedMilestone(50, 60)).toBe(false);
    expect(crossedMilestone(0, 0)).toBe(false);
  });
  it('a line is picked by key, the same key the same line', () => {
    const set = { START: [{ fr: 'a', ja: 'あ' }, { fr: 'b', ja: 'い' }] } as never;
    expect(lineFor(set, 'START', 'k')).toEqual(lineFor(set, 'START', 'k'));
  });
});

describe('the partner\'s size (T10-06)', () => {
  it('none chosen: small on a portrait screen, large on a wide one; a choice wins; a bad value is ignored', () => {
    expect(partnerSizeFor(DEFAULT_LEARN_PREFS, true)).toBe('small');
    expect(partnerSizeFor(DEFAULT_LEARN_PREFS, false)).toBe('large');
    expect(partnerSizeFor({ ...DEFAULT_LEARN_PREFS, partnerSize: 'none' }, false)).toBe('none');
    const store = (v: object) => ({ getItem: () => JSON.stringify(v) });
    expect(loadLearnPrefs(store({ partnerSize: 'small' })).partnerSize).toBe('small');
    expect(loadLearnPrefs(store({ partnerSize: 'huge' })).partnerSize).toBeUndefined();
  });
});
