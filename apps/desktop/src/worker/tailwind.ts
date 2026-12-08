/**
 * The learning's tailwind in a save (T19-05, ADR-025 B, docs/02 §17.2): the week's share drawn from
 * learning.db is kept once a week (`game_settings` `tailwind.week`: the turn, the answers, the
 * percent, and the attribute points it added so far). Only the user's club; the AI clubs have none.
 * @see docs/02_gdd.md §17.2
 */
import { turnPhase } from '@etoile/core';
import { turnState, type SqlExecutor, type SqlStatement, type TurnState } from '@etoile/persistence';
import type { TailwindView } from '../ipc/protocol.ts';

const KEY = 'tailwind.week';

/** The week's tailwind as kept. */
export interface TailwindWeek {
  readonly seasonId: number;
  readonly turnIndex: number;
  /** Graded right answers drawn for the week. */
  readonly answers: number;
  /** The week's practice experience rise, in %. */
  readonly pct: number;
  /** Attribute points the tailwind added this week so far. */
  readonly ups: number;
}

/** The week's tailwind, if this turn's was kept. @see docs/02 §17.2 */
export async function tailwindWeek(db: SqlExecutor, st: Pick<TurnState, 'seasonId' | 'turnIndex'>): Promise<TailwindWeek | undefined> {
  const [r] = await db.query('SELECT value FROM game_settings WHERE key = ?', [KEY]);
  const w = r ? (JSON.parse(String(r['value'])) as TailwindWeek) : undefined;
  return w && w.seasonId === st.seasonId && w.turnIndex === st.turnIndex ? w : undefined;
}

/** The statement that keeps the week's tailwind. */
export function tailwindStatement(w: TailwindWeek): SqlStatement {
  return { sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)', params: [KEY, JSON.stringify(w)] };
}

/** Whether this turn takes a week's tailwind: a turn with practice (not the offseason) not yet charged. */
export async function tailwindOpen(db: SqlExecutor, st: TurnState): Promise<boolean> {
  return turnPhase(st.turnCode) !== 'OFFSEASON' && !(await tailwindWeek(db, st));
}

/**
 * Keeps the week's share drawn from learning.db. Refused (false) when the turn has no practice or
 * already has its week's (the draw is then given back by the caller).
 * @see docs/02 §17.2, ADR-021 (no two-phase spend)
 */
export async function setTailwind(db: SqlExecutor, answers: number, pct: number): Promise<boolean> {
  const st = await turnState(db);
  if (!(await tailwindOpen(db, st))) return false;
  await db.execBatch([tailwindStatement({ seasonId: st.seasonId, turnIndex: st.turnIndex, answers: Math.max(0, Math.round(answers)), pct: Math.max(0, pct), ups: 0 })]);
  return true;
}

/** The week's tailwind for the home and the practice screen (absent in the offseason). @see docs/02 §17.2 */
export async function tailwindView(db: SqlExecutor, st?: TurnState): Promise<TailwindView | undefined> {
  const t = st ?? (await turnState(db));
  if (turnPhase(t.turnCode) === 'OFFSEASON') return undefined;
  const w = await tailwindWeek(db, t);
  return w ? { charged: true, pct: w.pct, answers: w.answers, ups: w.ups } : { charged: false, pct: 0, answers: 0, ups: 0 };
}
