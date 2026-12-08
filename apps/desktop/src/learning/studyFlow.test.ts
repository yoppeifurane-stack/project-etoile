/** The study session's acts and photo switches (ADR-023, docs/02 §10.13, T17-03). */
import { describe, expect, it } from 'vitest';
import { FLOW_START, actOf, afterStudyAnswer, type StudyFlow } from './studyFlow.ts';

const run = (answers: readonly boolean[], total: number) => {
  let f: StudyFlow = FLOW_START;
  return answers.map((r) => {
    const s = afterStudyAnswer(f, r, total);
    f = s.flow;
    return s;
  });
};

describe('study flow', () => {
  it('splits the cards into thirds', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => actOf(i, 9))).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3]);
    expect([0, 1, 2, 3].map((i) => actOf(i, 4))).toEqual([1, 1, 2, 3]);
    expect(actOf(20, 9)).toBe(3);
  });

  it('a new photo every 3 right answers, never on a wrong one', () => {
    const s = run([true, true, false, true, true, true, true], 30);
    expect(s.map((x) => x.change)).toEqual(['NONE', 'NONE', 'NONE', 'PHOTO', 'NONE', 'NONE', 'PHOTO']);
    expect(s.at(-1)!.flow.switchNo).toBe(2);
  });

  it("the act's tier comes with the next right answer after the third", () => {
    // 6 cards: act 2 from the 3rd answer, act 3 from the 5th.
    const s = run([true, true, false, true, true, true], 6);
    expect(s.map((x) => x.change)).toEqual(['NONE', 'NONE', 'NONE', 'ACT', 'ACT', 'NONE']);
    expect(s.map((x) => x.flow.act)).toEqual([1, 1, 1, 2, 3, 3]);
    expect(s.map((x) => x.actLine)).toEqual([0, 0, 0, 2, 3, 0]);
  });

  it('counts the run of right answers (5 and 10)', () => {
    const s = run(Array.from({ length: 11 }, () => true), 100);
    expect(s.map((x) => x.streak).filter((x) => x > 0)).toEqual([5, 10]);
    expect(run([true, true, true, true, false, true], 100).map((x) => x.streak).every((x) => x === 0)).toBe(true);
  });
});
