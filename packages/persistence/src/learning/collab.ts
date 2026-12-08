/**
 * Collab tickets and requests in learning.db (ADR-016, docs/02 §10.11, docs/08 §11, T12-08): the
 * points toward the next ticket, the tickets (each the partner's at the time it was earned), and a
 * request made from one of a ticket's three cards. Shared by every save; looks only.
 * @see docs/02_gdd.md §10.11, docs/08_data_model.md §11
 */
import { collabTodayPick, ticketsFrom, type CollabProposal, type CollabRarity, type CollabTodayPick } from '@etoile/learning';
import type { SqlExecutor, SqlStatement } from '../index.ts';
import { NO_PARTNER } from './profile.ts';

/**
 * The statements that credit learning points earned toward tickets (run in `recordReview`'s batch,
 * so a point is counted once): the carried rest, and a ticket per `perTicket`.
 */
export async function collabCredit(
  db: SqlExecutor,
  earned: number,
  a: { readonly now: string; readonly localDate: string },
  perTicket: number,
): Promise<SqlStatement[]> {
  if (earned <= 0) return [];
  const [p] = await db.query('SELECT points FROM collab_progress WHERE id = 1');
  const [pr] = await db.query('SELECT partner_character_key FROM learning_profile WHERE id = 1');
  const partner = pr?.['partner_character_key'];
  const next = ticketsFrom(Number(p?.['points'] ?? 0), earned, perTicket);
  const st: SqlStatement[] = [{ sql: 'UPDATE collab_progress SET points = ? WHERE id = 1', params: [next.points] }];
  for (let i = 0; i < next.tickets; i++)
    st.push({
      sql: 'INSERT INTO collab_tickets (partner_character_key, earned_at, local_date) VALUES (?, ?, ?)',
      params: [partner === undefined || partner === null || partner === '' || partner === NO_PARTNER ? null : partner, a.now, a.localDate],
    });
  return st;
}

export interface CollabTicket {
  readonly ticketId: number;
  /** The partner when it was earned (null: none then; the partner at the time of use). */
  readonly partner: string | null;
  readonly earnedAt: string;
}

export interface CollabRequestRow {
  readonly requestId: number;
  readonly ticketId: number;
  readonly partner: string;
  readonly guest: string;
  readonly scene: string;
  readonly costume: string;
  readonly pose: string;
  readonly framing: string;
  readonly rarity: CollabRarity;
  readonly fanService: number;
  readonly prompt: string;
  readonly createdAt: string;
  readonly artHash: string | null;
  readonly importedAt: string | null;
  readonly favorite: boolean;
}

export interface CollabState {
  /** Points toward the next ticket, and how many a ticket takes. */
  readonly points: number;
  readonly perTicket: number;
  /** Unused tickets, the oldest first. */
  readonly tickets: readonly CollabTicket[];
}

/** The points toward the next ticket and the unused tickets. */
export async function collabState(db: SqlExecutor, perTicket: number): Promise<CollabState> {
  const [p] = await db.query('SELECT points FROM collab_progress WHERE id = 1');
  const rows = await db.query('SELECT ticket_id, partner_character_key, earned_at FROM collab_tickets WHERE used_at IS NULL ORDER BY ticket_id');
  return {
    points: Number(p?.['points'] ?? 0),
    perTicket,
    tickets: rows.map((r) => ({
      ticketId: Number(r['ticket_id']),
      partner: r['partner_character_key'] === null || r['partner_character_key'] === undefined ? null : String(r['partner_character_key']),
      earnedAt: String(r['earned_at']),
    })),
  };
}

const toRequest = (r: Record<string, unknown>): CollabRequestRow => ({
  requestId: Number(r['request_id']),
  ticketId: Number(r['ticket_id']),
  partner: String(r['partner_character_key']),
  guest: String(r['guest_character_key']),
  scene: String(r['scene_key']),
  costume: String(r['costume_key']),
  pose: String(r['pose_key']),
  framing: String(r['framing_key']),
  rarity: String(r['rarity']) as CollabRarity,
  fanService: Number(r['fanservice']),
  prompt: String(r['prompt'] ?? ''),
  createdAt: String(r['created_at']),
  artHash: r['art_hash'] === null || r['art_hash'] === undefined ? null : String(r['art_hash']),
  importedAt: r['imported_at'] === null || r['imported_at'] === undefined ? null : String(r['imported_at']),
  favorite: Number(r['favorite']) === 1,
});

/** Every request, the latest first. */
export async function collabRequests(db: SqlExecutor): Promise<CollabRequestRow[]> {
  return (await db.query('SELECT * FROM collab_requests ORDER BY request_id DESC')).map(toRequest);
}

/** One request (undefined: none). */
export async function collabRequest(db: SqlExecutor, requestId: number): Promise<CollabRequestRow | undefined> {
  const [r] = await db.query('SELECT * FROM collab_requests WHERE request_id = ?', [requestId]);
  return r ? toRequest(r) : undefined;
}

/**
 * Uses a ticket for one of its cards: the request is written and the ticket marked used, in one
 * batch. The request's id, or null when the ticket is gone or already used.
 */
export async function useCollabTicket(
  db: SqlExecutor,
  ticketId: number,
  card: CollabProposal,
  fanService: number,
  prompt: string,
  now: string,
): Promise<number | null> {
  const [t] = await db.query('SELECT used_at FROM collab_tickets WHERE ticket_id = ?', [ticketId]);
  if (!t || t['used_at'] !== null) return null;
  await db.execBatch([
    { sql: 'UPDATE collab_tickets SET used_at = ? WHERE ticket_id = ? AND used_at IS NULL', params: [now, ticketId] },
    {
      sql: `INSERT INTO collab_requests (ticket_id, partner_character_key, guest_character_key, scene_key, costume_key, pose_key,
              framing_key, rarity, fanservice, prompt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [ticketId, card.partner, card.guest, card.scene, card.costume, card.pose, card.framing, card.rarity, fanService, prompt, now],
    },
  ]);
  const [r] = await db.query('SELECT request_id FROM collab_requests WHERE ticket_id = ?', [ticketId]);
  return r ? Number(r['request_id']) : null;
}

/** Keeps a request's prompt (made when its sheet is opened, T12-09). */
export async function setCollabPrompt(db: SqlExecutor, requestId: number, prompt: string): Promise<void> {
  await db.execBatch([{ sql: 'UPDATE collab_requests SET prompt = ? WHERE request_id = ?', params: [prompt, requestId] }]);
}

/** Records the picture imported for a request (`art/collab/<hash>`, T12-09); null takes it off. */
export async function setCollabArt(db: SqlExecutor, requestId: number, hash: string | null, now: string): Promise<void> {
  await db.execBatch([{ sql: 'UPDATE collab_requests SET art_hash = ?, imported_at = ? WHERE request_id = ?', params: [hash, hash ? now : null, requestId] }]);
}

/**
 * Fixes a finished picture as the home's background (T12-10); null takes the fixed one off (the
 * home then shows today's picture on a day the goal is met, else the stage's own picture).
 * One at a time.
 */
export async function setCollabFavorite(db: SqlExecutor, requestId: number | null): Promise<void> {
  const st: SqlStatement[] = [{ sql: 'UPDATE collab_requests SET favorite = 0 WHERE favorite <> 0' }];
  if (requestId !== null) st.push({ sql: 'UPDATE collab_requests SET favorite = 1 WHERE request_id = ? AND art_hash IS NOT NULL', params: [requestId] });
  await db.execBatch(st);
}

/** Today's picture as recorded (undefined: none picked today, or its picture was taken off). */
export async function collabToday(db: SqlExecutor, localDate: string): Promise<CollabTodayPick | undefined> {
  const [r] = await db.query(
    `SELECT t.request_id, t.line FROM collab_today t JOIN collab_requests q ON q.request_id = t.request_id
      WHERE t.local_date = ? AND q.art_hash IS NOT NULL`,
    [localDate],
  );
  return r ? { requestId: Number(r['request_id']), line: Number(r['line']) } : undefined;
}

/**
 * Picks today's picture once the day's goal is met (T12-10, docs/02 §10.11): a finished one with
 * the partner in it, kept for the day. `fresh` is true the first time (shown big then).
 */
export async function pickCollabToday(
  db: SqlExecutor,
  localDate: string,
  partner: string,
  lines: number,
): Promise<{ readonly pick: CollabTodayPick; readonly fresh: boolean } | null> {
  const kept = await collabToday(db, localDate);
  if (kept) return { pick: kept, fresh: false };
  const rows = await db.query('SELECT request_id, partner_character_key, guest_character_key FROM collab_requests WHERE art_hash IS NOT NULL');
  const pick = collabTodayPick(
    rows.map((r) => ({ requestId: Number(r['request_id']), partner: String(r['partner_character_key']), guest: String(r['guest_character_key']) })),
    partner,
    localDate,
    lines,
  );
  if (!pick) return null;
  await db.execBatch([{ sql: 'INSERT OR REPLACE INTO collab_today (local_date, request_id, line) VALUES (?, ?, ?)', params: [localDate, pick.requestId, pick.line] }]);
  return { pick, fresh: true };
}
