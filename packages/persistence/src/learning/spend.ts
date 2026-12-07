/**
 * The two-phase spend of learning points across learning.db and a save (T5-04): the wallet is
 * debited PENDING with a `ref`, the save records the same `ref` APPLIED with the effect in one
 * transaction, then the wallet entry is CONFIRMED. On start (or when a game is opened), PENDING
 * entries of that game are settled against the save: APPLIED → CONFIRMED, missing → CANCELLED
 * and refunded. A confirmed spend is final, like any other action in the game.
 * @see docs/08_data_model.md §11.1
 */
import type { WalletType } from '@etoile/learning';
import type { SqlExecutor, SqlStatement } from '../index.ts';

/** A game's key in learning.db (`wallet_ledger.save_slot`): its seed and when it was made. */
export async function gameKey(save: SqlExecutor): Promise<string> {
  const [row] = await save.query('SELECT master_seed, created_at FROM save_meta WHERE id = 1');
  if (!row) throw new Error('no game in the save');
  return `${String(row['master_seed'])}@${String(row['created_at'])}`;
}

/** A use of points in a game (docs/02 §10.6). */
export interface Spend {
  readonly ref: string;
  /** 'PT' (the one kind of points since T12-19), or étoiles. */
  readonly type: WalletType;
  readonly amount: number;
  readonly action: string;
  readonly target: unknown;
  readonly now: string;
}

/** Phase 1: debits the wallet, PENDING. False when the balance is short. */
export async function beginSpend(learn: SqlExecutor, sp: Spend, key: string): Promise<boolean> {
  const [w] = await learn.query('SELECT balance FROM wallet WHERE point_type = ?', [sp.type]);
  if (Number(w?.['balance'] ?? 0) + 1e-9 < sp.amount) return false;
  await learn.execBatch([
    { sql: 'UPDATE wallet SET balance = balance - ? WHERE point_type = ?', params: [sp.amount, sp.type] },
    {
      sql: `INSERT INTO wallet_ledger (at, point_type, delta, reason, save_slot, ref, status) VALUES (?, ?, ?, 'SPEND', ?, ?, 'PENDING')`,
      params: [sp.now, sp.type, -sp.amount, key, sp.ref],
    },
  ]);
  return true;
}

/** Phase 2's record in the save: goes in the same batch as the effect. */
export async function spendRecord(save: SqlExecutor, sp: Spend): Promise<SqlStatement> {
  const [m] = await save.query('SELECT user_team_id, current_season_id, turn_index FROM save_meta WHERE id = 1');
  if (!m) throw new Error('no game in the save');
  return {
    sql: `INSERT INTO learning_spends (ref, team_id, season_id, turn_index, point_type, amount, action, target_json, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'APPLIED')`,
    params: [sp.ref, m['user_team_id']!, m['current_season_id']!, m['turn_index']!, sp.type, sp.amount, sp.action, JSON.stringify(sp.target ?? null)],
  };
}

/** Phase 3. */
export async function confirmSpend(learn: SqlExecutor, ref: string): Promise<void> {
  await learn.execBatch([{ sql: `UPDATE wallet_ledger SET status = 'CONFIRMED' WHERE ref = ? AND status = 'PENDING'`, params: [ref] }]);
}

/**
 * The three phases: false (nothing done) when the balance is short. If the save's batch fails,
 * the debit is cancelled at once.
 */
export async function spendPoints(learn: SqlExecutor, save: SqlExecutor, sp: Spend, effect: readonly SqlStatement[]): Promise<boolean> {
  const key = await gameKey(save);
  if (!(await beginSpend(learn, sp, key))) return false;
  try {
    await save.execBatch([...effect, await spendRecord(save, sp)]);
  } catch (e) {
    await reconcileSpends(learn, save);
    throw e;
  }
  await confirmSpend(learn, sp.ref);
  return true;
}

/**
 * Settles the open game's PENDING spends (on start, or when a game is opened): APPLIED in the
 * save → CONFIRMED; not there → CANCELLED and the points back. Returns how many of each.
 * @see docs/08 §11.1 step 4
 */
export async function reconcileSpends(learn: SqlExecutor, save: SqlExecutor): Promise<{ confirmed: number; cancelled: number }> {
  const key = await gameKey(save);
  const pending = await learn.query(`SELECT ref, point_type, delta FROM wallet_ledger WHERE status = 'PENDING' AND save_slot = ? ORDER BY entry_id`, [key]);
  let confirmed = 0;
  let cancelled = 0;
  const st: SqlStatement[] = [];
  for (const p of pending) {
    const ref = String(p['ref']);
    const [applied] = await save.query(`SELECT 1 AS x FROM learning_spends WHERE ref = ? AND status = 'APPLIED'`, [ref]);
    if (applied) {
      st.push({ sql: `UPDATE wallet_ledger SET status = 'CONFIRMED' WHERE ref = ?`, params: [ref] });
      confirmed++;
    } else {
      st.push(
        { sql: `UPDATE wallet_ledger SET status = 'CANCELLED' WHERE ref = ?`, params: [ref] },
        // A spend of before T12-19 (IT, TD, MP) is refunded in the one kind of points (ADR-019).
        { sql: 'UPDATE wallet SET balance = balance - ? WHERE point_type = ?', params: [Number(p['delta']), String(p['point_type']) === 'ETOILE' ? 'ETOILE' : 'PT'] },
      );
      cancelled++;
    }
  }
  if (st.length > 0) await learn.execBatch(st);
  return { confirmed, cancelled };
}
