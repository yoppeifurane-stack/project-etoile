/**
 * Hooks for the layout check and the UI's screenshots (T12-11), in the development server only
 * (`import.meta.env.DEV`; not in a built app): collab tickets credited the usual way (learning
 * points toward the next ticket, `collabCredit`), so the ticket's cards, the request sheet and the
 * list can be reached without hundreds of answers; today's picture recorded as if the goal were met;
 * the intimate spots opened (T13-05: fan service 3, every main at level 4, the recovery facility at
 * level 4) so their invitations, scene and photos can be shot; a scene locked on the stage and a
 * letter (T15-03); a message after every answer and a promise on the home (T15-04); topics held
 * (T15-02: the talks and the spots cost them, T15-10); a short study session (T23-08).
 * @see docs/06_ui_ux.md §9, docs/02_gdd.md §10.11
 */
import { collabCredit, learningCalendar, type SqlExecutor } from '@etoile/persistence';
import { localDateOf } from '../learning/api.ts';
import { learningNumbers } from '../learning/setup.ts';
import { devMessagesNow } from '../learning/Messages.tsx';
import { devStudy } from '../learning/StudyTogether.tsx';

export interface DevHooks {
  /** Credits `n` tickets' worth of points to the learning partner; resolves to true when done. */
  grantCollabTickets(n: number): Promise<boolean>;
  /** Today's picture (T12-10) as if the day's goal were met: the first finished request, line 0. */
  pickCollabToday(): Promise<boolean>;
  /** The intimate spots open on the game (ADR-018): fan service 3, the mains at level 4, recovery Lv4. */
  openIntimateSpots(): Promise<boolean>;
  /** Puts `n` learning points in the wallet (T12-19), for the uses' player cards. */
  grantPoints(n: number): Promise<boolean>;
  /** A scene locked on the stage and a letter (T15-03): the team dinner with two mains; false while an event plays. */
  lockScene(): Promise<boolean>;
  /** Takes the locked scenes and the letters away again. */
  clearScenes(): Promise<boolean>;
  /** A message after every answer of a session (T15-04), until `messagesOff`. */
  messagesNow(): Promise<boolean>;
  messagesOff(): Promise<boolean>;
  /** The study sessions started from now take `n` cards at most (0: all), so their end can be reached (T23-08). */
  studyShort(n: number): Promise<boolean>;
  /** A promise on the home (T15-04): a main's outing to the cafe; `clearPromises` takes them away. */
  addPromise(): Promise<boolean>;
  clearPromises(): Promise<boolean>;
  /** Tops the held topics up to the cap (T15-02), so the talks and the intimate spots can be shot. */
  grantTopics(): Promise<boolean>;
  /** A decision card on the home (T21-06): the next season's O1 with the mains' contracts ending; `decisionOff` puts the save back. */
  decisionNow(): Promise<boolean>;
  decisionOff(): Promise<boolean>;
  /** The save's turn (a week; `save_meta.turn_index`), for the taps a week (T22-08); -1 without a game. */
  turnIndex(): Promise<number>;
}

/** What `decisionNow` changed, for `decisionOff`. */
let decisionUndo: { readonly season: number; readonly code: string; readonly index: number; readonly added: number; readonly years: readonly [number, number][] } | null = null;

/** Puts the hooks on `globalThis.__etoileDev` (the development server only). */
export function installDevHooks(learning: SqlExecutor | null | undefined, game?: SqlExecutor): void {
  if (!learning) return;
  /** The learning's today: the learning calendar's date (ADR-026). */
  const learningDay = async () => (await learningCalendar(learning, localDateOf(new Date()))).date;
  const hooks: DevHooks = {
    async grantCollabTickets(n) {
      const per = learningNumbers.collab.pointsPerTicket;
      const now = new Date();
      await learning.execBatch(await collabCredit(learning, per * n, { now: now.toISOString(), localDate: await learningDay() }, per));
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
      await learning.execBatch([{ sql: 'INSERT OR REPLACE INTO collab_today (local_date, request_id, line) VALUES (?, ?, 0)', params: [await learningDay(), Number(r['request_id'])] }]);
      return true;
    },
    async lockScene() {
      if (!game || (await game.query('SELECT 1 FROM pending_event')).length) return false;
      const mains = await game.query(
        "SELECT c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1 WHERE c.role = 'MAIN' ORDER BY c.player_id LIMIT 2",
      );
      if (mains.length < 2) return false;
      const cast = JSON.stringify({ A: `P${Number(mains[0]!['player_id'])}`, B: `P${Number(mains[1]!['player_id'])}` });
      const [cal] = await game.query('SELECT date, slot FROM calendar_state WHERE id = 1');
      await game.execBatch(
        ['LETTER', 'LOCKED'].map((state) => ({
          sql: "INSERT INTO scene_letters (event_id, cast_json, place, date, slot, state) VALUES ('auto_team_dinner', ?, NULL, ?, ?, ?)",
          params: [cast, String(cal?.['date'] ?? '2027-03-01'), String(cal?.['slot'] ?? 'DAY'), state],
        })),
      );
      return true;
    },
    async clearScenes() {
      if (!game) return false;
      await game.execBatch([{ sql: 'DELETE FROM scene_letters' }]);
      return true;
    },
    async messagesNow() {
      devMessagesNow(true);
      return true;
    },
    async messagesOff() {
      devMessagesNow(false);
      return true;
    },
    async studyShort(n) {
      devStudy.cards = Math.max(0, Math.floor(n));
      return true;
    },
    async addPromise() {
      if (!game) return false;
      const [m] = await game.query(
        "SELECT c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1 WHERE c.role = 'MAIN' AND p.status = 'ACTIVE' ORDER BY c.player_id LIMIT 1",
      );
      const [cal] = await game.query('SELECT date FROM calendar_state WHERE id = 1');
      if (!m || !cal) return false;
      await game.execBatch([
        { sql: "INSERT INTO promises (player_id, kind, target, made_date, expires) VALUES (?, 'OUTING', 'cafe', ?, '2099-12-31')", params: [Number(m['player_id']), String(cal['date'])] },
      ]);
      return true;
    },
    async grantTopics() {
      const [r] = await learning.query('SELECT COUNT(*) AS n FROM topics WHERE used_at IS NULL');
      const n = Math.max(0, learningNumbers.topics.cap - Number(r?.['n'] ?? 0));
      const now = new Date();
      const day = await learningDay();
      await learning.execBatch(
        Array.from({ length: n }, () => ({ sql: "INSERT INTO topics (earned_at, local_date, words) VALUES (?, ?, '[]')", params: [now.toISOString(), day] })),
      );
      return true;
    },
    async clearPromises() {
      if (!game) return false;
      await game.execBatch([{ sql: 'DELETE FROM promises' }]);
      return true;
    },
    async decisionNow() {
      if (!game || decisionUndo) return false;
      const [m] = await game.query('SELECT current_season_id, turn_code, turn_index FROM save_meta');
      const season = Number(m?.['current_season_id']);
      const [mx] = await game.query('SELECT MAX(season_id) AS s FROM seasons');
      const added = Number(mx?.['s']) + 1;
      const mains = await game.query(
        `SELECT k.contract_id, k.years FROM contracts k JOIN characters c ON c.player_id = k.player_id JOIN teams t ON t.team_id = k.team_id
          WHERE c.role = 'MAIN' AND t.is_user = 1 AND k.status = 'ACTIVE' ORDER BY k.contract_id`,
      );
      if (mains.length === 0) return false;
      decisionUndo = { season, code: String(m?.['turn_code']), index: Number(m?.['turn_index']), added, years: mains.map((r) => [Number(r['contract_id']), Number(r['years'])]) };
      await game.execBatch([
        { sql: 'INSERT INTO seasons (season_id, league_id, year, salary_cap_m, cap_floor_m) SELECT ?, league_id, year + 1, salary_cap_m, cap_floor_m FROM seasons WHERE season_id = ?', params: [added, season] },
        { sql: "UPDATE save_meta SET current_season_id = ?, turn_code = 'O1'", params: [added] },
        ...mains.map((r) => ({
          sql: 'UPDATE contracts SET years = (SELECT year FROM seasons WHERE season_id = ?) - (SELECT year FROM seasons WHERE season_id = contracts.start_season_id) WHERE contract_id = ?',
          params: [added, Number(r['contract_id'])],
        })),
      ]);
      return true;
    },
    async decisionOff() {
      if (!game || !decisionUndo) return false;
      const u = decisionUndo;
      decisionUndo = null;
      await game.execBatch([
        { sql: 'UPDATE save_meta SET current_season_id = ?, turn_code = ?, turn_index = ?', params: [u.season, u.code, u.index] },
        { sql: 'DELETE FROM seasons WHERE season_id = ?', params: [u.added] },
        ...u.years.map(([id, years]) => ({ sql: 'UPDATE contracts SET years = ? WHERE contract_id = ?', params: [years, id] })),
      ]);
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
    async turnIndex() {
      if (!game) return -1;
      const [r] = await game.query('SELECT turn_index FROM save_meta LIMIT 1');
      return r ? Number(r['turn_index']) : -1;
    },
  };
  (globalThis as { __etoileDev?: DevHooks }).__etoileDev = hooks;
}
