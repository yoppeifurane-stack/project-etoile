/** T21-03 (docs/02 §17.5): the home's recent pictures turn round, fewest shows first. */
import { describe, expect, it } from 'vitest';
import { countShow, recentPicture, type RecentPicture, type ShowLog } from './recent.ts';
import { homeBackground } from './background.ts';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const at = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString();
const pic = (hash: string, daysAgo: number): RecentPicture => ({ hash, url: `${hash}.png`, at: at(daysAgo) });
const rule = { days: 7, shows: 3 };

describe('home recent pictures (T21-03)', () => {
  it('takes only pictures from the last days, the newest first', () => {
    const items = [pic('old', 9), pic('a', 3), pic('b', 1)];
    expect(recentPicture(items, NOW, {}, 'd1', rule)?.hash).toBe('b');
    expect(recentPicture([pic('old', 9)], NOW, {}, 'd1', rule)).toBeUndefined();
  });

  it('turns round: the one shown least goes up, and stops after its shows', () => {
    const items = [pic('a', 3), pic('b', 1)];
    let log: ShowLog = {};
    const days: string[] = [];
    for (let d = 1; d <= 7; d++) {
      const day = `d${d}`;
      const p = recentPicture(items, NOW, log, day, rule);
      days.push(p?.hash ?? '-');
      if (p) log = countShow(log, p.hash, day);
    }
    expect(days).toEqual(['b', 'a', 'b', 'a', 'b', 'a', '-']);
  });

  it('keeps the same picture all day (counted once)', () => {
    const items = [pic('a', 3), pic('b', 1)];
    const log = countShow({}, 'a', 'd1');
    expect(countShow(log, 'a', 'd1')).toBe(log);
    expect(recentPicture(items, NOW, log, 'd1', rule)?.hash).toBe('a');
  });

  it('comes after the collab art and before the character', () => {
    const recent = { hash: 'r', url: 'r.png' };
    const character = { name: 'X', portrait: { seed: 1, appearance: {} }, art: undefined, jersey: 1 } as never;
    expect(homeBackground({ character, recent }).kind).toBe('recent');
    const fav = { requestId: 1, hash: 'c', url: 'c.png', partner: 'p', guest: 'g' };
    expect(homeBackground({ character, recent, collab: { favorite: fav } }).kind).toBe('collab');
    expect(homeBackground({ character }).kind).toBe('character');
  });
});
