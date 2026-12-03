/**
 * The playoff games of a round from the regular-season table and the playoff games played so far
 * (docs/02 §5.4; T4-01): wild card 2–7, 3–6, 4–5; re-seeded divisional round; conference finals;
 * the Étoile Bowl at a neutral site with the better seed (then the better record) listed at home.
 * The same rules as the headless season (`seasonSteps`).
 * @see docs/02_gdd.md §5.4
 */
import { nextRound, wildCardRound, type NflStandings } from '../league/nfl-standings.ts';

export interface PlayedPlayoffGame {
  readonly home: string;
  readonly away: string;
  readonly homeScore: number;
  readonly awayScore: number;
}

export interface PlayoffFixture {
  readonly home: string;
  readonly away: string;
  readonly neutral: boolean;
}

/** The losers of played playoff games (a playoff game cannot end tied). */
function losers(games: readonly PlayedPlayoffGame[]): Set<string> {
  return new Set(
    games.map((g) => {
      if (g.homeScore === g.awayScore) throw new Error(`tied playoff game ${g.home}–${g.away}`);
      return g.homeScore > g.awayScore ? g.away : g.home;
    }),
  );
}

/**
 * The games of playoff round `round` (1 = wild card … 4 = the Étoile Bowl), given the games of
 * the rounds before. @see docs/02 §5.4
 */
export function playoffFixtures(
  table: NflStandings,
  round: number,
  played: readonly PlayedPlayoffGame[],
): PlayoffFixture[] {
  const confs = [...table.seeds.keys()].sort();
  const out = losers(played);
  const alive = (k: string) => table.seeds.get(k)!.filter((t) => !out.has(t));
  if (round === 1)
    return confs.flatMap((k) =>
      wildCardRound(table.seeds.get(k)!).map((g) => ({ ...g, neutral: false })),
    );
  if (round === 2 || round === 3)
    return confs.flatMap((k) =>
      nextRound(table.seeds.get(k)!, alive(k)).map((g) => ({ ...g, neutral: false })),
    );
  if (round !== 4) throw new Error(`no playoff round ${round}`);
  const [a, b] = confs.map((k) => {
    const left = alive(k);
    if (left.length !== 1) throw new Error(`conference ${k} has ${left.length} clubs left`);
    return left[0]!;
  }) as [string, string];
  const row = (t: string) => table.rows.find((r) => r.team === t)!;
  const aFirst =
    row(a).seed! < row(b).seed! || (row(a).seed === row(b).seed && row(a).pct >= row(b).pct);
  const [home, away] = aFirst ? [a, b] : [b, a];
  return [{ home, away, neutral: true }];
}
