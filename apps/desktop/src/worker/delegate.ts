/**
 * Leaving things to Hélène (docs/02 §17.6, T21-05): per item — contract renewals, free agency, the
 * draft, practice and the depth chart — 「自分で」 or 「エレーヌに任せる」 (`game_settings`
 * `delegate.<ITEM>` = '1'). A delegated item is decided by the same functions the AI clubs use, and
 * what she did goes to the news (`news` kind `DELEGATE`). The main characters' contracts are never
 * decided for the GM (a decision card asks, T21-06). Doing an item oneself (a pick, a saved depth
 * chart or practice plan) takes it back.
 * @see docs/02_gdd.md §17.6
 */
import type { SqlExecutor, SqlStatement, TurnState } from '@etoile/persistence';
import { DELEGATE_ITEMS, type DelegateItem } from '../ipc/protocol.ts';

const key = (item: DelegateItem) => `delegate.${item}`;

/** The items left to her. @see docs/02 §17.6 */
export async function delegated(db: SqlExecutor): Promise<Set<DelegateItem>> {
  const rows = await db.query("SELECT key, value FROM game_settings WHERE key LIKE 'delegate.%'");
  const on = new Set(rows.filter((r) => String(r['value']) === '1').map((r) => String(r['key']).slice('delegate.'.length)));
  return new Set(DELEGATE_ITEMS.filter((i) => on.has(i)));
}

/** Every item, on or off (the settings). @see docs/02 §17.6 */
export async function delegation(db: SqlExecutor): Promise<Readonly<Record<DelegateItem, boolean>>> {
  const on = await delegated(db);
  return Object.fromEntries(DELEGATE_ITEMS.map((i) => [i, on.has(i)])) as Record<DelegateItem, boolean>;
}

/** The setting written. @see docs/02 §17.6 */
export function delegateStatement(item: DelegateItem, on: boolean): SqlStatement {
  return { sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)', params: [key(item), on ? '1' : '0'] };
}

/** The GM did the item: it is no longer hers. @see docs/02 §17.6 */
export async function takeBack(db: SqlExecutor, item: DelegateItem): Promise<void> {
  if ((await delegated(db)).has(item)) await db.execBatch([delegateStatement(item, false)]);
}

/** What she did for an item this turn, as news (only when she did something). @see docs/02 §17.6 */
export function delegateNews(st: TurnState, item: DelegateItem, names: readonly string[], extra: Readonly<Record<string, number>> = {}): SqlStatement[] {
  if (names.length === 0 && Object.keys(extra).length === 0 && item !== 'DEPTH' && item !== 'PRACTICE') return [];
  return [
    {
      sql: 'INSERT INTO news (season_id, turn_index, kind, importance, refs_json) VALUES (?, ?, ?, 2, ?)',
      params: [st.seasonId, st.turnIndex, 'DELEGATE', JSON.stringify({ turnCode: st.turnCode, item, names, ...extra })],
    },
  ];
}

/** The user's club's main characters (her contracts are always asked, T21-06). @see docs/02 §17.6 */
export async function userMains(db: SqlExecutor): Promise<Set<number>> {
  const rows = await db.query(
    "SELECT c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id WHERE c.role = 'MAIN' AND t.is_user = 1",
  );
  return new Set(rows.map((r) => Number(r['player_id'])));
}
