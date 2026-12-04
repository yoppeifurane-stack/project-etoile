/**
 * Contracts in the save (T4-05): the active contracts with their seasons, the payroll and dead
 * money of a season, and the statements that sign, expire and release.
 * A contract covers the years start … start + years − 1 (the season's `year`).
 * @see docs/08_data_model.md §6, docs/02_gdd.md §8.4
 */
import type { SqlExecutor, SqlStatement } from './index.ts';

export interface ContractRow {
  readonly contractId: number;
  readonly playerId: number;
  readonly team: string;
  readonly teamId: number;
  readonly type: string;
  readonly startYear: number;
  readonly years: number;
  readonly salary: number;
  readonly guarantee: number;
}

/** Active contracts (all clubs, or one), by player. */
export async function activeContracts(db: SqlExecutor, team?: string): Promise<ContractRow[]> {
  const rows = await db.query(
    `SELECT c.contract_id, c.player_id, c.team_id, t.abbr, c.type, s.year, c.years, c.salary_m,
            c.guarantee_pct
       FROM contracts c JOIN teams t USING (team_id) JOIN seasons s ON s.season_id = c.start_season_id
      WHERE c.status = 'ACTIVE' ${team ? 'AND t.abbr = ?' : ''} ORDER BY c.player_id`,
    team ? [team] : [],
  );
  return rows.map((r) => ({
    contractId: Number(r['contract_id']),
    playerId: Number(r['player_id']),
    team: String(r['abbr']),
    teamId: Number(r['team_id']),
    type: String(r['type']),
    startYear: Number(r['year']),
    years: Number(r['years']),
    salary: Number(r['salary_m']),
    guarantee: Number(r['guarantee_pct']),
  }));
}

/** Seasons left including `year` (0 = the contract ended before this year). */
export const yearsLeft = (c: Pick<ContractRow, 'startYear' | 'years'>, year: number): number =>
  Math.max(0, c.startYear + c.years - year);

/** The cap and floor of a season. */
export async function seasonCap(
  db: SqlExecutor,
  seasonId: number,
): Promise<{ readonly cap: number; readonly floor: number }> {
  const [r] = await db.query('SELECT salary_cap_m, cap_floor_m FROM seasons WHERE season_id = ?', [
    seasonId,
  ]);
  return { cap: Number(r?.['salary_cap_m'] ?? 0), floor: Number(r?.['cap_floor_m'] ?? 0) };
}

/**
 * Dead money of a season by club abbreviation: the season's own rows and the `RELEASE_NEXT` rows
 * of the season before (kept on the season of the release, migration 0029).
 */
export async function deadMoney(db: SqlExecutor, seasonId: number): Promise<Map<string, number>> {
  const rows = await db.query(
    `SELECT t.abbr, SUM(d.amount_m) AS m FROM dead_cap d JOIN teams t USING (team_id)
      WHERE (d.season_id = ? AND d.reason <> 'RELEASE_NEXT')
         OR (d.season_id = ? - 1 AND d.reason = 'RELEASE_NEXT')
      GROUP BY t.abbr ORDER BY t.abbr`,
    [seasonId, seasonId],
  );
  return new Map(rows.map((r) => [String(r['abbr']), Number(r['m'])]));
}

export function signStatement(c: {
  readonly playerId: number;
  readonly teamId: number;
  readonly type: string;
  readonly seasonId: number;
  readonly years: number;
  readonly salary: number;
  readonly guarantee: number;
  readonly turnIndex: number;
}): SqlStatement {
  return {
    sql: `INSERT INTO contracts (player_id, team_id, type, start_season_id, years, salary_m,
            guarantee_pct, status, signed_turn_index) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
    params: [c.playerId, c.teamId, c.type, c.seasonId, c.years, c.salary, c.guarantee, c.turnIndex],
  };
}

export function endContractStatement(contractId: number, status: string): SqlStatement {
  return {
    sql: 'UPDATE contracts SET status = ? WHERE contract_id = ?',
    params: [status, contractId],
  };
}

export function deadCapStatement(
  teamId: number,
  seasonId: number,
  playerId: number,
  amount: number,
  reason: string,
): SqlStatement {
  return {
    sql: 'INSERT INTO dead_cap (team_id, season_id, player_id, amount_m, reason) VALUES (?, ?, ?, ?, ?)',
    params: [teamId, seasonId, playerId, amount, reason],
  };
}

/** A player leaves the club as a free agent. */
export function toFreeAgentStatements(playerId: number): SqlStatement[] {
  return [
    {
      sql: "UPDATE players SET status = 'FA', team_id = NULL, jersey_no = NULL WHERE player_id = ?",
      params: [playerId],
    },
    { sql: 'DELETE FROM depth_charts WHERE player_id = ?', params: [playerId] },
    { sql: 'DELETE FROM player_training WHERE player_id = ?', params: [playerId] },
  ];
}

export interface NegotiationRow {
  readonly id: number;
  readonly round: number;
  readonly status: string;
  readonly ask: number;
  readonly lastOffer?: {
    readonly salary: number;
    readonly years: number;
    readonly guarantee: number;
  };
}

/** This turn's re-signing talk with a player, if any. */
export async function negotiationOf(
  db: SqlExecutor,
  playerId: number,
  turnIndex: number,
): Promise<NegotiationRow | undefined> {
  const [r] = await db.query(
    `SELECT negotiation_id, round, status, ask_json, last_offer_json FROM negotiations
      WHERE player_id = ? AND turn_index = ? AND kind = 'RESIGN' ORDER BY negotiation_id DESC LIMIT 1`,
    [playerId, turnIndex],
  );
  if (!r) return undefined;
  return {
    id: Number(r['negotiation_id']),
    round: Number(r['round']),
    status: String(r['status']),
    ask: (JSON.parse(String(r['ask_json'])) as { salary: number }).salary,
    ...(r['last_offer_json']
      ? {
          lastOffer: JSON.parse(String(r['last_offer_json'])) as NegotiationRow['lastOffer'] &
            object,
        }
      : {}),
  };
}
