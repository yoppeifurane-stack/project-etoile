/**
 * The season in the save (docs/02 §5, docs/08 §13.1; T4-01): the current turn, new seasons and
 * their games, playoff games, the champion, the season lines the awards read and the awards.
 * @see docs/02_gdd.md §5, docs/08_data_model.md §7, §13.1
 */
import { AWARD_STATS, type Award, type PlayerLine } from '@etoile/core';
import type { SqlExecutor, SqlStatement } from './index.ts';
import { playerIdOf } from './world.ts';

export interface TurnState {
  readonly seasonId: number;
  readonly year: number;
  /** The year of the first season of the save (the schedule's rotation counts from it). */
  readonly firstYear: number;
  readonly turnIndex: number;
  readonly turnCode: string;
  readonly masterSeed: string;
}

/** @see docs/08 §13.1 */
export async function turnState(db: SqlExecutor): Promise<TurnState> {
  const [r] = await db.query(
    `SELECT m.current_season_id, m.turn_index, m.turn_code, m.master_seed, s.year,
            (SELECT MIN(year) FROM seasons) AS first_year
       FROM save_meta m JOIN seasons s ON s.season_id = m.current_season_id WHERE m.id = 1`,
  );
  if (!r) throw new Error('no game open');
  return {
    seasonId: Number(r['current_season_id']),
    year: Number(r['year']),
    firstYear: Number(r['first_year']),
    turnIndex: Number(r['turn_index']),
    turnCode: String(r['turn_code']),
    masterSeed: String(r['master_seed']),
  };
}

/** Moves the save to a turn. */
export function setTurnStatement(t: {
  readonly seasonId: number;
  readonly turnIndex: number;
  readonly turnCode: string;
}): SqlStatement {
  return {
    sql: `UPDATE save_meta SET current_season_id = ?, turn_index = ?, turn_code = ?,
            turn_stage = 'PREP' WHERE id = 1`,
    params: [t.seasonId, t.turnIndex, t.turnCode],
  };
}

export interface NewMatch {
  readonly turnCode: string;
  readonly kind: 'REGULAR' | 'PLAYOFF';
  /** Club abbreviations. */
  readonly home: string;
  readonly away: string;
  readonly seed: bigint;
  readonly neutral?: boolean;
}

/** The insert statements of games (clubs by abbreviation). */
export function matchStatements(seasonId: number, games: readonly NewMatch[]): SqlStatement[] {
  return games.map((g) => ({
    sql: `INSERT INTO matches (season_id, turn_code, kind, home_team_id, away_team_id, neutral,
            status, seed)
          VALUES (?, ?, ?, (SELECT team_id FROM teams WHERE abbr = ?),
                  (SELECT team_id FROM teams WHERE abbr = ?), ?, 'SCHEDULED', ?)`,
    params: [seasonId, g.turnCode, g.kind, g.home, g.away, g.neutral ? 1 : 0, g.seed.toString()],
  }));
}

/** A new season row (the cap and floor carried over) and its id. */
export async function newSeasonStatements(
  db: SqlExecutor,
  year: number,
  /** The cap's yearly growth (content/economy.json `cap.growth`, T4-05). */
  capGrowth = 0,
): Promise<{ seasonId: number; statements: SqlStatement[] }> {
  const [r] = await db.query('SELECT MAX(season_id) AS id FROM seasons');
  const seasonId = Number(r?.['id'] ?? 0) + 1;
  return {
    seasonId,
    statements: [
      {
        sql: `INSERT INTO seasons (season_id, league_id, year, salary_cap_m, cap_floor_m)
              SELECT ?, league_id, ?, ROUND(salary_cap_m * (1 + ?), 2), ROUND(cap_floor_m * (1 + ?), 2)
                FROM seasons WHERE season_id = ? - 1`,
        params: [seasonId, year, capGrowth, capGrowth, seasonId],
      },
      thinPlaysStatement(seasonId),
    ],
  };
}

/** Seasons whose saved plays keep every detail (the new one and the last ones, docs/08 §13.3). */
export const FULL_PLAY_SEASONS = 3;

/**
 * Thins the saved plays of old seasons (docs/08 §13.3, T7-02): in the regular-season games of a
 * season `FULL_PLAY_SEASONS` or more before `seasonId`, the plays that are not key plays keep their
 * row (the play-by-play and the drive chart) but lose the detail (the factors, the probabilities,
 * the abilities). Playoff games keep everything. Runs again harmlessly (only rows not yet thinned).
 */
export function thinPlaysStatement(seasonId: number): SqlStatement {
  return {
    sql: `UPDATE match_plays SET key_factors_json = NULL, probs_json = NULL, abilities_json = NULL
           WHERE is_key = 0 AND abilities_json IS NOT NULL AND match_id IN
                 (SELECT match_id FROM matches WHERE kind = 'REGULAR' AND season_id <= ?)`,
    params: [seasonId - FULL_PLAY_SEASONS],
  };
}

/** The champion and the runner-up of a season. */
export function championStatement(
  seasonId: number,
  champion: string,
  runnerUp: string,
): SqlStatement {
  return {
    sql: `UPDATE seasons SET champion_team_id = (SELECT team_id FROM teams WHERE abbr = ?),
            runner_up_team_id = (SELECT team_id FROM teams WHERE abbr = ?) WHERE season_id = ?`,
    params: [champion, runnerUp, seasonId],
  };
}

export interface SeasonGameRow {
  readonly id: number;
  readonly turnCode: string;
  readonly kind: string;
  readonly home: string;
  readonly away: string;
  readonly status: string;
  readonly homeScore?: number;
  readonly awayScore?: number;
}

/** A season's games (any season, not only the current one). */
export async function seasonGames(db: SqlExecutor, seasonId: number): Promise<SeasonGameRow[]> {
  const rows = await db.query(
    `SELECT m.match_id, m.turn_code, m.kind, h.abbr AS home, a.abbr AS away, m.status,
            m.home_score, m.away_score
       FROM matches m JOIN teams h ON h.team_id = m.home_team_id
       JOIN teams a ON a.team_id = m.away_team_id
      WHERE m.season_id = ? ORDER BY m.match_id`,
    [seasonId],
  );
  return rows.map((r) => ({
    id: Number(r['match_id']),
    turnCode: String(r['turn_code']),
    kind: String(r['kind']),
    home: String(r['home']),
    away: String(r['away']),
    status: String(r['status']),
    ...(r['home_score'] !== null ? { homeScore: Number(r['home_score']) } : {}),
    ...(r['away_score'] !== null ? { awayScore: Number(r['away_score']) } : {}),
  }));
}

const STAT_COLS = AWARD_STATS.filter((s) => s !== 'games');

/**
 * The players' stat lines of a season's games (docs/02 §5.5), one per player and club: the
 * regular season, or one turn's games (`turnCode`), or one game (`matchId`).
 */
export async function seasonPlayerLines(
  db: SqlExecutor,
  seasonId: number,
  only: { readonly turnCode?: string; readonly matchId?: number; readonly kind?: string } = {},
): Promise<(PlayerLine & { readonly createdSeasonId: number | null })[]> {
  const where = ['m.season_id = ?', "m.status = 'FINAL'"];
  const params: (string | number)[] = [seasonId];
  if (only.kind) (where.push('m.kind = ?'), params.push(only.kind));
  if (only.turnCode) (where.push('m.turn_code = ?'), params.push(only.turnCode));
  if (only.matchId !== undefined) (where.push('m.match_id = ?'), params.push(only.matchId));
  const rows = await db.query(
    `SELECT s.player_id, t.abbr, p.position, a.ovr, p.created_season_id,
            COUNT(*) AS games, ${STAT_COLS.map((c) => `SUM(s.${c}) AS ${c}`).join(', ')}
       FROM match_player_stats s JOIN matches m ON m.match_id = s.match_id
       JOIN teams t ON t.team_id = s.team_id
       JOIN players p ON p.player_id = s.player_id
       JOIN player_attributes a ON a.player_id = s.player_id
      WHERE ${where.join(' AND ')}
      GROUP BY s.player_id, s.team_id ORDER BY s.player_id, t.abbr`,
    params,
  );
  return rows.map((r) => ({
    id: `P${Number(r['player_id'])}`,
    team: String(r['abbr']),
    position: String(r['position']),
    ovr: Number(r['ovr']),
    createdSeasonId: r['created_season_id'] === null ? null : Number(r['created_season_id']),
    stats: Object.fromEntries([
      ['games', Number(r['games'])],
      ...STAT_COLS.map((c) => [c, Number(r[c] ?? 0)]),
    ]),
  }));
}

/** Games played per player in a season (the comeback award looks at the year before). */
export async function gamesPlayed(db: SqlExecutor, seasonId: number): Promise<Map<string, number>> {
  const rows = await db.query(
    `SELECT s.player_id, COUNT(*) AS n FROM match_player_stats s
       JOIN matches m ON m.match_id = s.match_id
      WHERE m.season_id = ? AND m.kind = 'REGULAR' GROUP BY s.player_id`,
    [seasonId],
  );
  return new Map(rows.map((r) => [`P${Number(r['player_id'])}`, Number(r['n'])]));
}

/** The insert statements of awards. */
export function awardStatements(seasonId: number, awards: readonly Award[]): SqlStatement[] {
  return awards.map((a) => ({
    sql: `INSERT INTO awards (season_id, type, week_no, rank, player_id, team_id, value_json)
          VALUES (?, ?, ?, ?, ?, (SELECT team_id FROM teams WHERE abbr = ?), ?)`,
    params: [
      seasonId,
      a.type,
      a.week ?? null,
      a.rank,
      a.player ? playerIdOf(a.player) : null,
      a.team,
      JSON.stringify({ value: a.value, ...(a.slot ? { slot: a.slot } : {}) }),
    ],
  }));
}

export interface AwardRow extends Award {
  readonly seasonId: number;
  readonly year: number;
  readonly playerName?: string;
  readonly position?: string;
}

/** A season's awards (or every season's, newest first), with the players' names. */
export async function loadAwards(db: SqlExecutor, seasonId?: number): Promise<AwardRow[]> {
  const rows = await db.query(
    `SELECT w.season_id, s.year, w.type, w.week_no, w.rank, w.player_id, t.abbr, w.value_json,
            p.first_name, p.last_name, p.position
       FROM awards w JOIN seasons s ON s.season_id = w.season_id
       LEFT JOIN teams t ON t.team_id = w.team_id
       LEFT JOIN players p ON p.player_id = w.player_id
      ${seasonId === undefined ? '' : 'WHERE w.season_id = ?'}
      ORDER BY w.season_id DESC, w.award_id`,
    seasonId === undefined ? [] : [seasonId],
  );
  return rows.map((r) => {
    const v = JSON.parse(String(r['value_json'] ?? '{}')) as { value?: number; slot?: string };
    return {
      seasonId: Number(r['season_id']),
      year: Number(r['year']),
      type: String(r['type']) as Award['type'],
      rank: Number(r['rank']),
      team: String(r['abbr'] ?? ''),
      value: v.value ?? 0,
      ...(v.slot ? { slot: v.slot } : {}),
      ...(r['week_no'] !== null ? { week: Number(r['week_no']) } : {}),
      ...(r['player_id'] !== null
        ? {
            player: `P${Number(r['player_id'])}`,
            playerName: `${String(r['first_name'])} ${String(r['last_name'])}`,
            position: String(r['position']),
          }
        : {}),
    };
  });
}
