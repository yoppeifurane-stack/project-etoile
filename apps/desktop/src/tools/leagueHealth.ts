/**
 * The league health report of one season (T4-14, docs/05 §11): read from a save after the season
 * is over. Talent (starters' OVR and the clubs' spread), ages, abilities by rarity, competitive
 * balance, money, injuries and moves, each with its target where the design gives one.
 * @see docs/05_balance.md §7, §11, docs/04_players_abilities.md §12.3
 */
import { ovr } from '@etoile/core';
import { teamStrength } from '@etoile/engine';
import { loadTeam, turnState, type SqlExecutor } from '@etoile/persistence';
import { content } from '../worker/content.ts';
import { leagueAbilityShares } from '../worker/development.ts';
import { gmProfiles } from '../worker/gm.ts';

export interface HealthLine {
  readonly id: string;
  readonly value: number;
  /** The target range (both ends included) where the design gives one. */
  readonly target?: readonly [number, number];
}

export interface SeasonHealth {
  readonly seasonId: number;
  readonly year: number;
  readonly champion: string;
  readonly lines: readonly HealthLine[];
  /** Each club's money over the season ($M, income less spending). */
  readonly net: ReadonlyMap<string, number>;
  /** The AI clubs' regular-season wins (the user's club left out, D-21). */
  readonly wins: ReadonlyMap<string, number>;
}

/** The targets of docs/05 §7.1–7.2 and docs/04 §12.3. */
export const HEALTH_TARGETS: Readonly<Record<string, readonly [number, number]>> = {
  startersOvr: [68.5, 71.5],
  tsiSpread: [3, 5],
  legendaryCount: [8, 15],
  elitePct: [10, 15],
  rarePct: [35, 45],
  redPct: [25, 35],
  positivePerStarter: [1.6, 2.2],
};

const num = (v: unknown) => (v == null ? 0 : Number(v));
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: readonly number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) * (x - m))));
};

/** Pearson's correlation of paired values (0 when either side does not vary). */
export function correlation(xs: readonly number[], ys: readonly number[]): number {
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  xs.forEach((x, i) => {
    sxy += (x - mx) * (ys[i]! - my);
    sxx += (x - mx) * (x - mx);
    syy += (ys[i]! - my) * (ys[i]! - my);
  });
  return sxx === 0 || syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy);
}

/** The Gini coefficient of non-negative values (0 = equal). */
export function gini(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const total = s.reduce((a, b) => a + b, 0);
  if (s.length === 0 || total === 0) return 0;
  let acc = 0;
  s.forEach((x, i) => (acc += (2 * (i + 1) - s.length - 1) * x));
  return acc / (s.length * total);
}

/**
 * The season's health, read after the next season's O1 (its retirements, promotions and
 * awakenings are written with the next season's id).
 */
export async function seasonHealth(db: SqlExecutor, seasonId: number): Promise<SeasonHealth> {
  const next = seasonId + 1;
  const [season] = await db.query(
    `SELECT s.year, t.abbr FROM seasons s LEFT JOIN teams t ON t.team_id = s.champion_team_id WHERE s.season_id = ?`,
    [seasonId],
  );
  const year = num(season!['year']);
  const lines: HealthLine[] = [];
  const add = (id: string, value: number) =>
    lines.push({ id, value, ...(HEALTH_TARGETS[id] ? { target: HEALTH_TARGETS[id] } : {}) });

  // Talent: the starters (first on the depth chart) and each club's mean.
  const starters = await db.query(
    `SELECT DISTINCT d.player_id, t.abbr, a.ovr FROM depth_charts d JOIN teams t USING (team_id)
       JOIN player_attributes a USING (player_id) JOIN players p USING (player_id)
      WHERE d.depth = 1 AND p.status = 'ACTIVE' ORDER BY d.player_id`,
  );
  add('startersOvr', mean(starters.map((r) => num(r['ovr']))));
  // The user's club (the expansion club, ADR-008) is left out of the clubs' balance (D-21).
  const [u] = await db.query('SELECT abbr FROM teams WHERE is_user = 1');
  const userAbbr = u ? String(u['abbr']) : '';
  const byClub = new Map<string, number[]>();
  for (const r of starters)
    if (String(r['abbr']) !== userAbbr) byClub.set(String(r['abbr']), [...(byClub.get(String(r['abbr'])) ?? []), num(r['ovr'])]);
  add('clubSpread', sd([...byClub.values()].map(mean)));
  // The clubs' TSI (docs/05 §3, the weighted starters; T4-15: the spread's target is on this).
  const c = content();
  const tsi: number[] = [];
  for (const abbr of [...byClub.keys()].sort()) {
    const team = await loadTeam(db, abbr, c);
    tsi.push(teamStrength(team, (p) => ovr(p, c.ratings)));
  }
  add('tsiSpread', sd(tsi));
  // How much the front office (D-21: the GM's acumen) explains the clubs' strength.
  const profiles = await gmProfiles(db, await turnState(db));
  add('frontTsiCorr', correlation([...byClub.keys()].sort().map((t) => profiles.get(t)?.acumen ?? 0), tsi));

  // Ages: the roster, the retired of the season, the rookies and the fourth-year players.
  const roster = await db.query(
    `SELECT p.player_id, p.birth_year, a.ovr FROM players p JOIN player_attributes a USING (player_id)
      WHERE p.status = 'ACTIVE' AND p.team_id IS NOT NULL ORDER BY p.player_id`,
  );
  add('rosterAge', mean(roster.map((r) => year - num(r['birth_year']))));
  add('rosterOvr', mean(roster.map((r) => num(r['ovr']))));
  const retired = await db.query(
    `SELECT birth_year FROM players WHERE status = 'RETIRED' AND retired_season_id = ?
        AND player_id IN (SELECT player_id FROM contracts)`,
    [next],
  );
  add('retired', retired.length);
  add('retireAge', mean(retired.map((r) => year - num(r['birth_year']))));
  const drafted = async (y: number) =>
    (
      await db.query(
        `SELECT a.ovr FROM draft_picks d JOIN player_attributes a USING (player_id) JOIN players p USING (player_id)
          WHERE d.year = ? AND p.status IN ('ACTIVE', 'PRACTICE')`,
        [y],
      )
    ).map((r) => num(r['ovr']));
  add('rookieOvr', mean(await drafted(year)));
  add('fourthYearOvr', mean(await drafted(year - 3)));

  // Abilities by rarity: shares of the roster holding one (docs/04 §12.3), positives a starter.
  const sh = await leagueAbilityShares(db);
  add('legendaryCount', sh.legendaryCount);
  add('legendaryPct', sh.legendaryPct);
  add('elitePct', sh.elitePct);
  add('rarePct', sh.rarePct);
  add('redPct', sh.redPct);
  add('positivePerStarter', sh.positivePerStarter);
  const via = async (sid: number, v: string) =>
    num(
      (
        await db.query(`SELECT COUNT(*) AS n FROM player_abilities WHERE acquired_season_id = ? AND acquired_via = ?`, [
          sid,
          v,
        ])
      )[0]!['n'],
    );
  add('epiphanies', await via(seasonId, 'INSPIRATION'));
  add('promotions', await via(next, 'UPGRADE'));
  add('awakenings', await via(next, 'AWAKENING'));

  // Competitive balance: the regular season's wins.
  const wins = new Map<string, number>();
  for (const r of await db.query(
    `SELECT t.abbr,
            SUM(CASE WHEN (m.home_team_id = t.team_id AND m.home_score > m.away_score)
                       OR (m.away_team_id = t.team_id AND m.away_score > m.home_score) THEN 1 ELSE 0 END) AS w
       FROM teams t JOIN matches m ON (m.home_team_id = t.team_id OR m.away_team_id = t.team_id)
      WHERE m.season_id = ? AND m.kind = 'REGULAR' AND m.status = 'FINAL' GROUP BY t.abbr ORDER BY t.abbr`,
    [seasonId],
  ))
    if (String(r['abbr']) !== userAbbr) wins.set(String(r['abbr']), num(r['w']));
  add('winsGini', gini([...wins.values()]));
  add('winsSd', sd([...wins.values()]));
  add('winsMax', Math.max(...wins.values()));
  add('winsMin', Math.min(...wins.values()));

  // Money: payroll against the cap, each club's net for the season.
  const [cap] = await db.query('SELECT salary_cap_m FROM seasons WHERE season_id = ?', [seasonId]);
  const payroll = (
    await db.query(
      `SELECT t.abbr, COALESCE(SUM(c.salary_m), 0) AS s FROM teams t
         LEFT JOIN contracts c ON c.team_id = t.team_id AND c.status = 'ACTIVE' GROUP BY t.abbr ORDER BY t.abbr`,
    )
  ).map((r) => (100 * num(r['s'])) / num(cap!['salary_cap_m']));
  add('capUsePct', mean(payroll));
  add('capUseMinPct', Math.min(...payroll));
  const net = new Map<string, number>();
  for (const r of await db.query(
    `SELECT t.abbr, COALESCE(SUM(l.amount_m), 0) AS m FROM teams t
       LEFT JOIN finance_ledger l ON l.team_id = t.team_id AND l.season_id = ? GROUP BY t.abbr ORDER BY t.abbr`,
    [seasonId],
  ))
    net.set(String(r['abbr']), num(r['m']));
  const nets = [...net.values()];
  add('netMean', mean(nets));
  add('netMin', Math.min(...nets));
  add('netMax', Math.max(...nets));
  const champion = season!['abbr'] == null ? '' : String(season!['abbr']);
  add('netChampion', net.get(champion) ?? 0);
  const [cash] = await db.query(
    `SELECT MIN(t.cash_m - COALESCE(l.balance_m, 0)) AS lo, AVG(t.cash_m - COALESCE(l.balance_m, 0)) AS av
       FROM teams t LEFT JOIN loans l USING (team_id)`,
  );
  add('cashMean', num(cash!['av']));
  add('cashMin', num(cash!['lo']));

  // Injuries and moves.
  const [inj] = await db.query(
    `SELECT COUNT(*) AS n, AVG(MIN(weeks_out, 18)) AS w FROM injuries WHERE season_id = ?`,
    [seasonId],
  );
  add('injuries', num(inj!['n']));
  add('injuryWeeks', num(inj!['w']));
  const count = async (sql: string) => num((await db.query(sql, [seasonId]))[0]!['n']);
  add('trades', await count(`SELECT COUNT(*) AS n FROM trades WHERE season_id = ? AND status = 'ACCEPTED'`));
  // Veterans' contracts signed for the season (re-signings and free agency).
  add('signings', await count(`SELECT COUNT(*) AS n FROM contracts WHERE start_season_id = ? AND type = 'STANDARD'`));
  const [fa] = await db.query(`SELECT COUNT(*) AS n FROM players WHERE status = 'FA'`);
  add('freeAgents', num(fa!['n']));
  return { seasonId, year, champion, lines, net, wins };
}

/** A line out of its target. */
export const offTarget = (l: HealthLine) => l.target !== undefined && (l.value < l.target[0] || l.value > l.target[1]);
