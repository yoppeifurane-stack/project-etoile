/**
 * One season of the league, headless (T1-26): rosters, the double round robin, the standings,
 * the playoffs (semifinals at the higher seed, the Étoile Bowl at a neutral site) and injuries
 * that keep players out of the following games.
 * @see docs/02_gdd.md §5, docs/09_roadmap.md T1-26
 */
import type { LoadedContent } from '@etoile/content';
import {
  hash64,
  simulateMatch,
  type MatchResult,
  type PlayerId,
  type TeamSnapshot,
} from '@etoile/engine';
import { leagueRoster } from './roster.ts';
import { chemistryAfterMatch, chemistryDecay, startingChemistry } from '../team/chemistry.ts';
import { doubleRoundRobin } from './schedule.ts';
import { playoffSeeds, standings, type GameResult, type StandingRow } from './standings.ts';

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

export interface SeasonResult {
  readonly rosters: ReadonlyMap<string, TeamSnapshot>;
  /** Regular season by week. */
  readonly weeks: readonly (readonly SeasonGame[])[];
  /** Every game in order, playoffs included. */
  readonly games: readonly SeasonGame[];
  readonly standings: readonly StandingRow[];
  readonly seeds: readonly string[];
  readonly semifinals: readonly SeasonGame[];
  readonly final: SeasonGame;
  readonly champion: string;
  readonly injuries: readonly SeasonInjury[];
  /** Chemistry by team at the end of the season (pairKey → 0–100). */
  readonly chemistry: ReadonlyMap<string, Readonly<Record<string, number>>>;
}

export interface SeasonSetup {
  readonly content: LoadedContent;
  readonly seed: bigint;
  /** Called after every game (progress output). */
  readonly onGame?: (game: SeasonGame) => void;
}

/** Plays a season. Every random part comes from `seed`. @see docs/02 §5 */
export function runSeason(setup: SeasonSetup): SeasonResult {
  const { content: c, seed } = setup;
  // Until the 32-team season (T2-21, ADR-004): the 8 main clubs, two divisions of four.
  const teams = c.league.teams.filter((t) => t.main);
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

  const play = (
    week: number,
    home: string,
    away: string,
    playoff: boolean,
    neutral: boolean,
  ): SeasonGame => {
    const match = simulateMatch({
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
    // This game's absences are served; new injuries start counting after it.
    for (const side of [home, away])
      for (const p of rosters.get(side)!.players) {
        const left = out.get(p.id);
        if (left !== undefined) out.set(p.id, left - 1);
      }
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

  const schedule = doubleRoundRobin(
    teams.map((t) => t.id),
    hash64(seed, 'schedule'),
  );
  const weeks = schedule.map((fixtures) =>
    fixtures.map((f) => play(f.week, f.home, f.away, false, false)),
  );
  const table = standings(teams, weeks.flat(), hash64(seed, 'standings'));
  const seeds = playoffSeeds(table);
  const [s1, s2, s3, s4] = seeds as [string, string, string, string];
  const semiWeek = schedule.length + 1;
  const semifinals = [play(semiWeek, s1, s4, true, false), play(semiWeek, s2, s3, true, false)];
  const [w1, w2] = semifinals.map((g) => g.winner!) as [string, string];
  // The better seed is listed at home in the final (a neutral site).
  const [fh, fa] = seeds.indexOf(w1) < seeds.indexOf(w2) ? [w1, w2] : [w2, w1];
  const final = play(semiWeek + 1, fh, fa, true, true);
  return {
    rosters,
    weeks,
    games,
    standings: table,
    seeds,
    semifinals,
    final,
    champion: final.winner!,
    injuries,
    chemistry,
  };
}
