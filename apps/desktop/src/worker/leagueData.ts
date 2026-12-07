/**
 * The league and history screens' data (T4-13): standings, this season's leaders, trades, another
 * club's roster as the league sees it; the club's seasons, the almanac, records (the generated
 * decade's and the save's games together), the Hall of Fame and the club's drafts.
 * @see docs/06_ui_ux.md §4.10, §4.16, docs/02_gdd.md §12
 */
import { frontGrade, LEADER_STATS } from '@etoile/core';
import { hash64, parseSeed } from '@etoile/engine';
import { leagueClubs, seasonPlayerLines, turnState, type LeagueClub, type SqlExecutor } from '@etoile/persistence';
import type { ClubPlayersData, ClubRef, HistoryData, LeagueData, NewsItem } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { gmModes, gmProfiles } from './gm.ts';
import { ensureHistory } from './history.ts';
import { seasonTable } from './week.ts';

const ref = (x: LeagueClub): ClubRef => ({ abbr: x.abbr, name: x.name, colors: x.colors });

/** An accepted trade: the year, the clubs and what each gave (players as "POS name", picks "year-round"). */
async function tradeSummary(db: SqlExecutor, tradeId: number, byAbbr: ReadonlyMap<string, LeagueClub>) {
  const [r] = await db.query(
    `SELECT s.year, a.abbr AS a, b.abbr AS b FROM trades r JOIN seasons s USING (season_id)
       JOIN teams a ON a.team_id = r.team_a_id JOIN teams b ON b.team_id = r.team_b_id WHERE r.trade_id = ?`,
    [tradeId],
  );
  const assets = await db.query(
    `SELECT x.side, x.asset_type, p.first_name || ' ' || p.last_name AS name, p.position, d.year, d.round
       FROM trade_assets x LEFT JOIN players p ON p.player_id = x.player_id LEFT JOIN draft_picks d ON d.pick_id = x.pick_id
      WHERE x.trade_id = ? ORDER BY x.asset_id`,
    [tradeId],
  );
  const gave = (side: string) =>
    assets
      .filter((x) => x['side'] === side)
      .map((x) => (x['asset_type'] === 'PLAYER' ? `${String(x['position'])} ${String(x['name'])}` : `${String(x['year'])}-${String(x['round'])}`));
  return { year: Number(r!['year']), a: ref(byAbbr.get(String(r!['a']))!), b: ref(byAbbr.get(String(r!['b']))!), aGave: gave('A'), bGave: gave('B') };
}

/** The latest news (T4-16): newest first; a trade with its clubs and what each gave. @see docs/06 §3 */
export async function latestNews(db: SqlExecutor, limit = 8): Promise<NewsItem[]> {
  const clubs = await leagueClubs(db);
  const byAbbr = new Map(clubs.map((x) => [x.abbr, x]));
  const user = clubs.find((x) => x.user)?.abbr;
  const out: NewsItem[] = [];
  for (const r of await db.query('SELECT news_id, kind, refs_json FROM news ORDER BY news_id DESC LIMIT ?', [limit])) {
    const refs = JSON.parse(String(r['refs_json'] ?? '{}')) as { tradeId?: number; turnCode?: string; team?: string; amount?: number };
    if (r['kind'] === 'BAILOUT' && refs.team !== undefined) {
      const c = byAbbr.get(refs.team);
      if (c) out.push({ id: Number(r['news_id']), kind: 'BAILOUT', turnCode: refs.turnCode ?? '', club: ref(c), amount: refs.amount ?? 0, user: refs.team === user });
      continue;
    }
    if (r['kind'] === 'EXPANSION') {
      const x = refs as { departed?: string; picks?: number };
      const c = user ? byAbbr.get(user) : undefined;
      const paris = content().league.teams.find((t) => t.user)?.id;
      if (c) out.push({ id: Number(r['news_id']), kind: 'EXPANSION', turnCode: refs.turnCode ?? '', departed: x.departed ?? '', club: ref(c), picks: x.picks ?? 0, firstInEurope: c.abbr === paris, user: true });
      continue;
    }
    if (r['kind'] !== 'TRADE' || refs.tradeId === undefined) continue;
    const t = await tradeSummary(db, refs.tradeId, byAbbr);
    out.push({ id: Number(r['news_id']), kind: 'TRADE', turnCode: refs.turnCode ?? '', ...t, user: t.a.abbr === user || t.b.abbr === user });
  }
  return out;
}

/** The stats with records (docs/02 §12 「記録」). */
export const RECORD_STATS = ['pass_yds', 'pass_td', 'rush_yds', 'rush_td', 'rec', 'rec_yds', 'rec_td', 'sacks', 'ints'] as const;

/** The league screen. @see docs/06 §4.10 */
export async function leagueData(db: SqlExecutor): Promise<LeagueData> {
  const st = await turnState(db);
  const clubs = await leagueClubs(db);
  const byAbbr = new Map(clubs.map((x) => [x.abbr, x]));
  const user = clubs.find((x) => x.user)!;
  const table = await seasonTable(db, st.seasonId);
  const standings = table.rows.map((r) => {
    const c = byAbbr.get(r.team)!;
    return {
      ...ref(c),
      conference: c.conference,
      division: c.division,
      divisionName: c.divisionName,
      wins: r.wins,
      losses: r.losses,
      ties: r.ties,
      pointsFor: r.pointsFor,
      pointsAgainst: r.pointsAgainst,
      place: r.divisionPlace,
      user: r.team === user.abbr,
      ...(r.seed !== undefined ? { seed: r.seed } : {}),
    };
  });
  const lines = await seasonPlayerLines(db, st.seasonId, { kind: 'REGULAR' });
  const names = await playerNames(db, lines.map((l) => Number(l.id.slice(1))));
  const leaders = LEADER_STATS.map((stat) => ({
    stat,
    rows: lines
      .filter((l) => (l.stats[stat] ?? 0) > 0)
      .sort((a, b) => (b.stats[stat] ?? 0) - (a.stats[stat] ?? 0) || (a.id < b.id ? -1 : 1))
      .slice(0, 5)
      .map((l) => ({ name: names.get(Number(l.id.slice(1))) ?? l.id, team: l.team, position: l.position, value: l.stats[stat] ?? 0 })),
  }));
  const trades = [];
  for (const r of await db.query("SELECT trade_id FROM trades WHERE status = 'ACCEPTED' ORDER BY trade_id DESC LIMIT 50"))
    trades.push(await tradeSummary(db, Number(r['trade_id']), byAbbr));
  return { year: st.year, standings, leaders, trades };
}

async function playerNames(db: SqlExecutor, ids: readonly number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db.query(
    `SELECT player_id, first_name || ' ' || last_name AS name FROM players WHERE player_id IN (${ids.map(() => '?').join(', ')})`,
    [...ids],
  );
  return new Map(rows.map((r) => [Number(r['player_id']), String(r['name'])]));
}

/**
 * Another club's roster as the league sees it (docs/06 §4.10 「スカウト情報レベルに応じた表示」):
 * the OVR as a band of ± `ovrBand` around a hidden offset (fixed per player), abilities by rarity.
 */
export async function clubPlayers(db: SqlExecutor, team: string): Promise<ClubPlayersData> {
  const st = await turnState(db);
  const club = (await leagueClubs(db)).find((x) => x.abbr === team);
  if (!club) throw new Error(`no club ${team}`);
  const band = content().history.otherClubs.ovrBand;
  const rar = new Map(content().abilities.map((a) => [a.id, a.rarity]));
  const rows = await db.query(
    `SELECT p.player_id, p.first_name || ' ' || p.last_name AS name, p.position, p.birth_year, a.ovr
       FROM players p JOIN teams t USING (team_id) JOIN player_attributes a USING (player_id)
      WHERE t.abbr = ? AND p.status = 'ACTIVE' ORDER BY p.position, a.ovr DESC, p.player_id`,
    [team],
  );
  const abilities = new Map<number, string[]>();
  for (const r of await db.query(
    `SELECT b.player_id, b.ability_id FROM player_abilities b JOIN players p USING (player_id) JOIN teams t USING (team_id)
      WHERE t.abbr = ? ORDER BY b.player_id, b.slot`,
    [team],
  ))
    abilities.set(Number(r['player_id']), [...(abilities.get(Number(r['player_id'])) ?? []), rar.get(String(r['ability_id'])) ?? '']);
  const seed = parseSeed(st.masterSeed);
  return {
    club: ref(club),
    mode: (await gmModes(db, st)).get(team) ?? 'MIDDLE',
    style: (await gmProfiles(db, st)).get(team)?.style ?? 'BALANCED',
    front: frontGrade((await gmProfiles(db, st)).get(team)?.acumen ?? 0),
    players: rows.map((r) => {
      const id = Number(r['player_id']);
      const ovr = Number(r['ovr']);
      const shift = Number(hash64(seed, 'ovr-band', id) % BigInt(2 * band + 1));
      const low = ovr - shift;
      return {
        id,
        name: String(r['name']),
        position: String(r['position']),
        age: st.year - Number(r['birth_year']),
        ovrLow: low,
        ovrHigh: low + 2 * band,
        abilities: abilities.get(id) ?? [],
      };
    }),
  };
}

/** The history screen. @see docs/06 §4.16, docs/02 §12 */
export async function historyData(db: SqlExecutor, team?: string): Promise<HistoryData> {
  await ensureHistory(db);
  const clubs = await leagueClubs(db);
  const byId = new Map<number, LeagueClub>();
  for (const r of await db.query('SELECT team_id, abbr FROM teams ORDER BY team_id')) {
    const c = clubs.find((x) => x.abbr === r['abbr']);
    if (c) byId.set(Number(r['team_id']), c);
  }
  // Former clubs (ADR-008: the club that left after the generated decade) in the almanac and records.
  for (const r of await db.query('SELECT * FROM former_teams ORDER BY team_id'))
    byId.set(Number(r['team_id']), {
      abbr: String(r['abbr']),
      name: `${String(r['city'])} ${String(r['nickname'])}`,
      colors: { primary: String(r['color_primary']), secondary: String(r['color_secondary']), ...(r['color_accent'] ? { accent: String(r['color_accent']) } : {}) },
    } as LeagueClub);
  const abbrOf = (id: unknown) => (id === null || id === undefined ? undefined : byId.get(Number(id))?.abbr);
  const club = clubs.find((x) => x.abbr === team) ?? clubs.find((x) => x.user)!;
  const seasons = (
    await db.query(
      `SELECT h.*, y.generated FROM history_standings h JOIN teams t USING (team_id) JOIN league_years y USING (year)
        WHERE t.abbr = ? ORDER BY h.year`,
      [club.abbr],
    )
  ).map((r) => ({
    year: Number(r['year']),
    wins: Number(r['wins']),
    losses: Number(r['losses']),
    ties: Number(r['ties']),
    pointsFor: Number(r['pf']),
    pointsAgainst: Number(r['pa']),
    place: Number(r['division_place']),
    ...(r['playoff_result'] ? { playoff: String(r['playoff_result']) } : {}),
    generated: Number(r['generated']) === 1,
  }));
  const awards = await db.query('SELECT year, type, name, position, team_id FROM history_awards ORDER BY year, rowid');
  const almanac = (await db.query('SELECT * FROM league_years ORDER BY year DESC')).map((r) => {
    const year = Number(r['year']);
    const champ = abbrOf(r['champion_team_id']);
    const runner = abbrOf(r['runner_up_team_id']);
    return {
      year,
      generated: Number(r['generated']) === 1,
      ...(champ ? { champion: ref(byId.get(Number(r['champion_team_id']))!) } : {}),
      ...(runner ? { runnerUp: ref(byId.get(Number(r['runner_up_team_id']))!) } : {}),
      awards: awards
        .filter((a) => Number(a['year']) === year)
        .map((a) => ({ type: String(a['type']), name: String(a['name']), position: String(a['position']), ...(abbrOf(a['team_id']) ? { team: abbrOf(a['team_id'])! } : {}) })),
    };
  });
  const records = await recordsOf(db, abbrOf);
  const hallOfFame = (await db.query('SELECT * FROM hall_of_fame ORDER BY inducted_year DESC, career_value DESC, hof_id')).map((r) => ({
    name: String(r['name']),
    position: String(r['position']),
    ...(abbrOf(r['primary_team_id']) ? { team: abbrOf(r['primary_team_id'])! } : {}),
    year: Number(r['inducted_year']),
    value: Number(r['career_value']),
    generated: Number(r['generated']) === 1,
  }));
  const draft = (
    await db.query(
      `SELECT d.year, d.round, d.pick_no, p.first_name || ' ' || p.last_name AS name, p.position
         FROM draft_picks d JOIN teams t ON t.team_id = d.current_team_id JOIN players p ON p.player_id = d.player_id
        WHERE t.abbr = ? AND d.player_id IS NOT NULL ORDER BY d.year DESC, d.round, d.pick_no`,
      [club.abbr],
    )
  ).map((r) => ({ year: Number(r['year']), round: Number(r['round']), pick: Number(r['pick_no'] ?? 0), name: String(r['name']), position: String(r['position']) }));
  return { clubs: clubs.map(ref), club: ref(club), seasons, almanac, records, hallOfFame, draft };
}

/** League records: the generated decade's and the save's games, the higher of the two. */
async function recordsOf(db: SqlExecutor, abbrOf: (id: unknown) => string | undefined): Promise<HistoryData['records']> {
  const best = new Map<string, HistoryData['records'][number]>();
  const keep = (r: HistoryData['records'][number]) => {
    const k = `${r.scope}|${r.stat}`;
    const b = best.get(k);
    if (!b || r.value > b.value) best.set(k, r);
  };
  for (const r of await db.query('SELECT * FROM history_records ORDER BY scope, stat_key'))
    keep({
      scope: String(r['scope']) as 'SEASON' | 'GAME' | 'CAREER',
      stat: String(r['stat_key']),
      value: Number(r['value']),
      name: String(r['name']),
      ...(abbrOf(r['team_id']) ? { team: abbrOf(r['team_id'])! } : {}),
      year: Number(r['year']),
    });
  const name = "p.first_name || ' ' || p.last_name";
  for (const stat of RECORD_STATS) {
    const queries: [('SEASON' | 'GAME' | 'CAREER'), string][] = [
      ['GAME', `SELECT ${name} AS name, s.team_id, y.year, s.${stat} AS v FROM match_player_stats s JOIN matches m USING (match_id)
                 JOIN seasons y ON y.season_id = m.season_id JOIN players p ON p.player_id = s.player_id
                WHERE m.status = 'FINAL' ORDER BY v DESC, s.player_id LIMIT 1`],
      ['SEASON', `SELECT ${name} AS name, MAX(s.team_id) AS team_id, y.year, SUM(s.${stat}) AS v FROM match_player_stats s JOIN matches m USING (match_id)
                   JOIN seasons y ON y.season_id = m.season_id JOIN players p ON p.player_id = s.player_id
                  WHERE m.status = 'FINAL' AND m.kind = 'REGULAR' GROUP BY s.player_id, m.season_id ORDER BY v DESC, s.player_id LIMIT 1`],
      ['CAREER', `SELECT ${name} AS name, MAX(s.team_id) AS team_id, MAX(y.year) AS year, SUM(s.${stat}) AS v FROM match_player_stats s JOIN matches m USING (match_id)
                   JOIN seasons y ON y.season_id = m.season_id JOIN players p ON p.player_id = s.player_id
                  WHERE m.status = 'FINAL' AND m.kind = 'REGULAR' GROUP BY s.player_id ORDER BY v DESC, s.player_id LIMIT 1`],
    ];
    for (const [scope, sql] of queries) {
      const [r] = await db.query(sql);
      if (!r || r['v'] === null || Number(r['v']) <= 0) continue;
      keep({ scope, stat, value: Number(r['v']), name: String(r['name']), ...(abbrOf(r['team_id']) ? { team: abbrOf(r['team_id'])! } : {}), year: Number(r['year']) });
    }
  }
  return [...best.values()].sort((a, b) => (a.scope < b.scope ? -1 : a.scope > b.scope ? 1 : RECORD_STATS.indexOf(a.stat as never) - RECORD_STATS.indexOf(b.stat as never)));
}
