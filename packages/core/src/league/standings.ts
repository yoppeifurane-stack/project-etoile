/**
 * Standings, tiebreakers and playoff seeds.
 * Ties on record are broken, for the whole tied group at once, by: head-to-head record among the
 * group → division record → point difference → points scored → a draw by the seed.
 * @see docs/02_gdd.md §5.3–5.4
 */
import { hash64 } from '@etoile/engine';

export interface GameResult {
  readonly week: number;
  readonly home: string;
  readonly away: string;
  readonly homeScore: number;
  readonly awayScore: number;
}

export interface StandingRow {
  readonly team: string;
  readonly division: string;
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
  /** Ties count half a win. */
  readonly pct: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
  readonly divWins: number;
  readonly divLosses: number;
  readonly divTies: number;
}

interface Tally {
  w: number;
  l: number;
  t: number;
}
const pctOf = (x: Tally) => (x.w + x.l + x.t === 0 ? 0 : (x.w + 0.5 * x.t) / (x.w + x.l + x.t));

/** Win, loss or tie of `team` in a game it played. */
function outcome(g: GameResult, team: string): 'W' | 'L' | 'T' {
  const mine = g.home === team ? g.homeScore : g.awayScore;
  const theirs = g.home === team ? g.awayScore : g.homeScore;
  return mine > theirs ? 'W' : mine < theirs ? 'L' : 'T';
}

/** The table, best first. @see docs/02 §5.3 */
export function standings(
  teams: readonly { readonly id: string; readonly division: string }[],
  results: readonly GameResult[],
  seed: bigint,
): StandingRow[] {
  const div = new Map(teams.map((t) => [t.id, t.division]));
  const rows = teams.map((t) => {
    const all: Tally = { w: 0, l: 0, t: 0 };
    const d: Tally = { w: 0, l: 0, t: 0 };
    let pf = 0;
    let pa = 0;
    for (const g of results) {
      if (g.home !== t.id && g.away !== t.id) continue;
      const o = outcome(g, t.id);
      const k = o === 'W' ? 'w' : o === 'L' ? 'l' : 't';
      all[k]++;
      const opp = g.home === t.id ? g.away : g.home;
      if (div.get(opp) === t.division) d[k]++;
      pf += g.home === t.id ? g.homeScore : g.awayScore;
      pa += g.home === t.id ? g.awayScore : g.homeScore;
    }
    return {
      team: t.id,
      division: t.division,
      wins: all.w,
      losses: all.l,
      ties: all.t,
      pct: pctOf(all),
      pointsFor: pf,
      pointsAgainst: pa,
      divWins: d.w,
      divLosses: d.l,
      divTies: d.t,
    };
  });
  const lottery = new Map(teams.map((t) => [t.id, hash64(seed, 'lottery', t.id)]));
  const byPct = [...rows].sort((a, b) => b.pct - a.pct);
  const out: StandingRow[] = [];
  for (let i = 0; i < byPct.length;) {
    let j = i + 1;
    while (j < byPct.length && byPct[j]!.pct === byPct[i]!.pct) j++;
    const group = byPct.slice(i, j);
    const ids = new Set(group.map((r) => r.team));
    const h2h = new Map(
      group.map((r) => {
        const x: Tally = { w: 0, l: 0, t: 0 };
        for (const g of results) {
          if ((g.home !== r.team && g.away !== r.team) || !ids.has(g.home) || !ids.has(g.away))
            continue;
          const o = outcome(g, r.team);
          x[o === 'W' ? 'w' : o === 'L' ? 'l' : 't']++;
        }
        return [r.team, pctOf(x)];
      }),
    );
    const divPct = (r: StandingRow) => pctOf({ w: r.divWins, l: r.divLosses, t: r.divTies });
    group.sort(
      (a, b) =>
        h2h.get(b.team)! - h2h.get(a.team)! ||
        divPct(b) - divPct(a) ||
        b.pointsFor - b.pointsAgainst - (a.pointsFor - a.pointsAgainst) ||
        b.pointsFor - a.pointsFor ||
        (lottery.get(a.team)! < lottery.get(b.team)! ? -1 : 1),
    );
    out.push(...group);
    i = j;
  }
  return out;
}

/**
 * Four playoff seeds (§5.4): the division winners as seeds 1–2 in table order, then the two best
 * other teams as seeds 3–4.
 */
export function playoffSeeds(table: readonly StandingRow[]): string[] {
  const winners: string[] = [];
  const seen = new Set<string>();
  for (const r of table)
    if (!seen.has(r.division)) {
      seen.add(r.division);
      winners.push(r.team);
    }
  const others = table.filter((r) => !winners.includes(r.team)).map((r) => r.team);
  return [...winners.slice(0, 2), ...others].slice(0, 4);
}
