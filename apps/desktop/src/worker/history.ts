/**
 * The league's history in the save (T4-13): the generated decade (D-18) written on first use, each
 * finished season's final standings, champion and main awards, and the Hall of Fame at O1.
 * @see docs/02_gdd.md §12, docs/06_ui_ux.md §4.16
 */
import { generateHistory, historyLeague, PLAYOFF_RESULT_BY_ROUND, type Award, type PlayoffResult } from '@etoile/core';
import { parseSeed } from '@etoile/engine';
import { seasonGames, turnState, type SqlExecutor, type SqlStatement, type TurnState } from '@etoile/persistence';
import { content } from './content.ts';
import { seasonTable } from './week.ts';

const TEAM = '(SELECT team_id FROM teams WHERE abbr = ?)';

/** Award types kept in the almanac (docs/02 §12 「リーグ年鑑」). */
export const ALMANAC_AWARDS: readonly string[] = ['MVP', 'OPOY', 'DPOY', 'ROY', 'COMEBACK', 'BOWL_MVP'];

/** The generated decade before the first season, once per save (D-18). @see docs/02 §12 */
export async function ensureHistory(db: SqlExecutor): Promise<void> {
  const [n] = await db.query('SELECT COUNT(*) AS n FROM league_years');
  if (Number(n!['n']) > 0) return;
  const c = content();
  const st = await turnState(db);
  const [first] = await db.query('SELECT MIN(year) AS y FROM seasons');
  const h = generateHistory({
    // ADR-008: the departed club holds the user's slot through the decade.
    league: historyLeague(c.league, c),
    firstYear: Number(first!['y']),
    masterSeed: parseSeed(st.masterSeed),
    history: c.history,
    generation: c.generation,
  });
  const ids = new Map<string, number>();
  for (const r of await db.query('SELECT team_id, abbr FROM teams UNION ALL SELECT team_id, abbr FROM former_teams'))
    ids.set(String(r['abbr']), Number(r['team_id']));
  const id = (abbr: string) => ids.get(abbr) ?? null;
  const out: SqlStatement[] = [];
  for (const y of h.years) {
    out.push({
      sql: `INSERT INTO league_years (year, champion_team_id, runner_up_team_id, generated) VALUES (?, ?, ?, 1)`,
      params: [y.year, id(y.champion), id(y.runnerUp)],
    });
    for (const r of y.standings)
      out.push({
        sql: `INSERT INTO history_standings (year, team_id, wins, losses, ties, pf, pa, division_place, seed, playoff_result)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [y.year, id(r.team), r.wins, r.losses, r.ties, r.pointsFor, r.pointsAgainst, r.divisionPlace, r.seed ?? null, r.playoff ?? null],
      });
    for (const a of y.awards)
      out.push({
        sql: `INSERT INTO history_awards (year, type, name, position, team_id) VALUES (?, ?, ?, ?, ?)`,
        params: [y.year, a.type, a.name, a.position, id(a.team)],
      });
  }
  for (const r of h.records)
    out.push({
      sql: `INSERT INTO history_records (scope, stat_key, value, name, team_id, year) VALUES (?, ?, ?, ?, ?, ?)`,
      params: [r.scope, r.stat, r.value, r.name, id(r.team), r.year],
    });
  for (const l of h.hallOfFame)
    out.push({
      sql: `INSERT INTO hall_of_fame (player_id, name, position, primary_team_id, inducted_year, career_value, generated)
            VALUES (NULL, ?, ?, ?, ?, ?, 1)`,
      params: [l.name, l.position, id(l.team), l.inducted, l.value],
    });
  await db.execBatch(out);
}

/**
 * A finished season into the history (at the turn into the new year): final standings with how
 * far each club went, the champion and runner-up, the almanac's awards. @see docs/02 §12
 */
export async function seasonHistoryStatements(
  db: SqlExecutor,
  st: TurnState,
  awards: readonly Award[],
): Promise<SqlStatement[]> {
  const table = await seasonTable(db, st.seasonId);
  const playoff = (await seasonGames(db, st.seasonId)).filter((g) => g.kind === 'PLAYOFF' && g.status === 'FINAL');
  const result = new Map<string, PlayoffResult>();
  let champion: string | undefined;
  let runnerUp: string | undefined;
  for (const g of playoff) {
    const round = Number(g.turnCode.replace(/\D/g, ''));
    const homeWon = (g.homeScore ?? 0) > (g.awayScore ?? 0);
    const [w, l] = homeWon ? [g.home, g.away] : [g.away, g.home];
    result.set(l, PLAYOFF_RESULT_BY_ROUND[round - 1]!);
    if (round === 4) {
      result.set(w, 'CHAMPION');
      champion = w;
      runnerUp = l;
    }
  }
  const out: SqlStatement[] = [
    {
      sql: `INSERT OR REPLACE INTO league_years (year, champion_team_id, runner_up_team_id, generated) VALUES (?, ${TEAM}, ${TEAM}, 0)`,
      params: [st.year, champion ?? null, runnerUp ?? null],
    },
  ];
  for (const r of table.rows)
    out.push({
      sql: `INSERT OR REPLACE INTO history_standings (year, team_id, wins, losses, ties, pf, pa, division_place, seed, playoff_result)
            VALUES (?, ${TEAM}, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [st.year, r.team, r.wins, r.losses, r.ties, r.pointsFor, r.pointsAgainst, r.divisionPlace, r.seed ?? null, result.get(r.team) ?? null],
    });
  for (const a of awards)
    if (a.player && a.rank === 1 && ALMANAC_AWARDS.includes(a.type))
      out.push({
        sql: `INSERT INTO history_awards (year, type, name, position, team_id, player_id)
              SELECT ?, ?, first_name || ' ' || last_name, position, ${TEAM}, player_id FROM players WHERE player_id = ?`,
        params: [st.year, a.type, a.team, Number(a.player.slice(1))],
      });
  return out;
}

/**
 * The Hall of Fame at O1 (docs/02 §12): players retired at least `afterYears` seasons, by career
 * value (award weights, titles, seasons played), at most `maxPerYear` a year above `minValue`.
 * @see docs/02 §12 「殿堂」
 */
export async function hallOfFameStatements(db: SqlExecutor, st: TurnState): Promise<{ statements: SqlStatement[]; inducted: string[] }> {
  if (st.turnCode !== 'O1') return { statements: [], inducted: [] };
  const HF = content().history.hallOfFame;
  const W = HF.weights;
  const cands = await db.query(
    `SELECT p.player_id, p.first_name || ' ' || p.last_name AS name, p.position FROM players p
      WHERE p.status = 'RETIRED' AND p.retired_season_id IS NOT NULL AND p.retired_season_id <= ?
        AND NOT EXISTS (SELECT 1 FROM hall_of_fame h WHERE h.player_id = p.player_id)
      ORDER BY p.player_id`,
    [st.seasonId - HF.afterYears],
  );
  if (cands.length === 0) return { statements: [], inducted: [] };
  const value = new Map<number, number>();
  const add = (id: number, v: number) => value.set(id, (value.get(id) ?? 0) + v);
  for (const r of await db.query(
    `SELECT player_id, type, rank FROM awards WHERE player_id IS NOT NULL AND week_no IS NULL ORDER BY award_id`,
  ))
    add(Number(r['player_id']), W[String(r['type'])] ?? 0);
  // Seasons played and titles (she played in the final for the winner).
  for (const r of await db.query(
    `SELECT s.player_id, COUNT(DISTINCT m.season_id) AS n FROM match_player_stats s JOIN matches m USING (match_id)
      WHERE m.status = 'FINAL' GROUP BY s.player_id`,
  ))
    add(Number(r['player_id']), (W['SEASON'] ?? 0) * Number(r['n']));
  for (const r of await db.query(
    `SELECT s.player_id FROM match_player_stats s JOIN matches m USING (match_id)
      WHERE m.turn_code = 'PO4' AND m.status = 'FINAL'
        AND ((s.team_id = m.home_team_id AND m.home_score > m.away_score) OR (s.team_id = m.away_team_id AND m.away_score > m.home_score))`,
  ))
    add(Number(r['player_id']), W['CHAMPION'] ?? 0);
  // Her club: the one she played most games for.
  const clubs = new Map<number, number>();
  for (const r of await db.query(
    `SELECT s.player_id, s.team_id, COUNT(*) AS n FROM match_player_stats s GROUP BY s.player_id, s.team_id ORDER BY s.player_id, n DESC, s.team_id`,
  ))
    if (!clubs.has(Number(r['player_id']))) clubs.set(Number(r['player_id']), Number(r['team_id']));
  const pick = cands
    .map((r) => ({ id: Number(r['player_id']), name: String(r['name']), position: String(r['position']), v: value.get(Number(r['player_id'])) ?? 0 }))
    .filter((x) => x.v >= HF.minValue)
    .sort((a, b) => b.v - a.v || a.id - b.id)
    .slice(0, HF.maxPerYear);
  return {
    statements: pick.map((x) => ({
      sql: `INSERT INTO hall_of_fame (player_id, name, position, primary_team_id, inducted_year, career_value, generated)
            VALUES (?, ?, ?, ?, ?, ?, 0)`,
      params: [x.id, x.name, x.position, clubs.get(x.id) ?? null, st.year, Math.round(x.v * 10) / 10],
    })),
    inducted: pick.map((x) => x.name),
  };
}
