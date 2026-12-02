/**
 * The 32-team standings (ADR-004, T2-20): division places and conference seeds by the NFL
 * tiebreakers — when a step splits a tied group without leaving one club on top, the clubs still
 * tied start again from the first step — and the 14-team playoff bracket (7 per conference, the
 * first seed's bye, re-seeding in the divisional round, the Étoile Bowl at a neutral site).
 * @see docs/02_gdd.md §5.3–5.4, docs/adr/ADR-004-32-team-league.md
 */
import { hash64 } from '@etoile/engine';
import type { GameResult } from './standings.ts';

export interface LeagueTeamRef {
  readonly id: string;
  readonly division: string;
  readonly conference: string;
}

interface Tally {
  w: number;
  l: number;
  t: number;
}
const pctOf = (x: Tally) => (x.w + x.l + x.t === 0 ? 0 : (x.w + 0.5 * x.t) / (x.w + x.l + x.t));
const add = (x: Tally, o: 'W' | 'L' | 'T') => {
  if (o === 'W') x.w++;
  else if (o === 'L') x.l++;
  else x.t++;
};

function outcome(g: GameResult, team: string): 'W' | 'L' | 'T' {
  const mine = g.home === team ? g.homeScore : g.awayScore;
  const theirs = g.home === team ? g.awayScore : g.homeScore;
  return mine > theirs ? 'W' : mine < theirs ? 'L' : 'T';
}
const opponent = (g: GameResult, team: string) => (g.home === team ? g.away : g.home);
const net = (g: GameResult, team: string) =>
  g.home === team ? g.homeScore - g.awayScore : g.awayScore - g.homeScore;

export interface NflStandingRow {
  readonly team: string;
  readonly division: string;
  readonly conference: string;
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
  /** Ties count half a win. */
  readonly pct: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
  /** Place in the division, 1–4. */
  readonly divisionPlace: number;
  /** Playoff seed in the conference, 1–7 (none: out). */
  readonly seed?: number;
}

export interface NflStandings {
  /** Conference by conference, division by division, in division order. */
  readonly rows: readonly NflStandingRow[];
  /** Seeds 1–7 by conference id. */
  readonly seeds: ReadonlyMap<string, readonly string[]>;
}

/** A tiebreaking step: a value per club, higher is better (null: the step does not apply). */
type Step = (group: readonly string[]) => Map<string, number> | null;

/**
 * Standings and seeds of a regular season. Division tiebreakers: head-to-head → division record
 * → common games → conference record → strength of victory → strength of schedule → conference
 * point difference → point difference → a draw by the seed. Wild-card tiebreakers: first one
 * club per division (by the division steps), then head-to-head (a sweep only, with 3+ clubs) →
 * conference record → common games (4 or more) → strength of victory → strength of schedule →
 * conference point difference → point difference → the draw. @see docs/02 §5.3–5.4
 */
export function nflStandings(
  teams: readonly LeagueTeamRef[],
  results: readonly GameResult[],
  seed: bigint,
): NflStandings {
  const info = new Map(teams.map((t) => [t.id, t]));
  const games = new Map<string, GameResult[]>(teams.map((t) => [t.id, []]));
  for (const g of results) {
    games.get(g.home)?.push(g);
    games.get(g.away)?.push(g);
  }
  const record = (team: string, f: (g: GameResult) => boolean = () => true): Tally => {
    const x: Tally = { w: 0, l: 0, t: 0 };
    for (const g of games.get(team)!) if (f(g)) add(x, outcome(g, team));
    return x;
  };
  const overall = new Map(teams.map((t) => [t.id, pctOf(record(t.id))]));
  const sameDiv = (a: string, b: string) => info.get(a)!.division === info.get(b)!.division;
  const sameConf = (a: string, b: string) => info.get(a)!.conference === info.get(b)!.conference;
  const lottery = new Map(teams.map((t) => [t.id, hash64(seed, 'lottery', t.id)]));
  const ord = (a: string, b: string) => (lottery.get(a)! < lottery.get(b)! ? -1 : 1);

  /** Combined record of the opponents in the games `f` picks (each game counted). */
  const strength = (team: string, f: (g: GameResult) => boolean) => {
    let won = 0;
    let n = 0;
    for (const g of games.get(team)!)
      if (f(g)) {
        const o = record(opponent(g, team));
        won += o.w + 0.5 * o.t;
        n += o.w + o.l + o.t;
      }
    return n === 0 ? 0 : won / n;
  };
  const common = (group: readonly string[]) => {
    const opps = group.map((t) => new Set(games.get(t)!.map((g) => opponent(g, t))));
    return [...opps[0]!].filter((o) => !group.includes(o) && opps.every((s) => s.has(o)));
  };

  const h2h: Step = (group) =>
    new Map(group.map((t) => [t, pctOf(record(t, (g) => group.includes(opponent(g, t))))]));
  /** Wild card: head-to-head only between two clubs, or a sweep (won or lost every pairing). */
  const h2hWildcard: Step = (group) => {
    if (group.length === 2) return h2h(group);
    const met = (a: string, b: string) => games.get(a)!.some((g) => opponent(g, a) === b);
    if (!group.every((a) => group.every((b) => a === b || met(a, b)))) return null;
    const vs = (a: string, b: string) => pctOf(record(a, (g) => opponent(g, a) === b));
    const out = new Map(group.map((t) => [t, 0]));
    for (const a of group) {
      const others = group.filter((b) => b !== a);
      if (others.every((b) => vs(a, b) === 1)) out.set(a, 1);
      if (others.every((b) => vs(a, b) === 0)) out.set(a, -1);
    }
    return [...out.values()].some((v) => v !== 0) ? out : null;
  };
  const division: Step = (group) =>
    new Map(group.map((t) => [t, pctOf(record(t, (g) => sameDiv(t, opponent(g, t))))]));
  const conference: Step = (group) =>
    new Map(group.map((t) => [t, pctOf(record(t, (g) => sameConf(t, opponent(g, t))))]));
  const commonGames =
    (min: number): Step =>
    (group) => {
      const c = new Set(common(group));
      const rec = group.map((t) => record(t, (g) => c.has(opponent(g, t))));
      if (rec.some((x) => x.w + x.l + x.t < min)) return null;
      return new Map(group.map((t, i) => [t, pctOf(rec[i]!)]));
    };
  const sov: Step = (group) =>
    new Map(group.map((t) => [t, strength(t, (g) => outcome(g, t) === 'W')]));
  const sos: Step = (group) => new Map(group.map((t) => [t, strength(t, () => true)]));
  const confNet: Step = (group) =>
    new Map(
      group.map((t) => [
        t,
        games
          .get(t)!
          .filter((g) => sameConf(t, opponent(g, t)))
          .reduce((s, g) => s + net(g, t), 0),
      ]),
    );
  const allNet: Step = (group) =>
    new Map(group.map((t) => [t, games.get(t)!.reduce((s, g) => s + net(g, t), 0)]));

  const DIVISION_STEPS: readonly Step[] = [
    h2h,
    division,
    commonGames(0),
    conference,
    sov,
    sos,
    confNet,
    allNet,
  ];
  const WILDCARD_STEPS: readonly Step[] = [
    h2hWildcard,
    conference,
    commonGames(4),
    sov,
    sos,
    confNet,
    allNet,
  ];

  /** The best club of a tied group (restarting from step 1 when a step leaves several). */
  const best = (group: readonly string[], steps: readonly Step[]): string => {
    let g = [...group];
    restart: while (g.length > 1) {
      for (const step of steps) {
        const v = step(g);
        if (!v) continue;
        const top = Math.max(...g.map((t) => v.get(t)!));
        const left = g.filter((t) => v.get(t)! === top);
        if (left.length === 1) return left[0]!;
        if (left.length < g.length) {
          g = left;
          continue restart;
        }
      }
      return [...g].sort(ord)[0]!;
    }
    return g[0]!;
  };
  /** Orders clubs by record, breaking ties one club at a time. */
  const rank = (ids: readonly string[], pick: (tied: readonly string[]) => string): string[] => {
    const left = [...ids];
    const out: string[] = [];
    while (left.length) {
      const top = Math.max(...left.map((t) => overall.get(t)!));
      const tied = left.filter((t) => overall.get(t)! === top);
      const t = tied.length === 1 ? tied[0]! : pick(tied);
      out.push(t);
      left.splice(left.indexOf(t), 1);
    }
    return out;
  };

  const divisions = [...new Set(teams.map((t) => t.division))];
  const placeOf = new Map<string, number>();
  for (const d of divisions)
    rank(
      teams.filter((t) => t.division === d).map((t) => t.id),
      (tied) => best(tied, DIVISION_STEPS),
    ).forEach((t, i) => placeOf.set(t, i + 1));

  /** Wild-card order: among tied clubs only each division's best still in the group competes. */
  const wildcardPick = (tied: readonly string[]) => {
    const heads = [...new Set(tied.map((t) => info.get(t)!.division))].map(
      (d) =>
        tied
          .filter((t) => info.get(t)!.division === d)
          .sort((a, b) => placeOf.get(a)! - placeOf.get(b)!)[0]!,
    );
    return heads.length === 1 ? heads[0]! : best(heads, WILDCARD_STEPS);
  };

  const seeds = new Map<string, string[]>();
  for (const conf of [...new Set(teams.map((t) => t.conference))]) {
    const clubs = teams.filter((t) => t.conference === conf).map((t) => t.id);
    const winners = clubs.filter((t) => placeOf.get(t) === 1);
    const top = rank(winners, wildcardPick);
    const wild = rank(
      clubs.filter((t) => !winners.includes(t)),
      wildcardPick,
    ).slice(0, 3);
    seeds.set(conf, [...top, ...wild]);
  }
  const seedOf = new Map<string, number>();
  for (const s of seeds.values()) s.forEach((t, i) => seedOf.set(t, i + 1));

  const rows: NflStandingRow[] = [];
  for (const t of teams) {
    const all = record(t.id);
    const pf = games
      .get(t.id)!
      .reduce((s, g) => s + (g.home === t.id ? g.homeScore : g.awayScore), 0);
    const pa = games
      .get(t.id)!
      .reduce((s, g) => s + (g.home === t.id ? g.awayScore : g.homeScore), 0);
    rows.push({
      team: t.id,
      division: t.division,
      conference: t.conference,
      wins: all.w,
      losses: all.l,
      ties: all.t,
      pct: pctOf(all),
      pointsFor: pf,
      pointsAgainst: pa,
      divisionPlace: placeOf.get(t.id)!,
      ...(seedOf.has(t.id) ? { seed: seedOf.get(t.id)! } : {}),
    });
  }
  const order = new Map(divisions.map((d, i) => [d, i]));
  rows.sort(
    (a, b) => order.get(a.division)! - order.get(b.division)! || a.divisionPlace - b.divisionPlace,
  );
  return { rows, seeds };
}

/** A playoff game by seeds: the higher seed (lower number) at home. */
export interface BracketGame {
  readonly home: string;
  readonly away: string;
}

/** Wild-card round of a conference: 2–7, 3–6, 4–5; seed 1 rests. @see docs/02 §5.4 */
export function wildCardRound(seeds: readonly string[]): BracketGame[] {
  if (seeds.length !== 7) throw new Error('needs 7 seeds');
  return [
    [1, 6],
    [2, 5],
    [3, 4],
  ].map(([h, a]) => ({ home: seeds[h!]!, away: seeds[a!]! }));
}

/**
 * The next round of a conference from the clubs still in, by seed: the best against the worst,
 * and so on (the divisional round re-seeds: seed 1 meets the lowest seed left).
 */
export function nextRound(seeds: readonly string[], alive: readonly string[]): BracketGame[] {
  const left = seeds.filter((t) => alive.includes(t));
  if (left.length % 2 !== 0) throw new Error('an odd number of clubs left');
  const out: BracketGame[] = [];
  for (let i = 0; i < left.length / 2; i++)
    out.push({ home: left[i]!, away: left[left.length - 1 - i]! });
  return out;
}
