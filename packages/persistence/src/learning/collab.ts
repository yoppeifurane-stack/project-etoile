/**
 * Collab tickets and requests in learning.db (ADR-016, docs/02 §10.11, docs/08 §11, T12-08): the
 * points toward the next ticket, the tickets (each the partner's at the time it was earned), and a
 * request made from one of a ticket's three cards. Shared by every save; looks only.
 * @see docs/02_gdd.md §10.11, docs/08_data_model.md §11
 */
import { ticketsFrom, type CollabProposal, type CollabRarity } from '@etoile/learning';
import type { SqlExecutor, SqlStatement } from '../index.ts';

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
      params: [partner === undefined || partner === '' ? null : partner, a.now, a.localDate],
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
