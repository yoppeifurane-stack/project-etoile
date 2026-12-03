/**
 * Awards (docs/02 §5.5): the season value score from the main stats and the team's record, the
 * year's awards, the All-League teams, the stat leaders and the players of the week. Ties go by
 * player id, so the result never depends on the order of the input.
 * @see docs/02_gdd.md §5.5
 */

/** The stat columns the awards read (as in `match_player_stats`, docs/08 §5). */
export const AWARD_STATS = [
  'games',
  'pass_att',
  'pass_cmp',
  'pass_yds',
  'pass_td',
  'pass_int',
  'rush_att',
  'rush_yds',
  'rush_td',
  'fumbles_lost',
  'rec',
  'rec_yds',
  'rec_td',
  'tackles',
  'tfl',
  'sacks',
  'qb_hits',
  'ints',
  'pd',
  'ff',
  'fr',
  'def_td',
  'pressures',
  'fg_att',
  'fg_made',
  'xp_made',
  'punts',
  'punt_yds',
] as const;
export type AwardStat = (typeof AWARD_STATS)[number];
export type StatLine = Readonly<Partial<Record<AwardStat, number>>>;

export interface PlayerLine {
  readonly id: string;
  readonly team: string;
  readonly position: string;
  readonly stats: StatLine;
  /** OVR at the end of the season (the linemen have no counting stats; a tie-break for all). */
  readonly ovr: number;
  /** First season in the league. */
  readonly rookie?: boolean;
  /** Games played the season before (undefined = was not in the league). */
  readonly prevGames?: number;
}

export interface TeamLine {
  readonly team: string;
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
  /** The win % the preseason strength gave (0–100), for the coach of the year. */
  readonly expectedPct: number;
}

/**
 * The value weights (docs/02 §5.5 「シーズン価値スコア」). Points-like units: a touchdown is 6,
 * 10 rushing or receiving yards are 1, 25 passing yards are 1.
 */
export const VALUE_WEIGHTS = {
  offense: {
    pass_yds: 0.04,
    pass_td: 4,
    pass_int: -2,
    rush_yds: 0.1,
    rush_td: 6,
    rec: 0.5,
    rec_yds: 0.1,
    rec_td: 6,
    fumbles_lost: -2,
  },
  defense: {
    tackles: 1,
    tfl: 2,
    sacks: 4,
    qb_hits: 1,
    pressures: 0.5,
    ints: 5,
    pd: 1.5,
    ff: 3,
    fr: 2,
    def_td: 6,
  },
  kicking: { fg_made: 3, xp_made: 1, punt_yds: 0.02 },
  /** Missed field goals. */
  fgMiss: -1,
  /** Linemen: OVR × games / 17 × this (they have no counting stats in the box score). */
  lineman: 1.2,
  /** The team's record: value × (base + span × win share) for the MVP. */
  team: { base: 0.85, span: 0.3 },
} as const;

const OFFENSE = new Set(['QB', 'RB', 'FB', 'WR', 'TE']);
const LINEMEN = new Set(['OT', 'OG', 'C']);
const DEFENSE = new Set(['DE', 'DT', 'OLB', 'ILB', 'CB', 'S']);
const KICKERS = new Set(['K', 'P']);

const sum = (s: StatLine, w: Readonly<Record<string, number>>) => {
  let v = 0;
  for (const k of Object.keys(w).sort()) v += (s[k as AwardStat] ?? 0) * w[k]!;
  return v;
};

/** The offensive value of a stat line. @see docs/02 §5.5 */
export const offenseValue = (s: StatLine) => sum(s, VALUE_WEIGHTS.offense);
/** The defensive value of a stat line. */
export const defenseValue = (s: StatLine) => sum(s, VALUE_WEIGHTS.defense);

/** A player's season value by his position's side of the ball. @see docs/02 §5.5 */
export function playerValue(p: PlayerLine): number {
  const s = p.stats;
  if (OFFENSE.has(p.position)) return offenseValue(s);
  if (DEFENSE.has(p.position)) return defenseValue(s);
  if (LINEMEN.has(p.position)) return ((p.ovr * (s.games ?? 0)) / 17) * VALUE_WEIGHTS.lineman;
  if (KICKERS.has(p.position))
    return (
      sum(s, VALUE_WEIGHTS.kicking) + ((s.fg_att ?? 0) - (s.fg_made ?? 0)) * VALUE_WEIGHTS.fgMiss
    );
  return 0;
}

export type AwardType =
  | 'MVP'
  | 'OPOY'
  | 'DPOY'
  | 'ROY'
  | 'COMEBACK'
  | 'COACH'
  | 'BOWL_MVP'
  | 'ALL_LEAGUE_1'
  | 'ALL_LEAGUE_2'
  | 'POW_OFF'
  | 'POW_DEF'
  | `LEADER_${string}`;

export interface Award {
  readonly type: AwardType;
  readonly rank: number;
  readonly player?: string;
  readonly team: string;
  readonly value: number;
  /** The All-League slot (`QB`, `OL`, `LB`…). */
  readonly slot?: string;
  readonly week?: number;
}

/** All-League slots (docs/02 §5.5: 24 players). */
export const ALL_LEAGUE_SLOTS: readonly {
  readonly slot: string;
  readonly positions: readonly string[];
  readonly n: number;
}[] = [
  { slot: 'QB', positions: ['QB'], n: 1 },
  { slot: 'RB', positions: ['RB'], n: 1 },
  { slot: 'WR', positions: ['WR'], n: 3 },
  { slot: 'TE', positions: ['TE'], n: 1 },
  { slot: 'OL', positions: ['OT', 'OG', 'C'], n: 5 },
  { slot: 'DE', positions: ['DE'], n: 2 },
  { slot: 'DT', positions: ['DT'], n: 2 },
  { slot: 'LB', positions: ['OLB', 'ILB'], n: 3 },
  { slot: 'CB', positions: ['CB'], n: 2 },
  { slot: 'S', positions: ['S'], n: 2 },
  { slot: 'K', positions: ['K'], n: 1 },
  { slot: 'P', positions: ['P'], n: 1 },
];

/** Stat leaders (docs/02 §5.5 「部門別リーダー」), top 5 each. */
export const LEADER_STATS: readonly AwardStat[] = [
  'pass_yds',
  'pass_td',
  'rush_yds',
  'rush_td',
  'rec',
  'rec_yds',
  'rec_td',
  'tackles',
  'sacks',
  'ints',
];
const LEADERS_SHOWN = 5;
/** Comeback: missed at least half of last season (≤ 8 games played). */
const COMEBACK_MAX_PREV_GAMES = 8;

interface Scored {
  readonly p: PlayerLine;
  readonly v: number;
}
const byValue = (a: Scored, b: Scored) => b.v - a.v || (a.p.id < b.p.id ? -1 : 1);
const round2 = (x: number) => Math.round(x * 100) / 100;

const winShare = (t: TeamLine | undefined) => {
  if (!t) return 0.5;
  const g = t.wins + t.losses + t.ties;
  return g === 0 ? 0.5 : (t.wins + t.ties / 2) / g;
};

function best(
  type: AwardType,
  list: readonly Scored[],
  ok: (s: Scored) => boolean = () => true,
): Award[] {
  const top = [...list].filter((s) => s.v > 0 && ok(s)).sort(byValue)[0];
  return top ? [{ type, rank: 1, player: top.p.id, team: top.p.team, value: round2(top.v) }] : [];
}

export interface SeasonAwardsInput {
  readonly players: readonly PlayerLine[];
  readonly teams: readonly TeamLine[];
  /** The final's lines (the champion's players), for the Étoile Bowl MVP. */
  readonly final?: { readonly champion: string; readonly players: readonly PlayerLine[] };
}

/** The year's awards (docs/02 §5.5). @see docs/02 §5.5 */
export function seasonAwards(input: SeasonAwardsInput): Award[] {
  const teamOf = new Map(input.teams.map((t) => [t.team, t]));
  const scored = input.players.map((p) => ({ p, v: playerValue(p) }));
  const out: Award[] = [];
  const { base, span } = VALUE_WEIGHTS.team;
  // MVP: the value weighted by the team's record; offense and defense on one scale.
  const mvp = scored
    .filter((s) => !KICKERS.has(s.p.position) && !LINEMEN.has(s.p.position))
    .map((s) => ({ p: s.p, v: s.v * (base + span * winShare(teamOf.get(s.p.team))) }));
  out.push(...best('MVP', mvp));
  out.push(...best('OPOY', scored, (s) => OFFENSE.has(s.p.position)));
  out.push(...best('DPOY', scored, (s) => DEFENSE.has(s.p.position)));
  out.push(
    ...best(
      'ROY',
      scored.filter((s) => !LINEMEN.has(s.p.position) && !KICKERS.has(s.p.position)),
      (s) => s.p.rookie === true,
    ),
  );
  out.push(
    ...best(
      'COMEBACK',
      scored.filter((s) => !LINEMEN.has(s.p.position) && !KICKERS.has(s.p.position)),
      (s) => s.p.prevGames !== undefined && s.p.prevGames <= COMEBACK_MAX_PREV_GAMES,
    ),
  );
  // Coach of the year: the biggest gain over the preseason expectation.
  const coach = [...input.teams]
    .map((t) => ({ t, v: winShare(t) * 100 - t.expectedPct }))
    .sort((a, b) => b.v - a.v || (a.t.team < b.t.team ? -1 : 1))[0];
  if (coach) out.push({ type: 'COACH', rank: 1, team: coach.t.team, value: round2(coach.v) });
  if (input.final) {
    const champ = input.final.players
      .filter((p) => p.team === input.final!.champion)
      .map((p) => ({ p, v: playerValue(p) }));
    out.push(...best('BOWL_MVP', champ));
  }
  // All-League: first and second teams by slot.
  for (const { slot, positions, n } of ALL_LEAGUE_SLOTS) {
    const pool = scored.filter((s) => positions.includes(s.p.position)).sort(byValue);
    pool.slice(0, 2 * n).forEach((s, i) =>
      out.push({
        type: i < n ? 'ALL_LEAGUE_1' : 'ALL_LEAGUE_2',
        rank: (i % n) + 1,
        player: s.p.id,
        team: s.p.team,
        value: round2(s.v),
        slot,
      }),
    );
  }
  for (const stat of LEADER_STATS) {
    const top = input.players
      .map((p) => ({ p, v: p.stats[stat] ?? 0 }))
      .filter((s) => s.v > 0)
      .sort(byValue)
      .slice(0, LEADERS_SHOWN);
    top.forEach((s, i) =>
      out.push({
        type: `LEADER_${stat.toUpperCase()}`,
        rank: i + 1,
        player: s.p.id,
        team: s.p.team,
        value: round2(s.v),
      }),
    );
  }
  return out;
}

/** The players of the week (docs/02 §5.5 週間): the best offensive and defensive game. */
export function weeklyAwards(week: number, lines: readonly PlayerLine[]): Award[] {
  const off = lines
    .filter((p) => OFFENSE.has(p.position))
    .map((p) => ({ p, v: offenseValue(p.stats) }));
  const def = lines
    .filter((p) => DEFENSE.has(p.position))
    .map((p) => ({ p, v: defenseValue(p.stats) }));
  return [...best('POW_OFF', off), ...best('POW_DEF', def)].map((a) => ({ ...a, week }));
}
