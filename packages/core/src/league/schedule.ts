/**
 * The regular-season schedule: a double round robin by the circle method. The first half is
 * every pair once; the second half is the first with home and away swapped, in an order shuffled
 * by the seed so that no pair meets in back-to-back weeks.
 * @see docs/02_gdd.md §5.2
 */
import { createRng, type Rng } from '@etoile/engine';

export interface Fixture {
  /** 1-based week. */
  readonly week: number;
  readonly home: string;
  readonly away: string;
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const pair = (f: { home: string; away: string }) => [f.home, f.away].sort().join('-');

/**
 * Weeks of fixtures for an even number of teams: (n − 1) × 2 weeks of n / 2 games.
 * @see docs/02 §5.2
 */
export function doubleRoundRobin(teams: readonly string[], seed: bigint): Fixture[][] {
  if (teams.length % 2 !== 0) throw new Error('a round robin needs an even number of teams');
  const rng = createRng(seed, 'schedule');
  const order = shuffle(teams, rng);
  const n = order.length;
  const fixed = order[0]!;
  let rest = order.slice(1);
  const first: { home: string; away: string }[][] = [];
  for (let r = 0; r < n - 1; r++) {
    const circle = [fixed, ...rest];
    const games: { home: string; away: string }[] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = circle[i]!;
      const b = circle[n - 1 - i]!;
      // Alternate home and away by round so each team is at home about half the time.
      const swap = i === 0 ? r % 2 === 1 : (r + i) % 2 === 1;
      games.push(swap ? { home: b, away: a } : { home: a, away: b });
    }
    first.push(games);
    rest = [rest[rest.length - 1]!, ...rest.slice(0, -1)];
  }
  const reversed = first.map((w) => w.map((g) => ({ home: g.away, away: g.home })));
  // Shuffle the second half until its first week shares no pair with the last week of the first.
  const last = new Set(first[first.length - 1]!.map(pair));
  let second = shuffle(reversed, rng);
  for (let tries = 0; second[0]!.some((g) => last.has(pair(g))) && tries < 100; tries++)
    second = shuffle(reversed, rng);
  return [...first, ...second].map((games, w) => games.map((g) => ({ week: w + 1, ...g })));
}
