/**
 * Played games (docs/08 §5; T3-09c, T3-10): the score, the team and player statistics and the
 * drive chart of every game, and every play (with EPA) of the user's games. Read back for the
 * match result screen.
 * @see docs/08_data_model.md §5, docs/06_ui_ux.md §4.9
 */
import type { BalanceConfig, EpTable, RuleSet } from '@etoile/content';
import { driveChart, playEpa, type DriveSummary } from '@etoile/core';
import type { MatchResult, PlayRecord, TeamSide } from '@etoile/engine';
import type { SqlExecutor, SqlRow, SqlStatement } from './index.ts';
import { playerIdOf } from './world.ts';

/** What the analysis of a game needs from the content. */
export interface MatchContent {
  readonly balance: BalanceConfig;
  readonly epTable?: EpTable;
  readonly rules: RuleSet;
}

/** A saved player id, or null. */
const pid = (id: string | undefined) => (id === undefined ? null : playerIdOf(id));
const SCRIMMAGE = new Set(['RUN', 'PASS']);

/**
 * Writes a played game: the score, FINAL, the engine version and checksum, the team and player
 * statistics and the drives; with `plays`, every play with its EPA (the user's games). Fails if
 * the game is not SCHEDULED (a game is played once). @see docs/08 §5
 */
export async function saveMatchResult(
  db: SqlExecutor,
  matchId: number,
  result: MatchResult,
  content: MatchContent,
  options: { readonly plays?: boolean } = {},
): Promise<void> {
  await db.execBatch(await matchResultStatements(db, matchId, result, content, options));
}

/** The statements `saveMatchResult` runs (a week writes all its games in one batch, T4-02). */
export async function matchResultStatements(
  db: SqlExecutor,
  matchId: number,
  result: MatchResult,
  content: MatchContent,
  options: { readonly plays?: boolean } = {},
): Promise<SqlStatement[]> {
  const [m] = await db.query(
    'SELECT status, home_team_id, away_team_id FROM matches WHERE match_id = ?',
    [matchId],
  );
  if (!m) throw new Error(`no match ${matchId}`);
  if (m['status'] !== 'SCHEDULED') throw new Error(`match ${matchId} is ${String(m['status'])}`);
  const team: Record<TeamSide, number> = {
    HOME: Number(m['home_team_id']),
    AWAY: Number(m['away_team_id']),
  };
  const epa = playEpa(result.plays, content);
  const statements: SqlStatement[] = [
    {
      sql: `UPDATE matches SET status = 'FINAL', home_score = ?, away_score = ?, overtime = ?,
              result_checksum = ?, engine_version = ? WHERE match_id = ?`,
      params: [
        result.finalScore.home,
        result.finalScore.away,
        result.overtime ? 1 : 0,
        result.checksum,
        result.engineVersion,
        matchId,
      ],
    },
    ...teamStats(matchId, team, result, epa),
    ...driveChart(result.plays, content.rules).map((d) => driveRow(matchId, team, d)),
    ...(await playerStats(db, matchId, team, result)),
  ];
  if (options.plays)
    result.plays.forEach((p, i) =>
      statements.push({
        sql: `INSERT INTO match_plays (match_id, play_no, period, clock_sec, offense_team_id, down,
                distance, ball_on, off_formation, off_play, audible_play, def_front, def_coverage,
                def_blitz, disguised_as, result_type, yards, first_down, score_type, turnover_type,
                passer_id, target_id, carrier_id, defender_id, pressurer_id, tacklers_json,
                key_factors_json, probs_json, abilities_json, epa, text_ja, is_key, play_kind,
                drive_no, home_score, away_score)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: playRow(matchId, team, p, epa[i]!),
      }),
    );
  return statements;
}

function teamStats(
  matchId: number,
  team: Record<TeamSide, number>,
  r: MatchResult,
  epa: readonly number[],
): SqlStatement[] {
  return (['HOME', 'AWAY'] as const).map((side) => {
    const s = r.stats.teams[side];
    const mine = r.plays.map((p, i) => ({ p, e: epa[i]! })).filter((x) => x.p.offense === side);
    const snaps = mine.filter((x) => SCRIMMAGE.has(x.p.kind));
    const fourth = snaps.filter((x) => x.p.down === 4 && !x.p.result.type.startsWith('PENALTY'));
    const converted = (p: PlayRecord) =>
      p.result.firstDown || (p.result.score === 'TOUCHDOWN' && p.result.scoringTeam === p.offense);
    return {
      sql: `INSERT INTO match_team_stats (match_id, team_id, points, first_downs, plays,
              total_yards, pass_yards, rush_yards, third_att, third_conv, fourth_att, fourth_conv,
              rz_att, rz_td, turnovers, penalties, penalty_yards, top_sec, sacks_allowed, epa_total)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      params: [
        matchId,
        team[side],
        s.points,
        s.firstDowns,
        snaps.length,
        s.totalYards,
        s.passYards - s.sackYards,
        s.rushYards,
        s.thirdDown.att,
        s.thirdDown.conv,
        fourth.length,
        fourth.filter((x) => converted(x.p)).length,
        s.redZone.trips,
        s.redZone.td,
        s.turnovers,
        s.penalties,
        s.possessionSeconds,
        snaps.filter((x) => x.p.result.type === 'SACK').length,
        Math.round(mine.reduce((a, x) => a + x.e, 0) * 100) / 100,
      ],
    };
  });
}

function driveRow(matchId: number, team: Record<TeamSide, number>, d: DriveSummary): SqlStatement {
  return {
    sql: `INSERT INTO match_drives (match_id, drive_no, team_id, start_ball_on, end_ball_on,
            start_period, start_clock, plays, yards, time_sec, result)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      matchId,
      d.no,
      team[d.team],
      d.startBallOn,
      d.endBallOn,
      d.startPeriod,
      d.startClock,
      d.plays,
      d.yards,
      d.timeSec,
      d.result,
    ],
  };
}

/** The player statistics columns, in order, from the engine's box score. */
const PLAYER_COLUMNS = [
  'snaps_off',
  'snaps_def',
  'pass_att',
  'pass_cmp',
  'pass_yds',
  'pass_td',
  'pass_int',
  'sacked',
  'rush_att',
  'rush_yds',
  'rush_td',
  'fumbles_lost',
  'broken_tackles',
  'targets',
  'rec',
  'rec_yds',
  'rec_td',
  'yac',
  'drops',
  'tackles',
  'tfl',
  'sacks',
  'qb_hits',
  'ints',
  'pd',
  'ff',
  'pressures',
  'fg_att',
  'fg_made',
  'xp_att',
  'xp_made',
  'punts',
  'punt_yds',
  'kr',
  'kr_yds',
  'pr',
  'pr_yds',
  'penalties',
] as const;

async function playerStats(
  db: SqlExecutor,
  matchId: number,
  team: Record<TeamSide, number>,
  r: MatchResult,
): Promise<SqlStatement[]> {
  const rows = await db.query('SELECT player_id, team_id FROM players WHERE team_id IN (?, ?)', [
    team.HOME,
    team.AWAY,
  ]);
  const teamOf = new Map(rows.map((x) => [Number(x['player_id']), Number(x['team_id'])]));
  const snaps = new Map<string, { off: number; def: number }>();
  const pressures = new Map<string, number>();
  const fouls = new Map<string, number>();
  for (const p of r.plays) {
    for (const id of p.participants ?? []) {
      const n = snaps.get(id) ?? { off: 0, def: 0 };
      const offense = teamOf.get(playerIdOf(id)) === team[p.offense];
      if (offense) n.off++;
      else n.def++;
      snaps.set(id, n);
    }
    if (p.players.pressurer)
      pressures.set(p.players.pressurer, (pressures.get(p.players.pressurer) ?? 0) + 1);
    for (const f of p.result.penalties ?? [])
      if (f.accepted && f.playerId) fouls.set(f.playerId, (fouls.get(f.playerId) ?? 0) + 1);
  }
  const ids = new Set([...Object.keys(r.stats.players), ...snaps.keys()]);
  const out: SqlStatement[] = [];
  for (const id of [...ids].sort()) {
    const n = playerIdOf(id);
    const t = teamOf.get(n);
    if (t === undefined) continue;
    const s = r.stats.players[id];
    const sn = snaps.get(id) ?? { off: 0, def: 0 };
    const v = [
      sn.off,
      sn.def,
      s?.passing.att ?? 0,
      s?.passing.comp ?? 0,
      s?.passing.yards ?? 0,
      s?.passing.td ?? 0,
      s?.passing.int ?? 0,
      s?.passing.sacked ?? 0,
      s?.rushing.att ?? 0,
      s?.rushing.yards ?? 0,
      s?.rushing.td ?? 0,
      s?.rushing.fumblesLost ?? 0,
      s?.rushing.brokenTackles ?? 0,
      s?.receiving.targets ?? 0,
      s?.receiving.rec ?? 0,
      s?.receiving.yards ?? 0,
      s?.receiving.td ?? 0,
      s?.receiving.yac ?? 0,
      s?.receiving.drops ?? 0,
      s?.defense.tackles ?? 0,
      s?.defense.tfl ?? 0,
      s?.defense.sacks ?? 0,
      s?.defense.qbHits ?? 0,
      s?.defense.int ?? 0,
      s?.defense.pd ?? 0,
      s?.defense.ff ?? 0,
      pressures.get(id) ?? 0,
      s?.kicking.fgAtt ?? 0,
      s?.kicking.fgMade ?? 0,
      s?.kicking.patAtt ?? 0,
      s?.kicking.patMade ?? 0,
      s?.punting.punts ?? 0,
      s?.punting.gross ?? 0,
      s?.returns.kr ?? 0,
      s?.returns.krYards ?? 0,
      s?.returns.pr ?? 0,
      s?.returns.prYards ?? 0,
      fouls.get(id) ?? 0,
    ];
    if (v.every((x) => x === 0)) continue;
    out.push({
      sql: `INSERT INTO match_player_stats (match_id, player_id, team_id, ${PLAYER_COLUMNS.join(', ')})
            VALUES (?, ?, ?, ${PLAYER_COLUMNS.map(() => '?').join(', ')})`,
      params: [matchId, n, t, ...v],
    });
  }
  return out;
}

/** Rounds a number kept for display (`k` = 1000 keeps three decimals). */
const round = (v: number, k: number) => Math.round(v * k) / k;

function playRow(matchId: number, team: Record<TeamSide, number>, p: PlayRecord, epa: number) {
  const who = p.players;
  return [
    matchId,
    p.no,
    p.period,
    p.clock,
    team[p.offense],
    p.down,
    p.distance,
    p.ballOn,
    p.offCall?.formation ?? null,
    p.offCall?.play ?? null,
    p.offCall?.audibled ?? null,
    p.defCall?.front ?? null,
    p.defCall?.coverage ?? null,
    p.defCall?.blitz ?? null,
    p.defCall?.disguisedAs ?? null,
    p.result.type,
    p.result.yards,
    p.result.firstDown ? 1 : 0,
    p.result.score ?? null,
    p.result.turnover ?? null,
    pid(who.passer),
    pid(who.target),
    pid(who.carrier),
    pid(who.defender),
    pid(who.pressurer),
    JSON.stringify(who.tacklers.map((x) => playerIdOf(x))),
    JSON.stringify(p.keyFactors.map((f) => ({ key: f.key, logit: round(f.logit, 1000) }))),
    JSON.stringify(
      Object.fromEntries(Object.entries(p.probabilities).map(([k, v]) => [k, round(v, 10000)])),
    ),
    // Tuples [player, ability, hook]: about half the size of objects (T7-02; objects still read).
    JSON.stringify(p.abilities.map((a) => [playerIdOf(a.playerId), a.abilityId, a.hook])),
    Math.round(epa * 1000) / 1000,
    p.text,
    p.isKeyPlay ? 1 : 0,
    p.kind,
    p.drive,
    p.score.HOME,
    p.score.AWAY,
  ];
}

/** A saved play as the result screen reads it. */
export interface SavedPlay {
  readonly no: number;
  readonly period: number;
  readonly clock: number;
  readonly offense: TeamSide;
  readonly down: number;
  readonly distance: number;
  readonly ballOn: number;
  readonly drive: number;
  readonly kind: string;
  readonly offPlay?: string;
  readonly audible?: string;
  readonly coverage?: string;
  readonly blitz?: string;
  readonly resultType: string;
  readonly yards: number;
  readonly firstDown: boolean;
  readonly scoreType?: string;
  readonly turnover?: string;
  /** Player ids as the engine names them (`P<n>`). */
  readonly passer?: string;
  readonly target?: string;
  readonly carrier?: string;
  readonly defender?: string;
  readonly pressurer?: string;
  readonly tacklers: readonly string[];
  readonly keyFactors: readonly { readonly key: string; readonly logit: number }[];
  readonly probabilities: Readonly<Record<string, number>>;
  readonly abilities: readonly {
    readonly playerId: string;
    readonly abilityId: string;
    readonly hook: string;
  }[];
  readonly epa: number;
  readonly text: string;
  readonly key: boolean;
  readonly score: Readonly<Record<TeamSide, number>>;
}

/** A team's line in the result (docs/08 `match_team_stats`). */
export interface SavedTeamStats {
  readonly points: number;
  readonly firstDowns: number;
  readonly plays: number;
  readonly totalYards: number;
  readonly passYards: number;
  readonly rushYards: number;
  readonly thirdAtt: number;
  readonly thirdConv: number;
  readonly fourthAtt: number;
  readonly fourthConv: number;
  readonly rzAtt: number;
  readonly rzTd: number;
  readonly turnovers: number;
  readonly penalties: number;
  readonly topSec: number;
  readonly sacksAllowed: number;
  readonly epa: number;
}

/** A player's line (the columns of `match_player_stats`, by name). */
export interface SavedPlayerStats {
  readonly id: string;
  readonly side: TeamSide;
  readonly name: string;
  readonly position: string;
  readonly jersey?: number;
  readonly stats: Readonly<Record<(typeof PLAYER_COLUMNS)[number], number>>;
}

export interface SavedDrive extends Omit<DriveSummary, 'team'> {
  readonly side: TeamSide;
}

export interface MatchReport {
  readonly id: number;
  readonly turnCode: string;
  readonly home: string;
  readonly away: string;
  readonly homeScore: number;
  readonly awayScore: number;
  readonly overtime: boolean;
  readonly teams: Readonly<Record<TeamSide, SavedTeamStats>>;
  readonly players: readonly SavedPlayerStats[];
  readonly drives: readonly SavedDrive[];
  /** Every play (the user's games; empty for the others). */
  readonly plays: readonly SavedPlay[];
}

const num = (v: SqlRow[string] | undefined) => Number(v ?? 0);
const opt = (v: SqlRow[string] | undefined) =>
  v === null || v === undefined ? undefined : String(v);
const engineId = (v: SqlRow[string] | undefined) =>
  v === null || v === undefined ? undefined : `P${String(v)}`;

/** A played game for the result screen; null if it is not FINAL. @see docs/06 §4.9 */
export async function loadMatchReport(
  db: SqlExecutor,
  matchId: number,
): Promise<MatchReport | null> {
  const [m] = await db.query(
    `SELECT m.*, h.abbr AS home_abbr, a.abbr AS away_abbr FROM matches m
       JOIN teams h ON h.team_id = m.home_team_id JOIN teams a ON a.team_id = m.away_team_id
     WHERE m.match_id = ?`,
    [matchId],
  );
  if (!m || m['status'] !== 'FINAL') return null;
  const sideOf = (teamId: SqlRow[string] | undefined): TeamSide =>
    Number(teamId) === Number(m['home_team_id']) ? 'HOME' : 'AWAY';
  const teamRows = await db.query('SELECT * FROM match_team_stats WHERE match_id = ?', [matchId]);
  const teams = Object.fromEntries(
    teamRows.map((r) => [
      sideOf(r['team_id']),
      {
        points: num(r['points']),
        firstDowns: num(r['first_downs']),
        plays: num(r['plays']),
        totalYards: num(r['total_yards']),
        passYards: num(r['pass_yards']),
        rushYards: num(r['rush_yards']),
        thirdAtt: num(r['third_att']),
        thirdConv: num(r['third_conv']),
        fourthAtt: num(r['fourth_att']),
        fourthConv: num(r['fourth_conv']),
        rzAtt: num(r['rz_att']),
        rzTd: num(r['rz_td']),
        turnovers: num(r['turnovers']),
        penalties: num(r['penalties']),
        topSec: num(r['top_sec']),
        sacksAllowed: num(r['sacks_allowed']),
        epa: num(r['epa_total']),
      } satisfies SavedTeamStats,
    ]),
  ) as Record<TeamSide, SavedTeamStats>;
  const playerRows = await db.query(
    `SELECT s.*, p.first_name, p.last_name, p.position, p.jersey_no FROM match_player_stats s
       JOIN players p ON p.player_id = s.player_id
     WHERE s.match_id = ? ORDER BY s.player_id`,
    [matchId],
  );
  const players = playerRows.map((r): SavedPlayerStats => ({
    id: `P${String(r['player_id'])}`,
    side: sideOf(r['team_id']),
    name: `${String(r['first_name'])} ${String(r['last_name'])}`,
    position: String(r['position']),
    ...(r['jersey_no'] !== null ? { jersey: num(r['jersey_no']) } : {}),
    stats: Object.fromEntries(
      PLAYER_COLUMNS.map((c) => [c, num(r[c])]),
    ) as SavedPlayerStats['stats'],
  }));
  const drives = (
    await db.query('SELECT * FROM match_drives WHERE match_id = ? ORDER BY drive_no', [matchId])
  ).map((r): SavedDrive => ({
    no: num(r['drive_no']),
    side: sideOf(r['team_id']),
    startBallOn: num(r['start_ball_on']),
    endBallOn: num(r['end_ball_on']),
    startPeriod: num(r['start_period']),
    startClock: num(r['start_clock']),
    plays: num(r['plays']),
    yards: num(r['yards']),
    timeSec: num(r['time_sec']),
    result: String(r['result']) as SavedDrive['result'],
  }));
  const plays = (
    await db.query('SELECT * FROM match_plays WHERE match_id = ? ORDER BY play_no', [matchId])
  ).map((r): SavedPlay => ({
    no: num(r['play_no']),
    period: num(r['period']),
    clock: num(r['clock_sec']),
    offense: sideOf(r['offense_team_id']),
    down: num(r['down']),
    distance: num(r['distance']),
    ballOn: num(r['ball_on']),
    drive: num(r['drive_no']),
    kind: String(r['play_kind'] ?? ''),
    ...(opt(r['off_play']) ? { offPlay: opt(r['off_play'])! } : {}),
    ...(opt(r['audible_play']) ? { audible: opt(r['audible_play'])! } : {}),
    ...(opt(r['def_coverage']) ? { coverage: opt(r['def_coverage'])! } : {}),
    ...(opt(r['def_blitz']) ? { blitz: opt(r['def_blitz'])! } : {}),
    resultType: String(r['result_type']),
    yards: num(r['yards']),
    firstDown: num(r['first_down']) === 1,
    ...(opt(r['score_type']) ? { scoreType: opt(r['score_type'])! } : {}),
    ...(opt(r['turnover_type']) ? { turnover: opt(r['turnover_type'])! } : {}),
    ...(engineId(r['passer_id']) ? { passer: engineId(r['passer_id'])! } : {}),
    ...(engineId(r['target_id']) ? { target: engineId(r['target_id'])! } : {}),
    ...(engineId(r['carrier_id']) ? { carrier: engineId(r['carrier_id'])! } : {}),
    ...(engineId(r['defender_id']) ? { defender: engineId(r['defender_id'])! } : {}),
    ...(engineId(r['pressurer_id']) ? { pressurer: engineId(r['pressurer_id'])! } : {}),
    tacklers: (JSON.parse(String(r['tacklers_json'] ?? '[]')) as number[]).map((x) => `P${x}`),
    keyFactors: JSON.parse(String(r['key_factors_json'] ?? '[]')) as SavedPlay['keyFactors'],
    probabilities: JSON.parse(String(r['probs_json'] ?? '{}')) as SavedPlay['probabilities'],
    abilities: (
      JSON.parse(String(r['abilities_json'] ?? '[]')) as (
        [number, string, string] | { playerId: number; abilityId: string; hook: string }
      )[]
    ).map((a) =>
      Array.isArray(a)
        ? { playerId: `P${a[0]}`, abilityId: a[1], hook: a[2] }
        : { playerId: `P${a.playerId}`, abilityId: a.abilityId, hook: a.hook },
    ),
    epa: num(r['epa']),
    text: String(r['text_ja']),
    key: num(r['is_key']) === 1,
    score: { HOME: num(r['home_score']), AWAY: num(r['away_score']) },
  }));
  return {
    id: matchId,
    turnCode: String(m['turn_code']),
    home: String(m['home_abbr']),
    away: String(m['away_abbr']),
    homeScore: num(m['home_score']),
    awayScore: num(m['away_score']),
    overtime: num(m['overtime']) === 1,
    teams,
    players,
    drives,
    plays,
  };
}
