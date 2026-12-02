/**
 * One season of the league, headless (T1-26; 32 clubs from T2-21): rosters, the NFL-formula
 * schedule of 17 games in 18 weeks, the standings with the NFL tiebreakers, the playoffs (7 clubs
 * per conference: wild card, divisional, conference championship, the Étoile Bowl at a neutral
 * site) and injuries that keep players out for weeks.
 * @see docs/02_gdd.md §5, docs/adr/ADR-004-32-team-league.md, docs/09_roadmap.md T1-26, T2-21
 */
import { conferenceOf, type LoadedContent } from '@etoile/content';
import {
  hash64,
  simulateMatch,
  type MatchResult,
  type MatchSetup,
  type PlayerId,
  type TeamSnapshot,
} from '@etoile/engine';
import { leagueRoster } from './roster.ts';
import { chemistryAfterMatch, chemistryDecay, startingChemistry } from '../team/chemistry.ts';
import { initialPlaces, nflSchedule, scheduleLeague } from './nfl-schedule.ts';
import { nextRound, nflStandings, wildCardRound, type NflStandingRow } from './nfl-standings.ts';
import type { GameResult } from './standings.ts';

export interface SeasonGame extends GameResult {
  readonly winner: string | null;
  readonly playoff: boolean;
  readonly neutral: boolean;
  /** Everybody who took a snap or a kick for either team. */
  readonly lineup: readonly PlayerId[];
  readonly match: MatchResult;
}

export interface SeasonInjury {
  /** The week of the game the player was hurt in. */
  readonly week: number;
  readonly team: string;
  readonly playerId: PlayerId;
  /** Games missed after this one (99 = the rest of the season). */
  readonly weeks: number;
}

/** The playoff rounds (docs/02 §5.4). */
export const PLAYOFF_ROUNDS = ['WILD_CARD', 'DIVISIONAL', 'CONFERENCE', 'BOWL'] as const;
export type PlayoffRound = (typeof PLAYOFF_ROUNDS)[number];

export interface SeasonResult {
  readonly rosters: ReadonlyMap<string, TeamSnapshot>;
  /** Regular season by week (18 weeks; bye weeks have fewer games). */
  readonly weeks: readonly (readonly SeasonGame[])[];
  /** The week (1-based) of each club's bye. */
  readonly byes: ReadonlyMap<string, number>;
  /** Every game in order, playoffs included. */
  readonly games: readonly SeasonGame[];
  /** Conference by conference, division by division (places 1–4). */
  readonly standings: readonly NflStandingRow[];
  /** Seeds 1–7 by conference id. */
  readonly seeds: ReadonlyMap<string, readonly string[]>;
  readonly playoffs: readonly {
    readonly round: PlayoffRound;
    readonly games: readonly SeasonGame[];
  }[];
  readonly final: SeasonGame;
  readonly champion: string;
  readonly injuries: readonly SeasonInjury[];
  /** Chemistry by team at the end of the season (pairKey → 0–100). */
  readonly chemistry: ReadonlyMap<string, Readonly<Record<string, number>>>;
}

export interface SeasonSetup {
  readonly content: LoadedContent;
  readonly seed: bigint;
  /** Seasons since the league was founded: picks the schedule's rotations (default 0). */
  readonly year?: number;
  /** Called after every game (progress output). */
  readonly onGame?: (game: SeasonGame) => void;
  /** The match simulation (default the engine's; tests may pass a stand-in). */
  readonly simulate?: (setup: MatchSetup) => MatchResult;
}

/** Plays a season. Every random part comes from `seed`. @see docs/02 §5 */
export function runSeason(setup: SeasonSetup): SeasonResult {
  const simulate = setup.simulate ?? simulateMatch;
  const steps = seasonSteps(setup);
  let r = steps.next();
  while (!r.done) r = steps.next(r.value.map(simulate));
  return r.value;
}

/**
 * The same season with the matches of each week played by `simulateMany` (T2-17: a pool of
 * workers can play them at once). Each club plays once a week, so the result is the same as
 * `runSeason`'s. @see docs/07 §10
 */
export async function runSeasonAsync(
  setup: Omit<SeasonSetup, 'simulate'> & {
    readonly simulateMany: (setups: readonly MatchSetup[]) => Promise<readonly MatchResult[]>;
  },
): Promise<SeasonResult> {
  const steps = seasonSteps(setup);
  let r = steps.next();
  while (!r.done) r = steps.next(await setup.simulateMany(r.value));
  return r.value;
}

/**
 * The season as steps: each step hands out the match setups of one week (or playoff round) and
 * takes back their results, in the same order. @see docs/02 §5
 */
export function* seasonSteps(
  setup: Omit<SeasonSetup, 'simulate'>,
): Generator<MatchSetup[], SeasonResult, readonly MatchResult[]> {
  const { content: c, seed } = setup;
  const teams = c.league.teams;
  const rosters = new Map(
    teams.map((t) => [t.id, leagueRoster(t, hash64(seed, 'roster', t.id), c.positions, c)]),
  );
  /** Chemistry by team (docs/04 §11, T2-09): new teammates at chemistry.initial. */
  const chemistry = new Map(
    [...rosters].map(
      ([id, r]) => [id, startingChemistry(r, c.balance)] as [string, Record<string, number>],
    ),
  );
  /** Games still to miss, by player. */
  const out = new Map<PlayerId, number>();
  const injuries: SeasonInjury[] = [];
  const games: SeasonGame[] = [];

  /** The roster without the players who are out (the engine fills empty depth by fit). */
  const available = (id: string): TeamSnapshot => {
    const t = rosters.get(id)!;
    const missing = (p: PlayerId) => (out.get(p) ?? 0) > 0;
    return {
      ...t,
      chemistry: chemistry.get(id)!,
      players: t.players.filter((p) => !missing(p.id)),
      depth: Object.fromEntries(
        Object.entries(t.depth).map(([slot, ids]) => [slot, ids.filter((p) => !missing(p))]),
      ),
    };
  };

  const matchSetup = (
    week: number,
    home: string,
    away: string,
    playoff: boolean,
    neutral: boolean,
  ): MatchSetup => ({
    seed: hash64(seed, 'game', week, home, away),
    rules: c.rules,
    balance: c.balance,
    commentary: c.commentary,
    content: c.pack,
    epTable: c.epTable,
    abilityDefs: c.abilities,
    home: available(home),
    away: available(away),
    options: { playoff, ...(neutral ? { neutralSite: true } : {}) },
  });

  /** A played game: chemistry, injuries and the record. */
  const played = (
    week: number,
    home: string,
    away: string,
    playoff: boolean,
    neutral: boolean,
    match: MatchResult,
  ): SeasonGame => {
    // Chemistry grows with the snaps played together; pairs apart decay (one game a week).
    for (const side of [home, away]) {
      const { values, together } = chemistryAfterMatch(
        rosters.get(side)!,
        chemistry.get(side)!,
        match,
        c.balance,
      );
      chemistry.set(side, chemistryDecay(values, together, c.balance));
    }
    for (const i of match.injuries) {
      const team = i.playerId.startsWith(`${home}-`) ? home : away;
      injuries.push({ week, team, playerId: i.playerId, weeks: i.weeks });
      if (i.weeks > 0) out.set(i.playerId, i.weeks);
    }
    const lineup = [...new Set(match.plays.flatMap((p) => p.participants ?? []))];
    const { home: hs, away: as } = match.finalScore;
    const game: SeasonGame = {
      week,
      home,
      away,
      homeScore: hs,
      awayScore: as,
      winner: hs > as ? home : as > hs ? away : null,
      playoff,
      neutral,
      lineup,
      match,
    };
    games.push(game);
    setup.onGame?.(game);
    return game;
  };

  /** A week has passed for every club (byes too): absences are served (docs/02 §5.6). */
  const weekPassed = (except: ReadonlySet<PlayerId> = new Set()) => {
    for (const [p, left] of out) if (!except.has(p)) out.set(p, left - 1);
  };
  /**
   * A week's games: every setup first (each club plays once a week, so no game changes another's
   * rosters), then the results in fixture order; injuries in them start counting after the week.
   */
  function* playWeek(
    week: number,
    fixtures: readonly { home: string; away: string }[],
    playoff: boolean,
    neutral = false,
  ): Generator<MatchSetup[], SeasonGame[], readonly MatchResult[]> {
    const setups = fixtures.map((f) => matchSetup(week, f.home, f.away, playoff, neutral));
    const results = yield setups;
    const n0 = injuries.length;
    const out = fixtures.map((f, k) => played(week, f.home, f.away, playoff, neutral, results[k]!));
    weekPassed(new Set(injuries.slice(n0).map((i) => i.playerId)));
    return out;
  }

  const schedule = nflSchedule({
    league: scheduleLeague(c.league),
    year: setup.year ?? 0,
    place: initialPlaces(c.league),
    seed: hash64(seed, 'schedule'),
  });
  const weeks: SeasonGame[][] = [];
  for (const [w, fixtures] of schedule.weeks.entries())
    weeks.push(yield* playWeek(w + 1, fixtures, false));
  const table = nflStandings(
    teams.map((t) => ({
      id: t.id,
      division: t.division,
      conference: conferenceOf(c.league, t.division),
    })),
    weeks.flat(),
    hash64(seed, 'standings'),
  );
  const seeds = table.seeds;
  const confs = [...seeds.keys()];
  let week = schedule.weeks.length;
  const playoffs: { round: PlayoffRound; games: SeasonGame[] }[] = [];
  const alive = new Map(confs.map((k) => [k, [...seeds.get(k)!]]));
  function* playRound(
    round: PlayoffRound,
    fixtures: { home: string; away: string }[],
  ): Generator<MatchSetup[], void, readonly MatchResult[]> {
    const games = yield* playWeek(++week, fixtures, true);
    playoffs.push({ round, games });
    for (const g of games)
      for (const [k, list] of alive)
        alive.set(
          k,
          list.filter((t) => t !== (g.winner === g.home ? g.away : g.home)),
        );
  }
  yield* playRound(
    'WILD_CARD',
    confs.flatMap((k) => wildCardRound(seeds.get(k)!)),
  );
  yield* playRound(
    'DIVISIONAL',
    confs.flatMap((k) => nextRound(seeds.get(k)!, alive.get(k)!)),
  );
  yield* playRound(
    'CONFERENCE',
    confs.flatMap((k) => nextRound(seeds.get(k)!, alive.get(k)!)),
  );
  // The Étoile Bowl at a neutral site: the better seed (then the better record) listed at home.
  const [a, b] = confs.map((k) => alive.get(k)![0]!) as [string, string];
  const seedOf = (t: string) => table.rows.find((r) => r.team === t)!;
  const aFirst =
    seedOf(a).seed! < seedOf(b).seed! ||
    (seedOf(a).seed === seedOf(b).seed && seedOf(a).pct >= seedOf(b).pct);
  const [fh, fa] = aFirst ? [a, b] : [b, a];
  const final = (yield* playWeek(++week, [{ home: fh, away: fa }], true, true))[0]!;
  playoffs.push({ round: 'BOWL', games: [final] });
  return {
    rosters,
    weeks,
    byes: schedule.bye,
    games,
    standings: table.rows,
    seeds,
    playoffs,
    final,
    champion: final.winner!,
    injuries,
    chemistry,
  };
}
