/**
 * The league's generated decade before the first season (D-18, T4-13): each year a full schedule
 * played by the clubs' drifting levels (no plays — only scores), the standings and playoffs of the
 * real rules, the champion; named stars who win the awards and set the records; and the Hall of
 * Fame of those whose careers ended. Pure and deterministic from the master seed.
 * @see docs/02_gdd.md §12 「初期の歴史」, docs/adr/ADR-006-phase4-decisions.md
 */
import type { Generation, History, HistoryStat, League } from '@etoile/content';
import { createRng, hash64, type Rng } from '@etoile/engine';
import { expectedWinPct, HOME_EDGE_PCT } from '../league/preview.ts';
import { initialPlaces, scheduleLeague, seasonMatchups } from '../league/nfl-schedule.ts';
import { nflStandings, type NflStandings } from '../league/nfl-standings.ts';
import { playoffFixtures, type PlayedPlayoffGame } from '../week/playoffs.ts';

/** How far a club went in the playoffs. */
export type PlayoffResult = 'WILD_CARD' | 'DIVISIONAL' | 'CONFERENCE' | 'RUNNER_UP' | 'CHAMPION';
export const PLAYOFF_RESULT_BY_ROUND: readonly PlayoffResult[] = ['WILD_CARD', 'DIVISIONAL', 'CONFERENCE', 'RUNNER_UP'];

export interface HistoryStanding {
  readonly team: string;
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
  readonly divisionPlace: number;
  readonly seed?: number;
  readonly playoff?: PlayoffResult;
}

export interface HistoryAward {
  readonly type: 'MVP' | 'OPOY' | 'DPOY' | 'ROY' | 'BOWL_MVP';
  readonly name: string;
  readonly position: string;
  readonly team: string;
}

export interface HistoryYear {
  readonly year: number;
  readonly standings: readonly HistoryStanding[];
  readonly champion: string;
  readonly runnerUp: string;
  readonly awards: readonly HistoryAward[];
}

export interface HistoryRecord {
  readonly scope: 'SEASON' | 'GAME' | 'CAREER';
  readonly stat: HistoryStat;
  readonly value: number;
  readonly name: string;
  readonly team: string;
  readonly year: number;
}

export interface HistoryLegend {
  readonly name: string;
  readonly position: string;
  readonly team: string;
  readonly inducted: number;
  readonly value: number;
}

export interface GeneratedHistory {
  readonly years: readonly HistoryYear[];
  readonly records: readonly HistoryRecord[];
  readonly hallOfFame: readonly HistoryLegend[];
}

interface Star {
  readonly name: string;
  readonly position: string;
  readonly team: string;
  readonly from: number;
  readonly to: number;
  readonly quality: number;
  value: number;
}

/** The stat a position's star leads (records). */
const STAR_STATS: Readonly<Record<string, readonly HistoryStat[]>> = {
  QB: ['pass_yds', 'pass_td'],
  RB: ['rush_yds', 'rush_td'],
  WR: ['rec', 'rec_yds', 'rec_td'],
  DE: ['sacks'],
  CB: ['ints'],
};
const OFFENSE = new Set(['QB', 'RB', 'WR']);

function nameOf(g: Generation, rng: Rng): string {
  const R = g.profile.regions;
  const r = R[rng.weightedIndex(R.map((x) => x.weight))]!;
  return `${rng.pick(r.first)} ${rng.pick(r.last)}`;
}

/**
 * The decade before `firstYear` (D-18). Results by club level only: the last year's places are
 * not forced on the first season's schedule (the save's first season stays the headless one).
 * @see docs/02 §12
 */
export function generateHistory(o: {
  readonly league: League;
  readonly firstYear: number;
  readonly masterSeed: bigint;
  readonly history: History;
  readonly generation: Generation;
}): GeneratedHistory {
  const H = o.history;
  const rng = createRng(o.masterSeed, 'history');
  const teams = [...o.league.teams].sort((a, b) => (a.id < b.id ? -1 : 1));
  const confOf = new Map<string, string>();
  for (const c of o.league.conferences) for (const d of c.divisions) confOf.set(d.id, c.id);
  const refs = teams.map((t) => ({ id: t.id, division: t.division, conference: confOf.get(t.division)! }));
  const base = new Map(teams.map((t) => [t.id, t.roster.level]));
  const mean = teams.reduce((s, t) => s + t.roster.level, 0) / teams.length;
  const drift = new Map(teams.map((t) => [t.id, 0]));
  const start = o.firstYear - H.years;

  // Stars: each club's names, careers overlapping the decade and over by the first season.
  const stars: Star[] = [];
  const [cMin, cMax] = H.stars.career;
  for (const t of teams)
    for (const pos of H.stars.positions) {
      let from = start - rng.int(0, cMax - 1);
      while (from < o.firstYear) {
        const to = Math.min(o.firstYear - 1, from + rng.int(cMin, cMax) - 1);
        // Seasons before the decade count as played (their awards are not known).
        const before = Math.max(0, start - from) * (H.hallOfFame.weights['SEASON'] ?? 0);
        stars.push({ name: nameOf(o.generation, rng), position: pos, team: t.id, from, to, quality: rng.normal(0, H.stars.qualitySd), value: before });
        from = to + 1;
      }
    }
  const active = (year: number, f: (s: Star) => boolean) => stars.filter((s) => s.from <= year && s.to >= year && f(s));
  const W = H.hallOfFame.weights;
  const credit = (s: Star | undefined, k: string) => {
    if (s) s.value += W[k] ?? 0;
  };

  const years: HistoryYear[] = [];
  const best = new Map<string, HistoryRecord>();
  const keep = (r: HistoryRecord) => {
    const k = `${r.scope}|${r.stat}`;
    const b = best.get(k);
    if (!b || r.value > b.value) best.set(k, r);
  };
  let places = initialPlaces(o.league);
  const sched = scheduleLeague(o.league);
  for (let i = 0; i < H.years; i++) {
    const year = start + i;
    for (const t of teams) {
      const d = drift.get(t.id)! * (1 - H.strength.revert) + rng.normal(0, H.strength.sd);
      drift.set(t.id, Math.max(-H.strength.max, Math.min(H.strength.max, d)));
    }
    const level = (id: string) => base.get(id)! + drift.get(id)!;
    const play = (home: string, away: string, neutral: boolean) => {
      const diff = level(home) - level(away);
      const edge = neutral ? 0 : HOME_EDGE_PCT / 2;
      const pts = (d: number) =>
        Math.max(0, Math.round(H.score.base + H.score.perDiff * d + rng.normal(0, H.score.sd)));
      let homeScore = pts(diff + edge);
      let awayScore = pts(-diff - edge);
      if (homeScore === awayScore) {
        // Overtime: the stronger side by the win chance.
        if (rng.chance(expectedWinPct(diff, neutral ? 'NEUTRAL' : 'HOME') / 100)) homeScore += 3;
        else awayScore += 3;
      }
      return { homeScore, awayScore };
    };
    const seed = hash64(o.masterSeed, 'history', year);
    // The season's matchups by the real rotations; no weeks are needed for the results.
    const games = seasonMatchups({ league: sched, year: i + 1, place: places }).map((g) => ({ week: 0, home: g.home, away: g.away, ...play(g.home, g.away, false) }));
    const table: NflStandings = nflStandings(refs, games, seed);
    const played: PlayedPlayoffGame[] = [];
    const result = new Map<string, PlayoffResult>();
    for (let round = 1; round <= 4; round++)
      for (const f of playoffFixtures(table, round, played)) {
        const s = play(f.home, f.away, f.neutral);
        played.push({ home: f.home, away: f.away, ...s });
        const [winner, loser] = s.homeScore > s.awayScore ? [f.home, f.away] : [f.away, f.home];
        result.set(loser, PLAYOFF_RESULT_BY_ROUND[round - 1]!);
        if (round === 4) result.set(winner, 'CHAMPION');
      }
    const champion = [...result].find(([, r]) => r === 'CHAMPION')![0];
    const runnerUp = [...result].find(([, r]) => r === 'RUNNER_UP')![0];
    const wins = new Map(table.rows.map((r) => [r.team, r.wins]));
    const standings = table.rows.map((r) => ({
      team: r.team,
      wins: r.wins,
      losses: r.losses,
      ties: r.ties,
      pointsFor: r.pointsFor,
      pointsAgainst: r.pointsAgainst,
      divisionPlace: r.divisionPlace,
      ...(r.seed !== undefined ? { seed: r.seed } : {}),
      ...(result.has(r.team) ? { playoff: result.get(r.team)! } : {}),
    }));
    places = new Map(table.rows.map((r) => [r.team, r.divisionPlace]));
    for (const t of teams) stars.filter((s) => s.team === t.id && s.from <= year && s.to >= year).forEach((s) => credit(s, 'SEASON'));
    active(year, (s) => s.team === champion).forEach((s) => credit(s, 'CHAMPION'));

    // Awards: the best by quality and the club's wins (no repeats in one year but the Bowl MVP).
    const score = (s: Star) => s.quality + 0.8 * (wins.get(s.team) ?? 0) + rng.normal(0, 2);
    const pickBest = (pool: Star[]) => pool.map((s) => ({ s, v: score(s) })).sort((a, b) => b.v - a.v || (a.s.name < b.s.name ? -1 : 1))[0]?.s;
    const awards: HistoryAward[] = [];
    const used = new Set<Star>();
    const give = (type: HistoryAward['type'], s: Star | undefined) => {
      if (!s) return;
      used.add(s);
      credit(s, type);
      awards.push({ type, name: s.name, position: s.position, team: s.team });
    };
    const mvpPool = active(year, (s) => s.position === 'QB');
    give('MVP', rng.chance(0.8) ? pickBest(mvpPool) : pickBest(active(year, (s) => OFFENSE.has(s.position))));
    give('OPOY', pickBest(active(year, (s) => OFFENSE.has(s.position) && !used.has(s))));
    give('DPOY', pickBest(active(year, (s) => !OFFENSE.has(s.position))));
    give('ROY', pickBest(active(year, (s) => s.from === year && !used.has(s))));
    give('BOWL_MVP', pickBest(active(year, (s) => s.team === champion)));
    years.push({ year, standings, champion, runnerUp, awards });

    // Records: the year's leaders and big games, held by a star of the position.
    for (const scope of ['SEASON', 'GAME'] as const)
      for (const [stat, ms] of Object.entries(H.records[scope]) as [HistoryStat, readonly [number, number]][]) {
        const pos = Object.keys(STAR_STATS).find((p) => STAR_STATS[p]!.includes(stat))!;
        const holder = pickBest(active(year, (s) => s.position === pos));
        if (!holder) continue;
        const v = Math.max(0, ms[0] + rng.normal(0, ms[1]));
        keep({ scope, stat, value: stat.endsWith('yds') || stat === 'rec' ? Math.round(v) : Math.round(v * 2) / 2, name: holder.name, team: holder.team, year });
      }
  }
  // Career totals: a star's seasons × a share of the season leader's mean.
  for (const s of stars) {
    const seasons = Math.min(s.to, o.firstYear - 1) - s.from + 1;
    for (const stat of STAR_STATS[s.position] ?? []) {
      const ms = H.records.SEASON[stat];
      if (!ms) continue;
      const per = ms[0] * H.records.careerShare * (1 + s.quality / 20);
      const v = Math.round(seasons * per);
      keep({ scope: 'CAREER', stat, value: stat.endsWith('yds') || stat === 'rec' ? v : Math.round(v), name: s.name, team: s.team, year: s.to });
    }
  }
  // The Hall of Fame: careers over `afterYears` before a year of the decade, best first, a few a year.
  const hallOfFame: HistoryLegend[] = [];
  const HF = H.hallOfFame;
  for (let year = start; year < o.firstYear; year++) {
    const due = stars
      .filter((s) => s.to + HF.afterYears <= year && s.value >= HF.minValue && !hallOfFame.some((h) => h.name === s.name))
      .sort((a, b) => b.value - a.value || (a.name < b.name ? -1 : 1))
      .slice(0, HF.maxPerYear);
    for (const s of due) hallOfFame.push({ name: s.name, position: s.position, team: s.team, inducted: year, value: Math.round(s.value * 10) / 10 });
  }
  const records = [...best.values()].sort((a, b) => (a.scope + a.stat < b.scope + b.stat ? -1 : 1));
  return { years, records, hallOfFame };
}
