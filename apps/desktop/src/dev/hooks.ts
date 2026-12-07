/**
 * Hooks for the layout check and the UI's screenshots (T12-11), in the development server only
 * (`import.meta.env.DEV`; not in a built app): collab tickets credited the usual way (learning
 * points toward the next ticket, `collabCredit`), so the ticket's cards, the request sheet and the
 * list can be reached without hundreds of answers; today's picture recorded as if the goal were met;
 * the intimate spots opened (T13-05: fan service 3, every main at level 4, the recovery facility at
 * level 4) so their invitations, scene and photos can be shot.
 * @see docs/06_ui_ux.md §9, docs/02_gdd.md §10.11
 */
import { collabCredit, type SqlExecutor } from '@etoile/persistence';
import { localDateOf } from '../learning/api.ts';
import { learningNumbers } from '../learning/setup.ts';

export interface DevHooks {
  /** Credits `n` tickets' worth of points to the learning partner; resolves to true when done. */
  grantCollabTickets(n: number): Promise<boolean>;
  /** Today's picture (T12-10) as if the day's goal were met: the first finished request, line 0. */
  pickCollabToday(): Promise<boolean>;
  /** The intimate spots open on the game (ADR-018): fan service 3, the mains at level 4, recovery Lv4. */
  openIntimateSpots(): Promise<boolean>;
  /** Puts `n` learning points in the wallet (T12-19), for the uses' player cards. */
  grantPoints(n: number): Promise<boolean>;
}

/** Puts the hooks on `globalThis.__etoileDev` (the development server only). */
export function installDevHooks(learning: SqlExecutor | null | undefined, game?: SqlExecutor): void {
  if (!learning) return;
  const hooks: DevHooks = {
    async grantCollabTickets(n) {
      const per = learningNumbers.collab.pointsPerTicket;
      const now = new Date();
      await learning.execBatch(await collabCredit(learning, per * n, { now: now.toISOString(), localDate: localDateOf(now) }, per));
      return true;
    },
    async grantPoints(n) {
      await learning.execBatch([
        { sql: "INSERT INTO wallet (point_type, balance, lifetime_earned) VALUES ('PT', ?, ?) ON CONFLICT(point_type) DO UPDATE SET balance = balance + excluded.balance, lifetime_earned = lifetime_earned + excluded.lifetime_earned", params: [n, n] },
      ]);
      return true;
    },
    async pickCollabToday() {
      const [r] = await learning.query('SELECT request_id FROM collab_requests WHERE art_hash IS NOT NULL ORDER BY request_id LIMIT 1');
      if (!r) return false;
      await learning.execBatch([{ sql: 'INSERT OR REPLACE INTO collab_today (local_date, request_id, line) VALUES (?, ?, 0)', params: [localDateOf(new Date()), Number(r['request_id'])] }]);
      return true;
    },
    async openIntimateSpots() {
      if (!game) return false;
      await game.execBatch([
        { sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('fanService', '3')" },
        {
          sql: `INSERT OR REPLACE INTO relationships (player_id, points, level)
                SELECT c.player_id, 100, 4 FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id
                 WHERE c.role = 'MAIN' AND t.is_user = 1`,
        },
        { sql: "UPDATE facilities SET level = 4, upgrading_to = NULL, complete_turn_index = NULL WHERE kind = 'RECOVERY'" },
      ]);
      return true;
    },
  };
  (globalThis as { __etoileDev?: DevHooks }).__etoileDev = hooks;
}
