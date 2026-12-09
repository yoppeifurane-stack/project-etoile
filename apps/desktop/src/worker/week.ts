/**
 * Advancing the year (docs/02 §5.1, docs/08 §13.1; T4-01): the turn's games still to play, the
 * players of the week, the playoff bracket after W18 and after each round, the champion, and at
 * the turn of the year a new season (schedule from the final places) and the season's awards.
 * The steps follow docs/08 §13.1 (T4-02); the off-season's own work (contracts, FA, draft …)
 * plugs into step ② with T4-03 and later tasks.
 * @see docs/02_gdd.md §5.1, §5.5, docs/08_data_model.md §13.1
 */
import { settleGoals } from './goals.ts';
import {
  expectedWinPct,
  nextTurn,
  nflStandings,
  ovr,
  playoffFixtures,
  playoffRoundOf,
  seasonAwards,
  seasonFixtures,
  turnPhase,
  weekOf,
  weeklyAwards,
  type Award,
  type NflStandings,
  type TeamLine,
} from '@etoile/core';
import { hash64, parseSeed, teamStrength } from '@etoile/engine';
import {
  awardStatements,
  championStatement,
  clubArt,
  gamesPlayed,
  healStatement,
  leagueClubs,
  loadLeagueRows,
  loadTeam,
  matchStatements,
  newSeasonStatements,
  playerBios,
  seasonGames,
  seasonPlayerLines,
  setTurnStatement,
  turnState,
  type SeasonGameRow,
  type SqlExecutor,
  type SqlStatement,
} from '@etoile/persistence';
import type { AdvanceData, GrowthUp } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { delegated, delegateNews } from './delegate.ts';
import { applyPractice, developmentWeek, type GrowthLine } from './development.ts';
import { ensureContracts, expiryStatements } from './contracts.ts';
import { faResolution } from './fa.ts';
import { aiProposals, aiTrades } from './trade.ts';
import { cutdownStatements, gmCycleStatements, gmSigningStatements, refreshAiDepth } from './gm.ts';
import { ensureDraftClass, finishDraft, scoutingStatements, unsignedRookiesStatements } from './draft.ts';
import { turnGames } from './match.ts';
import { ensureFinance, financeStatements } from './finance.ts';
import { coachOfYearStatements, ensureStaff, staffStatements } from './staff.ts';
import { ensureHistory, hallOfFameStatements, seasonHistoryStatements } from './history.ts';

/** An ability's Japanese name (T4-12 notices). */
const abilityName = (id: string): string => content().abilities.find((a) => a.id === id)?.nameJa ?? id;

const finals = (games: readonly SeasonGameRow[], kind: string) =>
  games
    .filter((g) => g.kind === kind && g.status === 'FINAL')
    .map((g) => ({
      week: Number(g.turnCode.replace(/\D/g, '')),
      home: g.home,
      away: g.away,
      homeScore: g.homeScore ?? 0,
      awayScore: g.awayScore ?? 0,
    }));

/** The regular-season table of a season (docs/02 §5.3). */
export async function seasonTable(db: SqlExecutor, seasonId: number): Promise<NflStandings> {
  await ensureContracts(db);
  const st = await turnState(db);
  const clubs = await leagueClubs(db);
  return nflStandings(
    clubs.map((x) => ({ id: x.abbr, division: x.division, conference: x.conference })),
    finals(await seasonGames(db, seasonId), 'REGULAR'),
    hash64(parseSeed(st.masterSeed), 'standings'),
  );
}

/** The season's awards (docs/02 §5.5) from its regular season and the final. */
async function awardsOf(
  db: SqlExecutor,
  seasonId: number,
  table: NflStandings,
  champion: string,
): Promise<Award[]> {
  const c = content();
  const lines = await seasonPlayerLines(db, seasonId, { kind: 'REGULAR' });
  const prev = seasonId > 1 ? await gamesPlayed(db, seasonId - 1) : new Map<string, number>();
  const players = lines.map((l) => ({
    ...l,
    // The first season's players were all made with the league: nobody is a rookie then.
    rookie: seasonId > 1 && l.createdSeasonId === seasonId,
    ...(seasonId > 1 ? { prevGames: prev.get(l.id) ?? 0 } : {}),
  }));
  // The coach of the year: the record against what the roster's strength promised.
  const tsi = new Map<string, number>();
  const league = await loadLeagueRows(db);
  for (const r of table.rows) {
    const team = await loadTeam(db, r.team, c, { league });
    tsi.set(
      r.team,
      teamStrength(team, (p) => ovr(p, c.ratings)),
    );
  }
  const mean = [...tsi.values()].reduce((a, b) => a + b, 0) / Math.max(1, tsi.size);
  const teams: TeamLine[] = table.rows.map((r) => ({
    team: r.team,
    wins: r.wins,
    losses: r.losses,
    ties: r.ties,
    expectedPct: expectedWinPct((tsi.get(r.team) ?? mean) - mean, 'NEUTRAL'),
  }));
  const bowl = (await seasonGames(db, seasonId)).find(
    (g) => g.turnCode === 'PO4' && g.status === 'FINAL',
  );
  const final = bowl
    ? { champion, players: await seasonPlayerLines(db, seasonId, { matchId: bowl.id }) }
    : undefined;
  return seasonAwards({ players, teams, ...(final ? { final } : {}) });
}

/**
 * Plays the rest of the turn and moves to the next one. With the user's game still to play, it
 * refuses unless `auto` (the game is then simulated like the others). @see docs/08 §13.1
 */
export async function advanceTurn(db: SqlExecutor, auto = false): Promise<AdvanceData> {
  const st = await turnState(db);
  const clubs = await leagueClubs(db);
  const user = clubs.find((x) => x.user)!.abbr;
  const phase = turnPhase(st.turnCode);
  const master = parseSeed(st.masterSeed);
  const before = await seasonGames(db, st.seasonId);
  const pending = before.filter((g) => g.turnCode === st.turnCode && g.status === 'SCHEDULED');
  const mine = pending.find((g) => g.home === user || g.away === user);
  if (mine && !auto) throw new Error('the user’s game of this turn has not been played');
  await ensureDraftClass(db);
  await ensureFinance(db);
  await ensureStaff(db);
  await ensureHistory(db);
  // docs/08 §13.1. ① Week start: injuries healed by now. ② The phase's own work (contracts,
  // FA, draft …: T4-03 and later). ③ AI GMs (T4-09). ④ Training (T4-04). ⑤ The games, written
  // first in one batch (like the user's game, committed before the rest of the turn), so the
  // turn can be run again from here if it stops halfway.
  // ④ The week's practice not yet turned into attributes on its practice days (all of it when the
  // days were not played one by one), before the games (T12-05).
  await applyPractice(db, st, master, 1);
  const turn = await turnGames(db, st.turnCode, user);
  await db.execBatch([healStatement(st.turnIndex), ...turn.statements]);
  const played = turn.results;

  // ⑥ After the games: players of the week. Then the bracket, the year's end and ⑨ the next turn,
  // in a second batch.
  const statements: SqlStatement[] = [];
  let weekAwards: Award[] = [];
  const week = weekOf(st.turnCode);
  if (week !== undefined) {
    const lines = await seasonPlayerLines(db, st.seasonId, { turnCode: st.turnCode });
    weekAwards = weeklyAwards(week, lines);
    statements.push(...awardStatements(st.seasonId, weekAwards));
  }
  const games = await seasonGames(db, st.seasonId);
  let champion: string | undefined;
  let seasonAwardsOut: Award[] = [];
  // The playoff bracket: after W18 the wild card round, after each round the next one.
  const round = playoffRoundOf(st.turnCode);
  if (st.turnCode === 'W18' || (round !== undefined && round < 4)) {
    const table = await seasonTable(db, st.seasonId);
    const next = (round ?? 0) + 1;
    const fixtures = playoffFixtures(table, next, finals(games, 'PLAYOFF'));
    statements.push(
      ...matchStatements(
        st.seasonId,
        fixtures.map((f) => ({
          turnCode: `PO${next}`,
          kind: 'PLAYOFF',
          home: f.home,
          away: f.away,
          seed: hash64(master, 'playoff', st.year, next, f.home, f.away),
          neutral: f.neutral,
        })),
      ),
    );
  }
  const next = nextTurn(st.turnCode);
  let seasonId = st.seasonId;
  const yearTable = st.turnCode === 'W18' ? await seasonTable(db, st.seasonId) : undefined;
  if (st.turnCode === 'PO4') {
    const bowl = games.find((g) => g.turnCode === 'PO4' && g.status === 'FINAL');
    if (bowl) {
      const homeWon = (bowl.homeScore ?? 0) > (bowl.awayScore ?? 0);
      champion = homeWon ? bowl.home : bowl.away;
      statements.push(championStatement(st.seasonId, champion, homeWon ? bowl.away : bowl.home));
    }
  }
  if (next.newYear) {
    const table = await seasonTable(db, st.seasonId);
    seasonAwardsOut = await awardsOf(db, st.seasonId, table, champion ?? '');
    statements.push(...awardStatements(st.seasonId, seasonAwardsOut));
    statements.push(...coachOfYearStatements(st.seasonId));
    // The season into the league's history (T4-13).
    statements.push(...(await seasonHistoryStatements(db, st, seasonAwardsOut)));
    const created = await newSeasonStatements(db, st.year + 1, content().economy.cap.growth);
    seasonId = created.seasonId;
    statements.push(...created.statements);
    const place = new Map(table.rows.map((r) => [r.team, r.divisionPlace]));
    const fixtures = seasonFixtures(content().league, st.year + 1 - st.firstYear, place, master);
    statements.push(
      ...matchStatements(
        seasonId,
        fixtures.map((g) => ({
          turnCode: `W${g.week}`,
          kind: 'REGULAR',
          home: g.home,
          away: g.away,
          seed: g.seed,
        })),
      ),
    );
  }
  // The AI clubs' contend–rebuild cycle at O1 (T4-15).
  statements.push(...(await gmCycleStatements(db, st)));
  // ② O2: contracts that ended last season (T4-05).
  if (st.turnCode === 'O2') statements.push(...(await expiryStatements(db, st)));
  // ②③ O3/O4: free agency's sealed bids (T4-06).
  const fa = await faResolution(db, st);
  // Free agency left to Hélène (T21-05): whom she signed, as news.
  if ((await delegated(db)).has('FA'))
    statements.push(...delegateNews(st, 'FA', fa.signed.filter((x) => x.team === user).map((x) => x.name)));
  statements.push(...fa.statements);
  // ③ The draft (T4-08): O6 finishes it (undrafted → FA); P1 lets the unsigned go; the scouts' week.
  statements.push(...(await finishDraft(db, st)));
  statements.push(...unsignedRookiesStatements(st));
  statements.push(...(await scoutingStatements(db, st)));
  // ③ The AI GM (T4-09): signings (UDFA at O7, holes below the minimum), the O8 cutdown.
  const gm = await gmSigningStatements(db, st);
  statements.push(...gm.statements);
  const cut = await cutdownStatements(db, st);
  statements.push(...cut.statements);
  // ④⑥ The players' week (T4-03): growth, condition, fatigue, morale, popularity; at O1 the
  // decline and retirements.
  const dev = await developmentWeek(db, st, master, [...weekAwards, ...seasonAwardsOut]);
  statements.push(...dev.statements);
  // ③ The staff (T4-11): the market, retired players as coaches, contracts at O2, the AI's hiring.
  const staff = await staffStatements(db, st, dev.retired);
  statements.push(...staff.statements);
  // The Hall of Fame at O1 (T4-13).
  const hof = await hallOfFameStatements(db, st);
  statements.push(...hof.statements);
  // ⑦ Money (T4-10): the turn's ledger, cash and loan, prizes, popularity, facilities.
  statements.push(...(await financeStatements(db, st, games, { ...(yearTable ? { table: yearTable } : {}), ...(champion ? { champion } : {}) })));
  // Trades between AI clubs (T4-16), then (T4-07) unanswered proposals expire and AI clubs not in
  // a deal this turn may propose to the user for the next turn.
  const deals = next.newYear ? { statements: [], teams: new Set<string>() } : await aiTrades(db, st);
  statements.push(...deals.statements);
  const offers = next.newYear ? { statements: [], toUser: 0 } : await aiProposals(db, st, next.code, deals.teams);
  statements.push(...offers.statements);
  statements.push(setTurnStatement({ seasonId, turnIndex: st.turnIndex + 1, turnCode: next.code }));
  await db.execBatch(statements);
  await refreshAiDepth(db, st);
  // The season's goal (T19-01): met as soon as it is; at the year's change its result and reward.
  const goalMet = await settleGoals(db, st, next.newYear);
  const userGame = played.find((g) => g.home === user || g.away === user);
  return {
    from: st.turnCode,
    to: next.code,
    year: next.newYear ? st.year + 1 : st.year,
    phase: turnPhase(next.code),
    played: played.length,
    ...(userGame ? { userGame } : {}),
    ...(champion ? { champion } : {}),
    ...(goalMet ? { goalMet } : {}),
    ...(fa.signed.some((x) => x.team === user)
      ? { signed: fa.signed.filter((x) => x.team === user).map((x) => x.name) }
      : {}),
    ...(offers.toUser ? { tradeOffers: offers.toUser } : {}),
    ...(staff.left.length ? { staffLeft: staff.left } : {}),
    ...(gm.userSigned.length ? { emergencySigned: gm.userSigned } : {}),
    ...(hof.inducted.length ? { hallOfFame: hof.inducted } : {}),
    ...(cut.released.length || cut.practice.length ? { cutdown: { released: cut.released, practice: cut.practice } } : {}),
    ...(dev.abilities.some((x) => x.team === user)
      ? {
          abilities: dev.abilities
            .filter((x) => x.team === user)
            .map((x) => ({
              name: x.name,
              kind: x.kind,
              ability: abilityName(x.ability),
              ...(x.from ? { from: abilityName(x.from) } : {}),
            })),
        }
      : {}),
    ...(dev.retired.length
      ? { retired: dev.retired.filter((x) => x.team === user).map(({ name, age }) => ({ name, age })) }
      : {}),
    ...(dev.growth.length ? { growth: await growthUps(db, user, dev.growth) } : {}),
    ...(seasonAwardsOut.length ? { newYear: true } : {}),
    ...(phase === 'PLAYOFF' || st.turnCode === 'W18'
      ? {
          userInPlayoffs: (await seasonGames(db, st.seasonId)).some(
            (g) =>
              g.kind === 'PLAYOFF' &&
              g.status === 'SCHEDULED' &&
              (g.home === user || g.away === user),
          ),
        }
      : {}),
  };
}

/**
 * 「今週の成長」 (T10-08): the players with their faces, the biggest rise (the attributes' sum) first,
 * then the OVR's, then the player (the same order every time).
 * @see docs/06_ui_ux.md §4.0
 */
export async function growthUps(db: SqlExecutor, user: string, lines: readonly GrowthLine[]): Promise<GrowthUp[]> {
  const bios = await playerBios(db, user);
  const arts = await clubArt(db, user);
  const sum = (x: GrowthLine) => x.ups.reduce((a, u) => a + u.to - u.from, 0);
  return [...lines]
    .sort((a, b) => sum(b) - sum(a) || b.ovrTo - b.ovrFrom - (a.ovrTo - a.ovrFrom) || a.playerId - b.playerId)
    .flatMap((x) => {
      const bio = bios.get(`P${x.playerId}`);
      if (!bio) return [];
      const art = arts.get(`P${x.playerId}`);
      return [{ ...x, portrait: { seed: bio.portraitSeed, appearance: bio.appearance }, ...(art ? { art } : {}), ...(bio.jersey !== undefined ? { jersey: bio.jersey } : {}) }];
    });
}
