/**
 * Reading the league of the open save (T3-04): the clubs with their division and conference,
 * and the season's games. The standings are computed from these by core.
 * @see docs/08_data_model.md, docs/06_ui_ux.md §3, §4.1
 */
import type { SqlExecutor } from './index.ts';

export interface LeagueClub {
  /** League id (e.g. LVE). */
  readonly abbr: string;
  readonly name: string;
  readonly city: string;
  readonly nickname: string;
  readonly division: string;
  readonly divisionName: string;
  readonly conference: string;
  readonly colors: { readonly primary: string; readonly secondary: string };
  readonly user: boolean;
}

/** Every club, in division order then by id. */
export async function leagueClubs(db: SqlExecutor): Promise<LeagueClub[]> {
  const rows = await db.query(
    `SELECT t.abbr, t.city, t.nickname, t.color_primary, t.color_secondary, t.is_user,
            d.code AS division, d.name AS division_name, c.code AS conference
       FROM teams t JOIN divisions d ON d.division_id = t.division_id
       JOIN conferences c ON c.conference_id = d.conference_id
      ORDER BY d.division_id, t.abbr`,
  );
  return rows.map((r) => ({
    abbr: String(r['abbr']),
    name: `${String(r['city'])} ${String(r['nickname'])}`,
    city: String(r['city']),
    nickname: String(r['nickname']),
    division: String(r['division']),
    divisionName: String(r['division_name']),
    conference: String(r['conference']),
    colors: { primary: String(r['color_primary']), secondary: String(r['color_secondary']) },
    user: Number(r['is_user']) === 1,
  }));
}

export interface SeasonMatch {
  readonly id: number;
  /** W1–W18, PO1–PO4. */
  readonly turnCode: string;
  readonly kind: string;
  readonly home: string;
  readonly away: string;
  readonly status: string;
  readonly seed: string;
  readonly homeScore?: number;
  readonly awayScore?: number;
}

/** The current season's games in week order (the open save's season). */
export async function seasonMatches(db: SqlExecutor): Promise<SeasonMatch[]> {
  const rows = await db.query(
    `SELECT m.match_id, m.turn_code, m.kind, h.abbr AS home, a.abbr AS away, m.status, m.seed,
            m.home_score, m.away_score
       FROM matches m JOIN teams h ON h.team_id = m.home_team_id
       JOIN teams a ON a.team_id = m.away_team_id
      WHERE m.season_id = (SELECT current_season_id FROM save_meta WHERE id = 1)
      ORDER BY m.match_id`,
  );
  return rows.map((r) => ({
    id: Number(r['match_id']),
    turnCode: String(r['turn_code']),
    kind: String(r['kind']),
    home: String(r['home']),
    away: String(r['away']),
    status: String(r['status']),
    seed: String(r['seed']),
    ...(r['home_score'] !== null ? { homeScore: Number(r['home_score']) } : {}),
    ...(r['away_score'] !== null ? { awayScore: Number(r['away_score']) } : {}),
  }));
}
