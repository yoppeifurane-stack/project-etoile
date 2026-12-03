/**
 * What a week leaves behind (docs/08 §13.1; T4-02): injuries that last across turns and the
 * chemistry after the games. Statements, so that the week is written in one transaction.
 * @see docs/08_data_model.md §13.1
 */
import { pairKey, type InjuryRecord, type Position } from '@etoile/engine';
import type { SqlExecutor, SqlStatement } from './index.ts';
import { chemistryKind, playerIdOf } from './world.ts';

/** Weeks out → severity (docs/08 §4 `injuries.severity`). */
export function injurySeverity(weeks: number): string {
  if (weeks >= 99) return 'SEASON';
  if (weeks >= 7) return 'LONG';
  if (weeks >= 3) return 'MID';
  if (weeks >= 1) return 'SHORT';
  return 'MINOR';
}

/**
 * The turn a player injured at `turnIndex` plays again: out for `weeks` turns from the next one
 * (the headless season counts the same way). A season-ending injury heals at the next O1.
 */
export function returnTurn(turnIndex: number, weeks: number, turnsPerYear: number): number {
  if (weeks >= 99) return (Math.floor(turnIndex / turnsPerYear) + 1) * turnsPerYear;
  return turnIndex + weeks + 1;
}

/** The injuries of a game (those that miss at least one week). */
export function injuryStatements(
  seasonId: number,
  turnIndex: number,
  matchId: number,
  injuries: readonly InjuryRecord[],
  turnsPerYear: number,
): SqlStatement[] {
  return injuries
    .filter((i) => i.weeks > 0)
    .map((i) => ({
      sql: `INSERT INTO injuries (player_id, match_id, season_id, turn_index, body_part, severity,
              weeks_out, return_turn_index) VALUES (?, ?, ?, ?, 'UNSPECIFIED', ?, ?, ?)`,
      params: [
        playerIdOf(i.playerId),
        matchId,
        seasonId,
        turnIndex,
        injurySeverity(i.weeks),
        i.weeks,
        returnTurn(turnIndex, i.weeks, turnsPerYear),
      ],
    }));
}

/** Week start: the injuries healed by this turn. */
export function healStatement(turnIndex: number): SqlStatement {
  return {
    sql: 'UPDATE injuries SET resolved = 1 WHERE resolved = 0 AND return_turn_index <= ?',
    params: [turnIndex],
  };
}

export interface ActiveInjury {
  readonly player: string;
  readonly severity: string;
  readonly weeksLeft: number;
}

/** The players out at the current turn (engine ids), with the weeks left. */
export async function activeInjuries(db: SqlExecutor): Promise<Map<string, ActiveInjury>> {
  const rows = await db.query(
    `SELECT i.player_id, i.severity, MAX(i.return_turn_index) - m.turn_index AS left_turns
       FROM injuries i, save_meta m
      WHERE m.id = 1 AND i.resolved = 0 AND i.return_turn_index > m.turn_index
      GROUP BY i.player_id ORDER BY i.player_id`,
  );
  return new Map(
    rows.map((r) => {
      const player = `P${Number(r['player_id'])}`;
      return [
        player,
        { player, severity: String(r['severity']), weeksLeft: Number(r['left_turns']) },
      ];
    }),
  );
}

/** The chemistry of a club after its game (upserts, docs/04 §11). */
export function chemistryStatements(
  values: Readonly<Record<string, number>>,
  positionOf: ReadonlyMap<string, Position>,
  turnIndex: number,
): SqlStatement[] {
  const out: SqlStatement[] = [];
  for (const k of Object.keys(values).sort()) {
    const [a, b] = k.split('|') as [string, string];
    const [pa, pb] = [positionOf.get(a), positionOf.get(b)];
    if (!pa || !pb || pairKey(a, b) !== k) continue;
    const [ia, ib] = [playerIdOf(a), playerIdOf(b)];
    const [lo, hi] = ia < ib ? [ia, ib] : [ib, ia];
    const kind = ia < ib ? chemistryKind(pa, pb) : chemistryKind(pb, pa);
    out.push({
      sql: `INSERT INTO chemistry (player_a_id, player_b_id, kind, value, updated_turn_index)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (player_a_id, player_b_id, kind)
            DO UPDATE SET value = excluded.value, updated_turn_index = excluded.updated_turn_index`,
      params: [lo, hi, kind, values[k]!, turnIndex],
    });
  }
  return out;
}
