/**
 * The 32-team schedule (ADR-004, T2-19): 17 games by the NFL formula — the division (6), a
 * division of the same conference on a 3-year rotation (4), a division of the other conference
 * on a 4-year rotation (4), the same-place teams of the other two divisions of the conference
 * (2) and the same-place team of one more division of the other conference (1) — and their weeks:
 * 18 weeks, one bye in W6–W14 (at most 4 teams a week), two meetings of a pair at least 3 weeks
 * apart, the last week all division games.
 * @see docs/02_gdd.md §5.2, docs/adr/ADR-004-32-team-league.md
 */
import type { League } from '@etoile/content';
import { createRng, type Rng } from '@etoile/engine';
import type { Fixture } from './schedule.ts';

/** What kind of game a fixture is (the formula of docs/02 §5.2). */
export type MatchupKind =
  'DIVISION' | 'CONF_ROTATION' | 'INTER_ROTATION' | 'CONF_PLACE' | 'INTER_PLACE';

export interface Matchup {
  readonly home: string;
  readonly away: string;
  readonly kind: MatchupKind;
}

export interface ScheduledGame extends Fixture {
  readonly kind: MatchupKind;
}

/** The league as the schedule sees it: conferences of 4 divisions of 4 team ids. */
export interface ScheduleLeague {
  readonly conferences: readonly { readonly divisions: readonly (readonly string[])[] }[];
}

export interface ScheduleInput {
  readonly league: ScheduleLeague;
  /** Seasons since the league was founded (0, 1, …): picks the rotations. */
  readonly year: number;
  /** Each team's place in its division last season, 1–4 (all teams). */
  readonly place: ReadonlyMap<string, number>;
  readonly seed: bigint;
}

export interface Schedule {
  /** 18 weeks of games (bye weeks have fewer). */
  readonly weeks: readonly (readonly ScheduledGame[])[];
  /** The week (1-based) of each team's bye. */
  readonly bye: ReadonlyMap<string, number>;
}

export const SCHEDULE = {
  weeks: 18,
  games: 17,
  byeFirst: 6,
  byeLast: 14,
  byeMax: 4,
  rematchGap: 3,
} as const;

/** Division teams in last season's order (place 1 first). */
function byPlace(div: readonly string[], place: ReadonlyMap<string, number>): string[] {
  return [...div].sort((a, b) => (place.get(a) ?? 9) - (place.get(b) ?? 9) || (a < b ? -1 : 1));
}

/**
 * The 272 matchups of a season. Home and away: division games once each way; the rotations 2–2
 * by a checkerboard on the places (flipped every other year); the conference same-place games
 * around a cycle (1–1); the inter-conference same-place game at the home of conference 0 in even
 * years. @see docs/02 §5.2
 */
export function seasonMatchups(input: Omit<ScheduleInput, 'seed'>): Matchup[] {
  const { league, year, place } = input;
  const [A, B] = league.conferences;
  if (!A || !B || league.conferences.length !== 2) throw new Error('needs two conferences');
  const out: Matchup[] = [];
  const flip = year % 2 === 1;
  const add = (home: string, away: string, kind: MatchupKind) => out.push({ home, away, kind });
  /** All four of `a` against all four of `b`, 2 home and 2 away each. */
  const fourByFour = (a: readonly string[], b: readonly string[], kind: MatchupKind) => {
    const pa = byPlace(a, place);
    const pb = byPlace(b, place);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const aHome = ((i + j) % 2 === 0) !== flip;
        if (aHome) add(pa[i]!, pb[j]!, kind);
        else add(pb[j]!, pa[i]!, kind);
      }
  };
  for (const conf of league.conferences) {
    const divs = conf.divisions;
    if (divs.length !== 4 || divs.some((d) => d.length !== 4))
      throw new Error('needs 4 divisions of 4 teams');
    // Division: each pair twice, once at each home.
    for (const d of divs)
      for (let i = 0; i < 4; i++)
        for (let j = i + 1; j < 4; j++) {
          add(d[i]!, d[j]!, 'DIVISION');
          add(d[j]!, d[i]!, 'DIVISION');
        }
    // Same conference, 3-year rotation: (0,1)(2,3) → (0,2)(1,3) → (0,3)(1,2).
    const pairings = [
      [
        [0, 1],
        [2, 3],
      ],
      [
        [0, 2],
        [1, 3],
      ],
      [
        [0, 3],
        [1, 2],
      ],
    ] as const;
    const rot = pairings[year % 3]!;
    for (const [x, y] of rot) fourByFour(divs[x]!, divs[y]!, 'CONF_ROTATION');
    // Same place against the other two divisions: a cycle x → u → y → v → x of home teams.
    const [[x, y], [u, v]] = rot;
    const cycle = [x, u, y, v];
    for (let k = 0; k < 4; k++) {
      const h = byPlace(divs[cycle[k]!]!, place);
      const a = byPlace(divs[cycle[(k + 1) % 4]!]!, place);
      for (let p = 0; p < 4; p++)
        if (flip) add(a[p]!, h[p]!, 'CONF_PLACE');
        else add(h[p]!, a[p]!, 'CONF_PLACE');
    }
  }
  // Other conference: division k of A against division (k + year) % 4 of B (4 games), and the
  // same-place game against division (k + year + 2) % 4 (1 game).
  for (let k = 0; k < 4; k++) {
    fourByFour(A.divisions[k]!, B.divisions[(k + year) % 4]!, 'INTER_ROTATION');
    const a = byPlace(A.divisions[k]!, place);
    const b = byPlace(B.divisions[(k + year + 2) % 4]!, place);
    for (let p = 0; p < 4; p++)
      if (year % 2 === 0) add(a[p]!, b[p]!, 'INTER_PLACE');
      else add(b[p]!, a[p]!, 'INTER_PLACE');
  }
  return out;
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const pairKey = (m: { home: string; away: string }) =>
  m.home < m.away ? `${m.home}|${m.away}` : `${m.away}|${m.home}`;

/** Byes: W6–W14, at most `byeMax` teams a week, an even number each week. */
function assignByes(teams: readonly string[], rng: Rng): Map<string, number> {
  const S = SCHEDULE;
  const weeks: number[] = [];
  for (let w = S.byeFirst; w <= S.byeLast; w++) weeks.push(w);
  // 32 byes over 9 weeks in twos: each week gets 2 or 4.
  const counts = new Map(weeks.map((w) => [w, 2]));
  let left = teams.length - 2 * weeks.length;
  for (const w of shuffle(weeks, rng)) {
    if (left <= 0) break;
    counts.set(w, S.byeMax);
    left -= S.byeMax - 2;
  }
  const order = shuffle(teams, rng);
  const bye = new Map<string, number>();
  let i = 0;
  for (const w of weeks) for (let k = 0; k < counts.get(w)!; k++) bye.set(order[i++]!, w);
  return bye;
}

/**
 * One week's games: a perfect matching of the teams that play, from the games still open, by a
 * depth-first search (the team with the fewest choices first, choices in random order).
 */
function matchWeek(
  teams: readonly string[],
  open: readonly Matchup[],
  allowed: (m: Matchup) => boolean,
  rng: Rng,
  budget: { left: number },
): Matchup[] | null {
  const byTeam = new Map<string, Matchup[]>(teams.map((t) => [t, []]));
  for (const m of shuffle(open, rng)) {
    if (!allowed(m) || !byTeam.has(m.home) || !byTeam.has(m.away)) continue;
    byTeam.get(m.home)!.push(m);
    byTeam.get(m.away)!.push(m);
  }
  const free = new Set(teams);
  const chosen: Matchup[] = [];
  const used = new Set<Matchup>();
  const search = (): boolean => {
    if (free.size === 0) return true;
    if (--budget.left < 0) return false;
    let best: string | null = null;
    let options: Matchup[] = [];
    for (const t of [...free].sort()) {
      const o = byTeam.get(t)!.filter((m) => !used.has(m) && free.has(m.home) && free.has(m.away));
      if (best === null || o.length < options.length) [best, options] = [t, o];
      if (o.length === 0) return false;
    }
    // Two meetings of a pair are the same choice for the week: try each pair once.
    const seen = new Set<string>();
    for (const m of options) {
      const k = pairKey(m);
      if (seen.has(k)) continue;
      seen.add(k);
      used.add(m);
      free.delete(m.home);
      free.delete(m.away);
      chosen.push(m);
      if (search()) return true;
      chosen.pop();
      free.add(m.home);
      free.add(m.away);
      used.delete(m);
    }
    return false;
  };
  return search() ? chosen : null;
}

/**
 * Fresh draws before giving up. One draw succeeds about 2% of the time (median 35 draws, about
 * 3 ms each), so 200 failed for about 1% of seeds (a new game could not start, T3-09b); 2,000 leave
 * about 10⁻¹⁷. Seeds that found a schedule before find the same one (the draws are the same).
 */
const MAX_ATTEMPTS = 2000;

/**
 * The season's schedule: the matchups, the byes, then the weeks — the last week first (division
 * games only), then W1–W17 — each a matching of the playing teams; on a dead end everything
 * starts again from the next draw of the same seed. @see docs/02 §5.2
 */
export function nflSchedule(input: ScheduleInput): Schedule {
  const S = SCHEDULE;
  const matchups = seasonMatchups(input);
  const teams = [...new Set(input.league.conferences.flatMap((c) => c.divisions.flat()))].sort();
  const rng = createRng(input.seed, 'nfl-schedule');
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const bye = assignByes(teams, rng);
    let open = [...matchups];
    const weekOf = new Map<Matchup, number>();
    /** Week of the first meeting of each pair already placed. */
    const met = new Map<string, number[]>();
    const place = (w: number, games: Matchup[]) => {
      const set = new Set(games);
      open = open.filter((m) => !set.has(m));
      for (const g of games) {
        weekOf.set(g, w);
        met.set(pairKey(g), [...(met.get(pairKey(g)) ?? []), w]);
      }
    };
    const budget = { left: 200_000 };
    const last = matchWeek(teams, open, (m) => m.kind === 'DIVISION', rng, budget);
    if (!last) continue;
    place(S.weeks, last);
    let ok = true;
    for (const w of shuffle(
      Array.from({ length: S.weeks - 1 }, (_, i) => i + 1),
      rng,
    )) {
      const playing = teams.filter((t) => bye.get(t) !== w);
      const games = matchWeek(
        playing,
        open,
        (m) => (met.get(pairKey(m)) ?? []).every((x) => Math.abs(x - w) >= S.rematchGap),
        rng,
        budget,
      );
      if (!games) {
        ok = false;
        break;
      }
      place(w, games);
    }
    if (!ok || open.length > 0) continue;
    const weeks: ScheduledGame[][] = Array.from({ length: S.weeks }, () => []);
    for (const m of matchups) {
      const w = weekOf.get(m)!;
      weeks[w - 1]!.push({ week: w, home: m.home, away: m.away, kind: m.kind });
    }
    for (const w of weeks) w.sort((a, b) => (a.home < b.home ? -1 : a.home > b.home ? 1 : 0));
    return { weeks, bye };
  }
  throw new Error(`no schedule found (${MAX_ATTEMPTS} attempts)`);
}

/** The schedule's view of the league content: team ids by division, conference by conference. */
export function scheduleLeague(league: League): ScheduleLeague {
  return {
    conferences: league.conferences.map((c) => ({
      divisions: c.divisions.map((d) =>
        league.teams
          .filter((t) => t.division === d.id)
          .map((t) => t.id)
          .sort(),
      ),
    })),
  };
}

/**
 * Places for the first season (no history yet): by roster level within the division, ties by id.
 * @see docs/02 §5.2
 */
export function initialPlaces(league: League): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of league.conferences)
    for (const d of c.divisions)
      league.teams
        .filter((t) => t.division === d.id)
        .sort((a, b) => b.roster.level - a.roster.level || (a.id < b.id ? -1 : 1))
        .forEach((t, i) => out.set(t.id, i + 1));
  return out;
}
