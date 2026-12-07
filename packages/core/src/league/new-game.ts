/**
 * A new game's league (docs/02 §4.2, ADR-004, T3-03): every club's generated roster (with the
 * players' profiles) and starting chemistry, and the user's club in its slot (Paris since ADR-020) with an
 * optional nickname. Since ADR-008 (T6-01) the user's club is a new expansion club: the club in
 * that slot through the generated decade leaves, and the user's roster comes from the expansion
 * draft, the main characters and undrafted rookies at the difficulty's starting TSI
 * (`buildExpansion`). Pure: the caller writes it (persistence `writeNewGame`).
 * @see docs/02_gdd.md §4.2, §4.3, §14
 */
import type { League, LeagueTeam, LoadedContent } from '@etoile/content';
import { hash64, type TeamSnapshot } from '@etoile/engine';
import { generateHistory } from '../history/generate.ts';
import { buildExpansion, historyLeague, type ExpansionResult } from './expansion.ts';
import type { PlayerProfile } from '../players/generate.ts';
import { startingChemistry } from '../team/chemistry.ts';
import { ovr } from '../players/ratings.ts';
import { leagueRosterWithProfiles } from './roster.ts';
import { initialPlaces, nflSchedule, scheduleLeague } from './nfl-schedule.ts';

export const DIFFICULTIES = ['ROOKIE', 'NORMAL', 'VETERAN', 'LEGEND'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];


export interface NewGameOptions {
  readonly content: LoadedContent;
  readonly masterSeed: bigint;
  readonly difficulty: Difficulty;
  /** The user's club's nickname (default: the provisional one in content, D-01). */
  readonly nickname?: string;
  /** The first season's year (the generated decade ends the year before; default 2027). */
  readonly firstYear?: number;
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
  /** The expansion club's start (T6-01): dispersal, picks, characters, starting TSI. */
  readonly expansion: ExpansionResult;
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
  const userTeam: LeagueTeam = {
    ...user,
    ...(nickname ? { nickname, name: `${user.city} ${nickname}` } : {}),
  };
  const league: League = {
    ...c.league,
    teams: c.league.teams.map((t) => (t.id === user.id ? userTeam : t)),
  };
  const rosterOf = (t: LeagueTeam) => {
    const r = leagueRosterWithProfiles(t, hash64(o.masterSeed, 'roster', t.id), c.positions, c);
    return { ...r, team: { ...r.team, chemistry: startingChemistry(r.team, c.balance) } };
  };
  const ai = new Map(league.teams.filter((t) => t.id !== user.id).map((t) => [t.id, rosterOf(t)] as const));
  // The departed club (ADR-008): the user's slot through the generated decade.
  const before = historyLeague(c.league, c);
  const departed = before.teams.find((t) => t.id === c.expansion.departed.id)!;
  const history = generateHistory({
    league: before,
    firstYear: o.firstYear ?? 2027,
    masterSeed: o.masterSeed,
    history: c.history,
    generation: c.generation,
  });
  const last = history.years[history.years.length - 1]!;
  const order = [...last.standings]
    .filter((r) => r.team !== departed.id)
    .sort((a, b) => a.wins - b.wins || a.pointsFor - a.pointsAgainst - (b.pointsFor - b.pointsAgainst) || (a.team < b.team ? -1 : 1))
    .map((r) => r.team);
  const expansion = buildExpansion({
    content: c,
    masterSeed: o.masterSeed,
    difficulty: o.difficulty,
    userTeam,
    userBase: rosterOf(userTeam).team,
    ai,
    departed: rosterOf(departed),
    order,
  });
  const rosters = new Map(
    [...expansion.rosters].map(([id, r]) => [id, { ...r, team: { ...r.team, chemistry: startingChemistry(r.team, c.balance) } }] as const),
  );
  placeRivals(rosters, c);
  const schedule = seasonFixtures(league, 0, initialPlaces(league), o.masterSeed);
  return { league, userTeam: user.id, rosters, schedule, expansion };
}

type Rosters = Map<string, { readonly team: TeamSnapshot; readonly profiles: ReadonlyMap<string, PlayerProfile> }>;

/**
 * The other clubs' unique characters (docs/02 §11.1, T6-08): each takes the place of her club's
 * best player at her position after the expansion draft, with that player's ratings and abilities
 * (the club's strength does not change) and her own name, age, birthplace and nature.
 * @see docs/02 §11.1
 */
function placeRivals(rosters: Rosters, c: LoadedContent): void {
  for (const ch of c.characters.filter((x) => x.role === 'RIVAL').sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const r = rosters.get(ch.team);
    if (!r) continue;
    const best = r.team.players
      .filter((p) => p.position === ch.position)
      .sort((a, b) => ovr(b, c.ratings) - ovr(a, c.ratings) || (a.id < b.id ? -1 : 1))[0];
    if (!best) continue;
    const profile = r.profiles.get(best.id)!;
    const profiles = new Map(r.profiles);
    profiles.set(best.id, {
      ...profile,
      firstName: ch.firstName,
      lastName: ch.lastName,
      age: ch.age,
      heightCm: ch.heightCm,
      region: ch.region,
      nativeLang: ch.nativeLang,
      growthType: ch.growthType,
      potential: ch.potential,
      personality: ch.personality,
    });
    const players = r.team.players.map((p) => (p.id === best.id ? { ...p, name: `${ch.firstName} ${ch.lastName}` } : p));
    rosters.set(ch.team, { team: { ...r.team, players }, profiles });
  }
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
