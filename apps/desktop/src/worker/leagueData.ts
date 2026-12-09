/**
 * The league and history screens' data (T4-13): standings, this season's leaders, trades, another
 * club's roster as the league sees it; the club's seasons, the almanac, records (the generated
 * decade's and the save's games together), the Hall of Fame and the club's drafts.
 * @see docs/06_ui_ux.md §4.10, §4.16, docs/02_gdd.md §12
 */
import { chapterNumber, dayNumber, frontGrade, LEADER_STATS, turnStarts } from '@etoile/core';
import { hash64, parseSeed } from '@etoile/engine';
import { leagueClubs, seasonPlayerLines, turnState, type LeagueClub, type SqlExecutor } from '@etoile/persistence';
import type { ClubPlayersData, ClubRef, HistoryData, LeagueData, MemorialKind, NewsItem, TimelineYear, DelegateItem } from '../ipc/protocol.ts';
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
    if (r['kind'] === 'DELEGATE') {
      // What Hélène did for an item left to her (T21-05).
      const x = refs as { item?: DelegateItem; names?: string[]; released?: number };
      if (x.item) out.push({ id: Number(r['news_id']), kind: 'DELEGATE', turnCode: refs.turnCode ?? '', item: x.item, names: x.names ?? [], ...(x.released ? { released: x.released } : {}), user: true });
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
  return { timeline: await timelineOf(db), clubs: clubs.map(ref), club: ref(club), seasons, almanac, records, hallOfFame, draft };
}

/** The league year a day belongs to: from its O1 on (the playoffs of February are the year before's). */
function seasonOfDate(date: string): number {
  const y = Number(date.slice(0, 4));
  return dayNumber(date) >= dayNumber(turnStarts(y).get('O1')!) ? y : y - 1;
}

/** The season awards that make a club's MVP before the weekly ones. */
const SEASON_AWARDS = "('MVP', 'OPOY', 'DPOY', 'ROY', 'COMEBACK', 'BOWL_MVP')";

/**
 * The user's club's walk (T19-03, docs/02 §17.1): each year of the save, the oldest first — the
 * record (the finished season's from the history, the current one's from its games), the season's
 * goal and its result, the chapters reached, the memorial pictures of the year and the club's MVP
 * (a season award first, else the most players-of-the-week, then the lower player id).
 * @see docs/06_ui_ux.md §4.16
 */
export async function timelineOf(db: SqlExecutor): Promise<TimelineYear[]> {
  const st = await turnState(db);
  const [u] = await db.query('SELECT team_id FROM teams WHERE is_user = 1');
  const user = Number(u?.['team_id'] ?? 0);
  const done = new Map((await db.query('SELECT * FROM history_standings WHERE team_id = ? AND year >= ?', [user, st.firstYear])).map((r) => [Number(r['year']), r]));
  const goals = new Map((await db.query('SELECT year, tier, result FROM season_goals')).map((r) => [Number(r['year']), r]));
  const chapters = await db.query('SELECT chapter, year FROM club_chapters');
  const memorials = await db.query('SELECT memorial_key, kind, date, asset_hash FROM memorial_art ORDER BY date, memorial_id');
  const out: TimelineYear[] = [];
  for (let year = st.firstYear; year <= st.year; year++) {
    const [s] = await db.query('SELECT season_id FROM seasons WHERE year = ?', [year]);
    const seasonId = s ? Number(s['season_id']) : undefined;
    const h = done.get(year);
    let record = { wins: 0, losses: 0, ties: 0 };
    if (h) record = { wins: Number(h['wins']), losses: Number(h['losses']), ties: Number(h['ties']) };
    else if (seasonId !== undefined) {
      const [r] = await db.query(
        `SELECT SUM((home_team_id = ? AND home_score > away_score) OR (away_team_id = ? AND away_score > home_score)) AS w,
                SUM((home_team_id = ? AND home_score < away_score) OR (away_team_id = ? AND away_score < home_score)) AS l,
                SUM(home_score = away_score) AS t
           FROM matches WHERE season_id = ? AND kind = 'REGULAR' AND status = 'FINAL' AND (home_team_id = ? OR away_team_id = ?)`,
        [user, user, user, user, seasonId, user, user],
      );
      record = { wins: Number(r?.['w'] ?? 0), losses: Number(r?.['l'] ?? 0), ties: Number(r?.['t'] ?? 0) };
    }
    const g = goals.get(year);
    const [mvp] =
      seasonId === undefined
        ? []
        : await db.query(
            `SELECT p.first_name || ' ' || p.last_name AS name, p.position, SUM(a.type IN ${SEASON_AWARDS}) AS big, COUNT(*) AS n
               FROM awards a JOIN players p ON p.player_id = a.player_id
              WHERE a.season_id = ? AND a.team_id = ? AND a.rank = 1 GROUP BY a.player_id ORDER BY big DESC, n DESC, a.player_id LIMIT 1`,
            [seasonId, user],
          );
    out.push({
      year,
      current: year === st.year,
      record,
      ...(h ? { place: Number(h['division_place']) } : {}),
      ...(h?.['playoff_result'] ? { playoff: String(h['playoff_result']) } : {}),
      ...(g ? { goal: { tier: String(g['tier']) as NonNullable<TimelineYear['goal']>['tier'], ...(g['result'] ? { result: String(g['result']) as 'MET' | 'MISSED' } : {}) } } : {}),
      chapters: chapters
        .filter((c) => Number(c['year']) === year)
        .map((c) => String(c['chapter']) as TimelineYear['chapters'][number]['id'])
        .sort((a, b) => chapterNumber(a) - chapterNumber(b))
        .map((id) => ({ id, n: chapterNumber(id) })),
      memorials: memorials
        .filter((m) => seasonOfDate(String(m['date'])) === year)
        .map((m) => {
          const key = String(m['memorial_key']).split(':')[0]!;
          const kind = (['CONFESSION', 'DATING_1Y', 'EVENT', 'GOAL', 'CHAPTER'].includes(key) ? key : String(m['kind'])) as MemorialKind;
          return { kind, ...(m['asset_hash'] ? { hash: String(m['asset_hash']) } : {}) };
        }),
      ...(mvp ? { mvp: { name: String(mvp['name']), position: String(mvp['position']) } } : {}),
    });
  }
  return out;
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
