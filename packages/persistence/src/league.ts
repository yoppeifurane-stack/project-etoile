/**
 * Reading the league of the open save (T3-04): the clubs with their division and conference,
 * and the season's games. The standings are computed from these by core.
 * @see docs/08_data_model.md, docs/06_ui_ux.md §3, §4.1
 */
import type { SqlExecutor, SqlStatement } from './index.ts';
import { playerIdOf, type SavedPlan } from './world.ts';
import type { MatchResult, PlayRecord } from '@etoile/engine';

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

/** What the roster and the card show besides the snapshot (docs/06 §4.2–4.4, T3-05). */
export interface PlayerBio {
  /** Engine id (`P<player_id>`). */
  readonly id: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly birthYear: number;
  readonly jersey?: number;
  readonly region: string;
  readonly nativeLang: string;
  readonly heightCm: number;
  readonly weightKg: number;
  readonly handedness: string;
  readonly morale: number;
  readonly seasonFatigue: number;
}

/** The active players of a club, by engine id. */
export async function playerBios(db: SqlExecutor, abbr: string): Promise<Map<string, PlayerBio>> {
  const rows = await db.query(
    `SELECT p.player_id, p.first_name, p.last_name, p.birth_year, p.jersey_no, p.region,
            p.native_lang, p.height_cm, p.weight_kg, p.handedness, p.morale, p.season_fatigue
       FROM players p JOIN teams t ON t.team_id = p.team_id
      WHERE t.abbr = ? AND p.status = 'ACTIVE' ORDER BY p.player_id`,
    [abbr],
  );
  return new Map(
    rows.map((r) => {
      const id = `P${Number(r['player_id'])}`;
      return [
        id,
        {
          id,
          firstName: String(r['first_name']),
          lastName: String(r['last_name']),
          birthYear: Number(r['birth_year']),
          ...(r['jersey_no'] !== null ? { jersey: Number(r['jersey_no']) } : {}),
          region: String(r['region']),
          nativeLang: String(r['native_lang']),
          heightCm: Number(r['height_cm']),
          weightKg: Number(r['weight_kg']),
          handedness: String(r['handedness']),
          morale: Number(r['morale']),
          seasonFatigue: Number(r['season_fatigue']),
        },
      ];
    }),
  );
}

/**
 * Replaces a club's depth chart (docs/06 §4.2, T3-06) in one transaction. Player ids are engine
 * ids (`P<n>`); every slot list is written in order. @see docs/08 depth_charts
 */
export async function saveDepth(
  db: SqlExecutor,
  abbr: string,
  depth: Readonly<Record<string, readonly string[] | undefined>>,
): Promise<void> {
  const [team] = await db.query('SELECT team_id FROM teams WHERE abbr = ?', [abbr]);
  if (!team) throw new Error(`no club ${abbr} in the save`);
  const tid = Number(team['team_id']);
  const statements: SqlStatement[] = [
    { sql: 'DELETE FROM depth_charts WHERE team_id = ?', params: [tid] },
  ];
  for (const [slot, ids] of Object.entries(depth).sort(([a], [b]) => (a < b ? -1 : 1)))
    (ids ?? []).forEach((id, k) => {
      const m = /^P(\d+)$/.exec(id);
      if (!m) throw new Error(`not a player id: ${id}`);
      statements.push({
        sql: 'INSERT INTO depth_charts (team_id, slot, depth, player_id) VALUES (?, ?, ?, ?)',
        params: [tid, slot, k + 1, Number(m[1])],
      });
    });
  await db.execBatch(statements);
}

/**
 * Replaces a club's playbook for one side (docs/06 §4.5, T3-07): one row per play the user has
 * set (on/off and weight 1–5). A play without a row keeps its content weight.
 */
export async function savePlaybook(
  db: SqlExecutor,
  abbr: string,
  side: 'offense' | 'defense',
  entries: Readonly<Record<string, { readonly enabled: boolean; readonly weight: number }>>,
): Promise<void> {
  const [team] = await db.query('SELECT team_id FROM teams WHERE abbr = ?', [abbr]);
  if (!team) throw new Error(`no club ${abbr} in the save`);
  const tid = Number(team['team_id']);
  const code = side === 'defense' ? 'DEFENSE' : 'OFFENSE';
  const statements: SqlStatement[] = [
    { sql: 'DELETE FROM team_playbooks WHERE team_id = ? AND side = ?', params: [tid, code] },
  ];
  for (const [id, e] of Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!Number.isInteger(e.weight) || e.weight < 1 || e.weight > 5)
      throw new Error(`weight 1–5 for ${id}: ${e.weight}`);
    statements.push({
      sql: 'INSERT INTO team_playbooks (team_id, side, play_id, enabled, weight) VALUES (?, ?, ?, ?, ?)',
      params: [tid, code, id, e.enabled ? 1 : 0, e.weight],
    });
  }
  await db.execBatch(statements);
}

const BLITZ_RATES = new Set([0.1, 0.22, 0.35, 0.5]);

/**
 * Saves a club's game plan (docs/02 §9.4, docs/06 §4.6; T3-08b): the standing plan, or the plan for
 * one opponent. Replaces the earlier row of the same kind. Checks the ranges of docs/02 §9.4.
 */
export async function savePlan(
  db: SqlExecutor,
  abbr: string,
  plan: SavedPlan,
  opponent?: string,
): Promise<void> {
  const o = plan.plan;
  if (o) {
    if (!Number.isInteger(o.passRatio) || o.passRatio < 30 || o.passRatio > 70)
      throw new Error(`passRatio 30–70: ${o.passRatio}`);
    if (o.featured.length > 2) throw new Error('at most two featured players');
  }
  if (plan.defensePlan && !BLITZ_RATES.has(plan.defensePlan.blitzRate))
    throw new Error(`blitzRate: ${plan.defensePlan.blitzRate}`);
  const ids = await db.query(
    `SELECT t.team_id, (SELECT team_id FROM teams WHERE abbr = ?) AS opp,
            (SELECT turn_index FROM save_meta) AS turn
       FROM teams t WHERE t.abbr = ?`,
    [opponent ?? null, abbr],
  );
  const r = ids[0];
  if (!r) throw new Error(`no club ${abbr} in the save`);
  if (opponent !== undefined && r['opp'] === null) throw new Error(`no club ${opponent}`);
  const tid = Number(r['team_id']);
  const opp = opponent === undefined ? null : Number(r['opp']);
  await db.execBatch([
    {
      sql:
        opp === null
          ? 'DELETE FROM gameplans WHERE team_id = ? AND match_id IS NULL AND opponent_team_id IS NULL'
          : 'DELETE FROM gameplans WHERE team_id = ? AND match_id IS NULL AND opponent_team_id = ?',
      params: opp === null ? [tid] : [tid, opp],
    },
    {
      sql: 'INSERT INTO gameplans (team_id, match_id, opponent_team_id, plan_json, updated_turn_index) VALUES (?, NULL, ?, ?, ?)',
      params: [tid, opp, JSON.stringify(plan), Number(r['turn'] ?? 0)],
    },
  ]);
}

/** A saved player id, or null (ids that are not saved players: none in a saved match). */
const pid = (id: string | undefined) => (id === undefined ? null : playerIdOf(id));

/**
 * Writes a played game (docs/08 `matches`, `match_plays`; T3-09c): the score, FINAL, the engine
 * version and checksum, and with `plays` every play (the user's games, for the match result
 * screen). Fails if the game is not SCHEDULED (a game is played once).
 */
export async function saveMatchResult(
  db: SqlExecutor,
  matchId: number,
  result: MatchResult,
  options: { readonly plays?: boolean } = {},
): Promise<void> {
  const [m] = await db.query(
    'SELECT status, home_team_id, away_team_id FROM matches WHERE match_id = ?',
    [matchId],
  );
  if (!m) throw new Error(`no match ${matchId}`);
  if (m['status'] !== 'SCHEDULED') throw new Error(`match ${matchId} is ${String(m['status'])}`);
  const team = { HOME: Number(m['home_team_id']), AWAY: Number(m['away_team_id']) };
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
  ];
  if (options.plays)
    for (const p of result.plays)
      statements.push({
        sql: `INSERT INTO match_plays (match_id, play_no, period, clock_sec, offense_team_id, down,
                distance, ball_on, off_formation, off_play, audible_play, def_front, def_coverage,
                def_blitz, disguised_as, result_type, yards, first_down, score_type, turnover_type,
                passer_id, target_id, carrier_id, defender_id, pressurer_id, tacklers_json,
                key_factors_json, probs_json, abilities_json, epa, text_ja, is_key)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        params: playRow(matchId, team, p),
      });
  await db.execBatch(statements);
}

function playRow(matchId: number, team: Record<'HOME' | 'AWAY', number>, p: PlayRecord) {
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
    JSON.stringify(p.keyFactors),
    JSON.stringify(p.probabilities),
    JSON.stringify(p.abilities.map((a) => ({ ...a, playerId: playerIdOf(a.playerId) }))),
    p.text,
    p.isKeyPlay ? 1 : 0,
  ];
}
