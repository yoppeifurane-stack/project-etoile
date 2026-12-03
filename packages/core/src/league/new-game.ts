/**
 * A new game's league (docs/02 §4.2, ADR-004, T3-03): every club's generated roster (with the
 * players' profiles) and starting chemistry, the user's club in the Las Vegas slot with its
 * starting strength set by the difficulty (docs/02 §14) and an optional nickname. Pure: the
 * caller writes it (persistence `writeNewGame`).
 * @see docs/02_gdd.md §4.2, §14
 */
import type { League, LeagueTeam, LoadedContent } from '@etoile/content';
import { hash64, type TeamSnapshot } from '@etoile/engine';
import type { PlayerProfile } from '../players/generate.ts';
import { startingChemistry } from '../team/chemistry.ts';
import { leagueRosterWithProfiles } from './roster.ts';
import { initialPlaces, nflSchedule, scheduleLeague } from './nfl-schedule.ts';

export const DIFFICULTIES = ['ROOKIE', 'NORMAL', 'VETERAN', 'LEGEND'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/**
 * The user's club's starting strength by difficulty (docs/02 §14: 強化 / 標準 / 標準 / 弱化), as
 * points on the roster level (judgement, T3-03: ±3, about the gap between a mid club and the
 * strongest).
 */
export const USER_LEVEL_SHIFT: Readonly<Record<Difficulty, number>> = {
  ROOKIE: 3,
  NORMAL: 0,
  VETERAN: 0,
  LEGEND: -3,
};

export interface NewGameOptions {
  readonly content: LoadedContent;
  readonly masterSeed: bigint;
  readonly difficulty: Difficulty;
  /** The user's club's nickname (default: the provisional one in content, D-01). */
  readonly nickname?: string;
}

export interface NewGameLeague {
  /** The league with the user's club renamed and its level shifted. */
  readonly league: League;
  /** The user's club id. */
  readonly userTeam: string;
  readonly rosters: ReadonlyMap<
    string,
    { readonly team: TeamSnapshot; readonly profiles: ReadonlyMap<string, PlayerProfile> }
  >;
  /** The first regular season (T3-04): 17 games per club in 18 weeks, each with its seed. */
  readonly schedule: readonly {
    readonly week: number;
    readonly home: string;
    readonly away: string;
    readonly seed: bigint;
  }[];
}

/** A nickname the player may give (1–24 characters, letters, digits, spaces and . ' -). */
export function validNickname(name: string): boolean {
  return /^[\p{L}\p{N}][\p{L}\p{N} .'-]{0,23}$/u.test(name.trim());
}

/** The league of a new game. @see docs/02 §4.2 */
export function newGameLeague(o: NewGameOptions): NewGameLeague {
  const c = o.content;
  const user = c.league.teams.find((t) => t.user);
  if (!user) throw new Error('the league has no user club');
  const nickname = o.nickname?.trim();
  if (nickname !== undefined && !validNickname(nickname))
    throw new Error(`not a valid nickname: ${o.nickname}`);
  const shift = USER_LEVEL_SHIFT[o.difficulty];
  const userTeam: LeagueTeam = {
    ...user,
    ...(nickname ? { nickname, name: `${user.city} ${nickname}` } : {}),
    roster: { ...user.roster, level: user.roster.level + shift },
  };
  const league: League = {
    ...c.league,
    teams: c.league.teams.map((t) => (t.id === user.id ? userTeam : t)),
  };
  const rosters = new Map(
    league.teams.map((t) => {
      const r = leagueRosterWithProfiles(t, hash64(o.masterSeed, 'roster', t.id), c.positions, c);
      return [
        t.id,
        { ...r, team: { ...r.team, chemistry: startingChemistry(r.team, c.balance) } },
      ] as const;
    }),
  );
  const schedule = seasonFixtures(league, 0, initialPlaces(league), o.masterSeed);
  return { league, userTeam: user.id, rosters, schedule };
}

/**
 * A season's 272 games with their seeds (docs/02 §5.2). Season 0 makes the same draws as a
 * headless season (core `seasonSteps`); later seasons add the season number to the keys (T4-01).
 * @see docs/02 §5.2
 */
export function seasonFixtures(
  league: League,
  season: number,
  place: ReadonlyMap<string, number>,
  masterSeed: bigint,
): NewGameLeague['schedule'] {
  const key = season === 0 ? [] : [season];
  return nflSchedule({
    league: scheduleLeague(league),
    year: season,
    place,
    seed: hash64(masterSeed, 'schedule', ...key),
  }).weeks.flatMap((games, w) =>
    games.map((g) => ({
      week: w + 1,
      home: g.home,
      away: g.away,
      seed: hash64(masterSeed, 'game', ...key, w + 1, g.home, g.away),
    })),
  );
}
