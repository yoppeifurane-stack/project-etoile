/** Her lines in the study session (ADR-023, docs/02 §10.13, T17-04): the stage, the romance-0 version, her own lines first. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { StudyLines } from '@etoile/content';
import { studyLine, studyLinesFor, studyStage } from '../../src/study/studyLines.ts';

const scenes = (tag: string) => ({
  start: [`${tag} start`], right: [`${tag} right 1`, `${tag} right 2`], streak5: [`${tag} s5`], streak10: [`${tag} s10`],
  wrong: [`${tag} 答えは{answer}`], act2: [`${tag} act2`], act3: [`${tag} act3`], toast: [`${tag} toast`], end: [`{A}：明日は{reviews}枚`],
}); // prettier-ignore
const cell = (tag: string, r0: boolean) => ({ lines: scenes(tag), ...(r0 ? { romance0: scenes(`${tag}-r0`) } : { romance0: 'SAME' as const }) });
const byStage = (p: string) => ({ FRIEND: cell(`${p}F`, false), CLOSE: cell(`${p}C`, true), BOND: cell(`${p}B`, true), LOVER: { lines: scenes(`${p}L`) } });
const lines = {
  version: '1',
  description: '',
  stages: { CLOSE: 3, BOND: 4 },
  personality: Object.fromEntries(['LEADER', 'FIERY', 'COOL', 'EASYGOING', 'HARDWORKER', 'GENIUS', 'MOODMAKER', 'SENSITIVE'].map((p) => [p, byStage(p)])),
  byCharacter: { eva: { BOND: { lines: { start: ['エヴァだけ'] } } } },
} as unknown as StudyLines;

const her = { key: 'mio', personality: 'GENIUS', level: 4, dating: false, romance: 1, fanService: 3 };

describe('study lines', () => {
  it('the stage: Lv1–2 FRIEND, Lv3 CLOSE, Lv4+ BOND, dating at romance 2 LOVER; fan service 1 stops at CLOSE', () => {
    const st = (x: Partial<typeof her>) => studyStage({ ...her, ...x }, lines);
    assert.deepEqual([1, 2, 3, 4, 5].map((level) => st({ level })), ['FRIEND', 'FRIEND', 'CLOSE', 'BOND', 'BOND']);
    assert.equal(st({ dating: true, romance: 2 }), 'LOVER');
    assert.equal(st({ dating: true, romance: 1 }), 'BOND');
    assert.equal(st({ fanService: 1 }), 'CLOSE');
    assert.equal(st({ fanService: 1, dating: true, romance: 2 }), 'CLOSE');
    assert.equal(st({ fanService: 1, level: 2 }), 'FRIEND');
  });

  it("her personality's cell; the romance-0 version at romance 0 (SAME keeps the lines)", () => {
    assert.deepEqual(studyLinesFor(lines, her).start, ['GENIUSB start']);
    assert.deepEqual(studyLinesFor(lines, { ...her, romance: 0 }).start, ['GENIUSB-r0 start']);
    assert.deepEqual(studyLinesFor(lines, { ...her, romance: 0, level: 1 }).start, ['GENIUSF start']);
  });

  it("her own lines come first, scene by scene", () => {
    const eva = studyLinesFor(lines, { ...her, key: 'eva', personality: 'HARDWORKER' });
    assert.deepEqual(eva.start, ['エヴァだけ']);
    assert.deepEqual(eva.right, ['HARDWORKERB right 1', 'HARDWORKERB right 2']);
  });

  it('one line by its key, the slots filled; the same key, the same line', () => {
    const ls = studyLinesFor(lines, her);
    assert.equal(studyLine(ls, 'wrong', 'k', { answer: 'la maison' }), 'GENIUSB 答えはla maison');
    assert.equal(studyLine(ls, 'end', 'k', { A: 'ミオ', reviews: 7 }), 'ミオ：明日は7枚');
    assert.equal(studyLine(ls, 'right', 'x1', {}), studyLine(ls, 'right', 'x1', {}));
    const seen = new Set(Array.from({ length: 20 }, (_, i) => studyLine(ls, 'right', `k${i}`, {})));
    assert.equal(seen.size, 2);
  });
});
