/**
 * The goals in the worker (T19-01, docs/02 §17.1): the season's goal kept in `season_goals`, its
 * progress read from the season's games, met as soon as it is (the BIG ceremony on the home once),
 * and at the year's change the result, the reward (the owner's money and the club's popularity)
 * and the next season's goal. The tiers and the progress are core's pure functions.
 * @see docs/02_gdd.md §17.1
 */
import { goalForSeasonIndex, goalProgress, goalReward, nextGoalTier, type GoalProgress, type GoalReward, type GoalTier, type GoalsConfig, type SeasonGoal, type GoalRecord } from '@etoile/core';
import { turnState, type SqlExecutor, type SqlStatement } from '@etoile/persistence';
import { content } from './content.ts';
import { seasonTable } from './week.ts';

/** The numbers (content/goals.json). */
export const goalsConfig = (): GoalsConfig => content().goals as GoalsConfig;

interface GoalRow extends SeasonGoal {
  readonly rewarded: boolean;
  readonly shown: boolean;
}

async function goalRows(db: SqlExecutor): Promise<GoalRow[]> {
  return (await db.query('SELECT year, tier, result, playoffs, rewarded, shown FROM season_goals ORDER BY year')).map((r) => ({
    year: Number(r['year']),
    tier: String(r['tier']) as GoalTier,
    ...(r['result'] !== null && r['result'] !== undefined ? { result: String(r['result']) as 'MET' | 'MISSED' } : {}),
    ...(r['playoffs'] !== null && r['playoffs'] !== undefined ? { playoffs: Number(r['playoffs']) === 1 } : {}),
    rewarded: Number(r['rewarded']) === 1,
    shown: Number(r['shown']) === 1,
  }));
}

/**
 * The goal of `year`, made when missing: after the season before's (its result), else (a new game,
 * a save from before T19-01) by the seasons played.
 * @see docs/02 §17.1
 */
export async function ensureGoal(db: SqlExecutor, year: number, firstYear: number): Promise<GoalRow> {
  const rows = await goalRows(db);
  const kept = rows.find((r) => r.year === year);
  if (kept) return kept;
  const before = rows.filter((r) => r.year < year);
  const prev = before.at(-1);
  const tier = prev && prev.year === year - 1 && prev.result ? nextGoalTier(prev, before.slice(0, -1), goalsConfig()) : goalForSeasonIndex(year - firstYear, goalsConfig());
  await db.execBatch([{ sql: 'INSERT OR IGNORE INTO season_goals (year, tier) VALUES (?, ?)', params: [year, tier] }]);
  return { year, tier, rewarded: false, shown: false };
}

/** The user's season so far: the record, the games left, the berth, the division, the Bowl. */
async function seasonRecord(db: SqlExecutor, seasonId: number): Promise<GoalRecord> {
  const user = '(SELECT team_id FROM teams WHERE is_user = 1)';
  const [r] = await db.query(
    `SELECT
       SUM(m.kind = 'REGULAR' AND m.status = 'FINAL' AND ((m.home_team_id = ${user} AND m.home_score > m.away_score) OR (m.away_team_id = ${user} AND m.away_score > m.home_score))) AS w,
       SUM(m.kind = 'REGULAR' AND m.status = 'FINAL' AND ((m.home_team_id = ${user} AND m.home_score < m.away_score) OR (m.away_team_id = ${user} AND m.away_score < m.home_score))) AS l,
       SUM(m.kind = 'REGULAR' AND m.status = 'FINAL' AND m.home_score = m.away_score) AS t,
       SUM(m.kind = 'REGULAR' AND m.status <> 'FINAL') AS left_,
       SUM(m.kind = 'PLAYOFF') AS po,
       SUM(m.turn_code = 'PO4' AND m.status = 'FINAL' AND ((m.home_team_id = ${user} AND m.home_score > m.away_score) OR (m.away_team_id = ${user} AND m.away_score > m.home_score))) AS bowl
     FROM matches m WHERE m.season_id = ? AND (m.home_team_id = ${user} OR m.away_team_id = ${user})`,
    [seasonId],
  );
  const left = Number(r?.['left_'] ?? 0);
  const [all] = await db.query(`SELECT COUNT(*) AS n FROM matches WHERE season_id = ? AND kind = 'REGULAR'`, [seasonId]);
  const [open] = await db.query(`SELECT COUNT(*) AS n FROM matches WHERE season_id = ? AND kind = 'REGULAR' AND status <> 'FINAL'`, [seasonId]);
  const regularOver = Number(all?.['n'] ?? 0) > 0 && Number(open?.['n'] ?? 0) === 0;
  // First in the division: the regular season over, the user's club at the top of its division (the standings' tie-breaks).
  let division = false;
  if (regularOver) {
    const [u] = await db.query('SELECT abbr FROM teams WHERE is_user = 1');
    division = (await seasonTable(db, seasonId)).rows.some((x) => x.team === String(u?.['abbr']) && x.divisionPlace === 1);
  }
  return {
    wins: Number(r?.['w'] ?? 0),
    losses: Number(r?.['l'] ?? 0),
    ties: Number(r?.['t'] ?? 0),
    left,
    regularOver,
    ...(regularOver ? { playoffs: Number(r?.['po'] ?? 0) > 0, division } : {}),
    ...(Number(r?.['bowl'] ?? 0) > 0 ? { bowl: true } : {}),
  };
}

/** The season's goal for the home and the goals' screen. */
export interface GoalNow {
  readonly year: number;
  readonly progress: GoalProgress;
  readonly reward: GoalReward;
  /** Met and its ceremony not yet seen. */
  readonly celebrate: boolean;
}

/** @see docs/02 §17.1 */
export async function goalNow(db: SqlExecutor): Promise<GoalNow> {
  const st = await turnState(db);
  const g = await ensureGoal(db, st.year, st.firstYear);
  const cfg = goalsConfig();
  const progress = goalProgress(g.tier, await seasonRecord(db, st.seasonId), cfg);
  return { year: st.year, progress: { ...progress, met: progress.met || g.result === 'MET' }, reward: cfg.rewards[g.tier], celebrate: g.result === 'MET' && !g.shown };
}

/** The ceremony seen. */
export async function goalSeen(db: SqlExecutor, year: number): Promise<void> {
  await db.execBatch([{ sql: 'UPDATE season_goals SET shown = 1 WHERE year = ?', params: [year] }]);
}

/**
 * After a turn's games (the turn's state before it moved on): the goal met as soon as it is, and
 * at the year's change its result, the playoffs, the reward and the next season's goal.
 * @see docs/02 §17.1
 */
export async function settleGoals(db: SqlExecutor, was: { readonly year: number; readonly seasonId: number; readonly turnCode: string; readonly firstYear: number }, newYear: boolean): Promise<GoalTier | undefined> {
  const cfg = goalsConfig();
  const g = await ensureGoal(db, was.year, was.firstYear);
  const rec = await seasonRecord(db, was.seasonId);
  const p = goalProgress(g.tier, rec, cfg);
  const out: SqlStatement[] = [];
  let met: GoalTier | undefined;
  if (!g.result && p.met) {
    out.push({ sql: "UPDATE season_goals SET result = 'MET', met_turn = ? WHERE year = ?", params: [was.turnCode, was.year] });
    met = g.tier;
  }
  if (newYear) {
    const result = g.result ?? (p.met ? 'MET' : 'MISSED');
    const playoffs = rec.playoffs === true;
    out.push({ sql: 'UPDATE season_goals SET result = ?, playoffs = ? WHERE year = ?', params: [result, playoffs ? 1 : 0, was.year] });
    const done: SeasonGoal = { year: was.year, tier: g.tier, result, playoffs };
    const reward = g.rewarded ? undefined : goalReward(done, cfg);
    if (reward) {
      out.push({ sql: 'UPDATE teams SET cash_m = cash_m + ?, popularity = MIN(100, popularity + ?) WHERE is_user = 1', params: [reward.cashM, reward.popularity] });
      out.push({ sql: 'UPDATE season_goals SET rewarded = 1 WHERE year = ?', params: [was.year] });
    }
    const before = (await goalRows(db)).filter((r) => r.year < was.year);
    out.push({ sql: 'INSERT OR IGNORE INTO season_goals (year, tier) VALUES (?, ?)', params: [was.year + 1, nextGoalTier(done, before, cfg)] });
  }
  if (out.length) await db.execBatch(out);
  return met;
}
