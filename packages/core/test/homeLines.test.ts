/** T18-03: her line on the home — personality × time × stage, the romance-0 version, her own lines first, one per slot. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { HomeLines } from '@etoile/content';
import { homeLine, homeLinesFor } from '../src/stage/homeLines.ts';

const times = (tag: string) => ({ day: [`${tag} day 1`, `${tag} day 2`, `${tag} day 3`], evening: [`${tag} eve`], night: [`${tag} night`] });
const cell = (tag: string, r0: boolean) => ({ lines: times(tag), romance0: r0 ? times(`${tag}-r0`) : ('SAME' as const) });
const byStage = (p: string) => ({ FRIEND: cell(`${p}F`, false), CLOSE: cell(`${p}C`, false), BOND: cell(`${p}B`, true), LOVER: { lines: times(`${p}L`) } });
const h = {
  version: '1',
  description: '',
  stages: { CLOSE: 3, BOND: 4 },
  personality: Object.fromEntries(['LEADER', 'FIERY', 'COOL', 'EASYGOING', 'HARDWORKER', 'GENIUS', 'MOODMAKER', 'SENSITIVE'].map((p) => [p, byStage(p)])),
  byCharacter: { eva: { FRIEND: { lines: { evening: ['エヴァの夕方'] } } } },
} as unknown as HomeLines;
const who = { key: 'naomi', personality: 'LEADER', level: 1, dating: false, romance: 2, fanService: 2 };

describe('the home line (T18-03)', () => {
  it('changes with the personality, the time and the stage', () => {
    assert.deepEqual(homeLinesFor(h, who, 'evening'), ['LEADERF eve']);
    assert.deepEqual(homeLinesFor(h, { ...who, personality: 'COOL' }, 'evening'), ['COOLF eve']);
    assert.deepEqual(homeLinesFor(h, who, 'night'), ['LEADERF night']);
    assert.deepEqual(homeLinesFor(h, { ...who, level: 3 }, 'night'), ['LEADERC night']);
    assert.deepEqual(homeLinesFor(h, { ...who, level: 4 }, 'night'), ['LEADERB night']);
    assert.deepEqual(homeLinesFor(h, { ...who, level: 4, dating: true }, 'night'), ['LEADERL night']);
  });
  it('the settings hold the stage down; romance 0 reads the friendship version', () => {
    // Fan service under 2: BOND and LOVER read as CLOSE (the study lines' rule).
    assert.deepEqual(homeLinesFor(h, { ...who, level: 5, dating: true, fanService: 1 }, 'night'), ['LEADERC night']);
    assert.deepEqual(homeLinesFor(h, { ...who, level: 4, romance: 0 }, 'night'), ['LEADERB-r0 night']);
  });
  it("her own lines come first, the template's otherwise", () => {
    assert.deepEqual(homeLinesFor(h, { ...who, key: 'eva', personality: 'HARDWORKER' }, 'evening'), ['エヴァの夕方']);
    assert.deepEqual(homeLinesFor(h, { ...who, key: 'eva', personality: 'HARDWORKER' }, 'day'), times('HARDWORKERF').day);
  });
  it('the same slot gives the same line; the slots spread over the lines', () => {
    const a = homeLine(h, who, 'day', '2027-03-01', 'DAY');
    assert.equal(homeLine(h, who, 'day', '2027-03-01', 'DAY'), a);
    const seen = new Set(Array.from({ length: 30 }, (_, i) => homeLine(h, who, 'day', `2027-03-${String(i + 1).padStart(2, '0')}`, 'DAY')));
    assert.ok(seen.size > 1);
  });
});
