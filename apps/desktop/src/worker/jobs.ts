/**
 * The worker's jobs (docs/07 §3.3): core and engine work off the UI thread. Database calls go
 * through `db` (in the worker: the relay to the UI thread). Kept apart from the worker's message
 * loop so tests can run the jobs in-process.
 * @see docs/07_tech_architecture.md §3.3
 */
import { rivalAceOf } from './rival.ts';
import { chapterSeen } from './chapters.ts';
import { goalSeen } from './goals.ts';
import { openScene, sceneLetters } from './letters.ts';
import { answerMessage, drawMessage } from './messages.ts';
import { markSeen, resetTutorial, tutorialData } from './tutorial.ts';
import {
  archetype,
  autoDepth,
  depthIssues,
  slotScore,
  defaultPlans,
  displayStats,
  expectedDefense,
  expectedOffense,
  planAdvice,
  matchKeyOptions,
  clubStrength,
  expectedWinPct,
  leagueRoster,
  newGameLeague,
  nflStandings,
  ovr,
  rankOf,
  schemeFit,
  schemeUsage,
  starsOf,
  epiphanyCandidates,
  takesKnack,
  promotionLines,
  validNickname,
  DIFFICULTIES,
  jerseyNumbers,
} from '@etoile/core';
import {
  ATTR_CODES,
  DEFAULT_DEFENSE_PLAN,
  DEFAULT_OFFENSE_PLAN,
  hash64,
  pairKey,
  positionFitPenalty,
  parseSeed,
  simulateMatch,
  teamStrength,
  type Position,
  type TeamSnapshot,
} from '@etoile/engine';
import { advanceDay, calendarData, nextStop, setting, syncCalendar } from './day.ts';
import { stageAction, chooseEvent } from './eventFlow.ts';
import { setTailwind, tailwindView } from './tailwind.ts';
import { answerPress, skipPress } from './press.ts';
import { studyData } from './study.ts';
import { chooseVenue, sceneCatalog, scenePromptOf, setVenuePhoto, visitVenue } from './venues.ts';
import { replayEvent } from './events.ts';
import { setKnackFocus } from './knacks.ts';
import { stageData } from './stage.ts';
import { albumData } from './album.ts';
import { buyCostume, setDress, wardrobeData } from './costumes.ts';
import { partnerData, partnerSession, setLearningPartner } from './partner.ts';
import { collabCards, collabLabels, collabSheet } from './collab.ts';
import { memorialData, setFaceSheet, setMemorialImage, setMemorialStyle, setStageMemorial } from './memorials.ts';
import { charactersData } from './characters.ts';
import { isRealNickname, POSITIONS } from '@etoile/content';
import {
  leagueClubs,
  loadPlan,
  loadLeagueRows,
  loadTeam,
  savePlan,
  migrate,
  playerBios,
  clubArt,
  saveDepth,
  savePlaybook,
  saveSummary,
  seasonMatches,
  writeNewGame,
  type LeagueClub,
  type SqlExecutor,
  type SqlStatement,
  loadAwards,
  gamesPlayed,
  turnState,
  type AwardRow,
} from '@etoile/persistence';
import type {
  ClubRef,
  DashboardData,
  DemoMatchSummary,
  JobResult,
  RosterData,
  RosterPlayer,
  DepthChart,
  DepthData,
  PlaybookData,
  GameplanData,
  GameplanPlan,
  MatchKeysData,
  GameplanPlayer,
  WorkerJob,
  AwardView,
} from '../ipc/protocol.ts';
import { content, setEconomyScale } from './content.ts';
import { MATCH_KEY, matchFinish, matchReport, matchStart, schedule } from './match.ts';
import { autoPractice, practiceData, savePractice } from './practice.ts';
import { delegateStatement, takeBack } from './delegate.ts';
import { decide } from './decisions.ts';
import { applyLearningSpend, learningUsesData } from './learningUses.ts';
import { faOffer, faWithdraw, freeAgentsData } from './fa.ts';
import { tradeData, tradeEvaluate, tradePropose, tradeRespond } from './trade.ts';
import { setPracticeSquad } from './gm.ts';
import { financeData, setScoutingBudget, upgradeFacility, upgradeRecovery } from './finance.ts';
import { extendStaff, fireStaff, hireStaff, staffData } from './staff.ts';
import { clubPlayers, historyData, latestNews, leagueData } from './leagueData.ts';
import { draftAdvance, draftData, draftPick, saveBoard, saveScouts, scoutingData } from './draft.ts';
import { contractsData, ensureContracts, exerciseOption, negotiate, release } from './contracts.ts';
import { advanceTurn } from './week.ts';
import {
  bulkVisualJob,
  clearVisualJob,
  replaceAssetJob,
  restoreVisualJob,
  saveAppearanceJob,
  saveVisualJob,
  saveVisualSettingsJob,
  visual,
  visualStatus,
} from './visual.ts';

/** The first season of a new game (docs/02 §4.2). */
export const FIRST_YEAR = 2027;

function demoMatch(job: Extract<WorkerJob, { kind: 'demoMatch' }>): DemoMatchSummary {
  const c = content();
  const seed = parseSeed(job.seed);
  const [home, away] = [c.league.teams[0]!, c.league.teams[1]!];
  const t0 = performance.now();
  const r = simulateMatch({
    seed,
    rules: c.rules,
    balance: c.balance,
    commentary: c.commentary,
    content: c.pack,
    epTable: c.epTable,
    abilityDefs: c.abilities,
    home: leagueRoster(home, hash64(seed, 'roster', home.id), c.positions, c),
    away: leagueRoster(away, hash64(seed, 'roster', away.id), c.positions, c),
    options: { playoff: false },
  });
  return {
    home: home.name,
    away: away.name,
    homeScore: r.finalScore.home,
    awayScore: r.finalScore.away,
    plays: r.plays.length,
    lines: r.plays
      .filter((p) => p.isKeyPlay)
      .slice(0, 8)
      .map((p) => p.text),
    ms: Math.round(performance.now() - t0),
  };
}

/** A setting written (docs/02 §14.1): the difficulty in the save's meta, the others in `game_settings`. */
function settingStatement(key: Extract<WorkerJob, { kind: 'setSetting' }>['key'], value: string) {
  const ok: Record<typeof key, (v: string) => boolean> = {
    passGameDays: (v) => v === '0' || v === '1',
    pressQuestions: (v) => v === '1' || v === '3',
    skipGuide: (v) => v === '0' || v === '1',
    fanService: (v) => /^[0-3]$/.test(v),
    romance: (v) => /^[0-2]$/.test(v),
    display: (v) => v === 'FULL' || v === 'MINIMAL',
    partners: (v) => v === 'ONE' || v === 'MANY',
    difficulty: (v) => (DIFFICULTIES as readonly string[]).includes(v),
  };
  if (!ok[key](value)) throw new Error(`bad setting ${key}=${value}`);
  return key === 'difficulty'
    ? { sql: 'UPDATE save_meta SET difficulty = ? WHERE id = 1', params: [value] }
    : { sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)', params: [key, value] };
}

/**
 * A new game (docs/02 §4.2, §13): the league with every roster, written into the open (empty)
 * database. @see docs/02 §4.2
 */
async function newGame(job: Extract<WorkerJob, { kind: 'newGame' }>, db: SqlExecutor) {
  const c = content();
  const masterSeed = parseSeed(job.masterSeed);
  const g = newGameLeague({
    content: c,
    masterSeed,
    difficulty: job.difficulty,
    ...(job.nickname !== undefined ? { nickname: job.nickname } : {}),
    firstYear: FIRST_YEAR,
  });
  await migrate(db);
  await writeNewGame(db, {
    content: c,
    league: g.league,
    year: FIRST_YEAR,
    masterSeed,
    userTeam: g.userTeam,
    difficulty: job.difficulty,
    rosters: g.rosters,
    now: job.now,
    schedule: g.schedule,
  });
  await db.execBatch(await expansionStatements(db, g, c));
  // The app starts in late February, the expansion club's first O1 (T6-03, docs/02 §16.1).
  if (job.start === 'O1') {
    await db.execBatch([
      { sql: "UPDATE save_meta SET turn_index = 0, turn_code = 'O1' WHERE id = 1" },
      { sql: "UPDATE news SET turn_index = 0, refs_json = json_set(refs_json, '$.turnCode', 'O1') WHERE kind = 'EXPANSION'" },
    ]);
  }
  if (job.settings)
    await db.execBatch([
      settingStatement('fanService', String(job.settings.fanService)),
      settingStatement('romance', String(job.settings.romance)),
      settingStatement('display', job.settings.display),
      ...(job.settings.partners ? [settingStatement('partners', job.settings.partners)] : []),
    ]);
  await db.execBatch(await openingStatements(db, c, job.settings?.display));
  const summary = await saveSummary(db);
  if (!summary) throw new Error('the new game was not written');
  return summary;
}

/**
 * The lead's opening (ADR-011, T7-11): the flag her opening event needs and the event waiting on the
 * stage, with her as A. Nothing when the character layer is at its least.
 * @see docs/02 §11.8
 */
async function openingStatements(db: SqlExecutor, c: ReturnType<typeof content>, display: string | undefined): Promise<SqlStatement[]> {
  const lead = c.relationship.lead;
  const [p] = await db.query('SELECT player_id FROM characters WHERE content_key = ?', [lead.character]);
  if (!p || p['player_id'] === null || display === 'MINIMAL') return [];
  const cal = await calendarData(db);
  return [
    { sql: "INSERT OR REPLACE INTO story_flags (scope, flag, value) VALUES ('GLOBAL', 'opening', 1)", params: [] },
    {
      sql: 'INSERT OR REPLACE INTO pending_event (id, event_id, trigger, cast_json, date, slot, place) VALUES (1, ?, ?, ?, ?, ?, NULL)',
      params: [lead.openingEvent, 'AUTO', JSON.stringify({ A: `P${Number(p['player_id'])}` }), cal.date, cal.slot],
    },
  ];
}

/**
 * The expansion start in the save (T6-01, ADR-008): the departed club as a former club (its id
 * after the league's clubs), the main characters linked to their players, and the news.
 * @see docs/02 §4.3
 */
async function expansionStatements(db: SqlExecutor, g: ReturnType<typeof newGameLeague>, c: ReturnType<typeof content>): Promise<SqlStatement[]> {
  const d = c.expansion.departed;
  const [m] = await db.query('SELECT MAX(team_id) AS m FROM teams');
  const out: SqlStatement[] = [
    {
      sql: `INSERT INTO former_teams (team_id, city, nickname, abbr, color_primary, color_secondary, color_accent, left_year)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [Number(m!['m']) + 1, d.city, d.nickname, d.id, d.colors.primary, d.colors.secondary, d.colors.accent ?? null, FIRST_YEAR],
    },
  ];
  // The unique characters linked to their players: the main fifteen on the user's club, the rivals on theirs (T6-08).
  const players = await db.query(
    `SELECT p.player_id, p.first_name, p.last_name, p.jersey_no, p.position, t.abbr, t.is_user FROM players p JOIN teams t USING (team_id) ORDER BY p.player_id`,
  );
  const fixed = new Map<string, number>();
  for (const ch of [...c.characters].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const p = players.find(
      (r) => r['first_name'] === ch.firstName && r['last_name'] === ch.lastName && (ch.role === 'MAIN' ? Number(r['is_user']) === 1 : r['abbr'] === ch.team),
    );
    out.push({ sql: 'INSERT INTO characters (content_key, player_id, role) VALUES (?, ?, ?)', params: [ch.id, p ? Number(p['player_id']) : null, ch.role] });
    if (p && ch.role === 'MAIN' && ch.jersey !== undefined) fixed.set(String(p['player_id']), ch.jersey);
    // Her own face (T7-11, docs/11 §6): the content's appearance over the drawn one.
    const a = ch.appearance;
    if (p && a)
      out.push({
        sql: `UPDATE player_appearance SET hair_color = ?, hair_style = ?, hair_length = ?, eye_color = ?, skin_tone = ?, build = ?, features_json = ?
               WHERE player_id = ?`,
        params: [a.hairColor, a.hairStyle, a.hairLength, a.eyeColor, a.skinTone, a.build, JSON.stringify(a.features), Number(p['player_id'])],
      });
  }
  // A main character's own number (Eva's 12, T7-11): the club's numbers again, with hers kept.
  const mine = players.filter((r) => Number(r['is_user']) === 1);
  const numbers = jerseyNumbers(mine.map((r) => ({ id: String(r['player_id']), position: r['position'] as Position })), fixed);
  for (const r of mine) {
    const n = numbers.get(String(r['player_id']))!;
    if (n !== Number(r['jersey_no'])) out.push({ sql: 'UPDATE players SET jersey_no = ? WHERE player_id = ?', params: [n, Number(r['player_id'])] });
  }
  const st = await turnState(db);
  out.push({
    sql: `INSERT INTO news (season_id, turn_index, kind, importance, refs_json) VALUES (?, ?, 'EXPANSION', 3, ?)`,
    params: [st.seasonId, st.turnIndex, JSON.stringify({ departed: `${d.city} ${d.nickname}`, picks: 0, turnCode: st.turnCode })],
  });
  return out;
}

const ref = (x: LeagueClub): ClubRef => ({ abbr: x.abbr, name: x.name, colors: x.colors });

/** The header and the dashboard (docs/06 §3, §4.1). @see docs/06 §4.1 */
async function dashboard(db: SqlExecutor): Promise<DashboardData> {
  const c = content();
  const summary = await saveSummary(db);
  if (!summary) throw new Error('no game open');
  const clubs = await leagueClubs(db);
  const byAbbr = new Map(clubs.map((x) => [x.abbr, x]));
  const user = clubs.find((x) => x.user)!;
  const games = await seasonMatches(db);
  const finals = games
    .filter((g) => g.kind === 'REGULAR' && g.status === 'FINAL')
    .map((g) => ({
      week: Number(g.turnCode.slice(1)),
      home: g.home,
      away: g.away,
      homeScore: g.homeScore ?? 0,
      awayScore: g.awayScore ?? 0,
    }));
  const table = nflStandings(
    clubs.map((x) => ({ id: x.abbr, division: x.division, conference: x.conference })),
    finals,
    hash64(parseSeed(summary.masterSeed), 'standings'),
  );
  const rowOf = new Map(table.rows.map((r) => [r.team, r]));
  const league = await loadLeagueRows(db);
  const tsiOf = async (abbr: string) => {
    const team = await loadTeam(db, abbr, c, { league });
    return { team, tsi: teamStrength(team, (p) => ovr(p, c.ratings)) };
  };
  const mine = await tsiOf(user.abbr);
  const me = rowOf.get(user.abbr)!;
  const next = games.find(
    (g) => g.status === 'SCHEDULED' && (g.home === user.abbr || g.away === user.abbr),
  );
  const thisTurn = next?.turnCode === summary.turnCode;
  let nextMatch: DashboardData['nextMatch'];
  if (next) {
    const venue = next.home === user.abbr ? 'HOME' : 'AWAY';
    const opp = byAbbr.get(venue === 'HOME' ? next.away : next.home)!;
    const theirs = await tsiOf(opp.abbr);
    nextMatch = {
      turnCode: next.turnCode,
      venue,
      opponent: { ...ref(opp), tsi: round1(theirs.tsi) },
      winPct: expectedWinPct(mine.tsi - theirs.tsi, venue),
      thisTurn,
    };
  }
  return {
    year: summary.year,
    turnCode: summary.turnCode,
    user: {
      ...ref(user),
      divisionName: user.divisionName,
      wins: me.wins,
      losses: me.losses,
      ties: me.ties,
      place: me.divisionPlace,
      tsi: round1(mine.tsi),
      players: mine.team.players.length,
    },
    ...(nextMatch ? { nextMatch } : {}),
    division: table.rows
      .filter((r) => r.division === user.division)
      .sort((a, b) => a.divisionPlace - b.divisionPlace)
      .map((r) => ({
        ...ref(byAbbr.get(r.team)!),
        wins: r.wins,
        losses: r.losses,
        ties: r.ties,
        pointsFor: r.pointsFor,
        pointsAgainst: r.pointsAgainst,
        place: r.divisionPlace,
        user: r.team === user.abbr,
      })),
    canAdvance: !games.some(
      (g) =>
        g.status === 'SCHEDULED' &&
        g.turnCode === summary.turnCode &&
        (g.home === user.abbr || g.away === user.abbr),
    ),
    awards: latestAwards(await loadAwards(db)),
    news: await latestNews(db),
  };
}

const MAIN_AWARDS = ['MVP', 'OPOY', 'DPOY', 'ROY', 'COMEBACK', 'COACH', 'BOWL_MVP'];

/** The last season's main awards and the latest players of the week (docs/02 §5.5). */
export function latestAwards(rows: readonly AwardRow[]): AwardView[] {
  const view = (a: AwardRow): AwardView => ({
    type: a.type,
    year: a.year,
    rank: a.rank,
    team: a.team,
    value: a.value,
    ...(a.week !== undefined ? { week: a.week } : {}),
    ...(a.slot ? { slot: a.slot } : {}),
    ...(a.player ? { player: a.player } : {}),
    ...(a.playerName ? { playerName: a.playerName } : {}),
    ...(a.position ? { position: a.position } : {}),
  });
  const season = rows.find((a) => MAIN_AWARDS.includes(a.type));
  const main = season
    ? rows.filter((a) => a.seasonId === season.seasonId && MAIN_AWARDS.includes(a.type))
    : [];
  const pow = rows.filter((a) => a.type === 'POW_OFF' || a.type === 'POW_DEF');
  const lastWeek = pow.reduce(
    (m, a) =>
      a.seasonId > m.s || (a.seasonId === m.s && (a.week ?? 0) > m.w)
        ? { s: a.seasonId, w: a.week ?? 0 }
        : m,
    { s: -1, w: -1 },
  );
  const week = pow.filter((a) => a.seasonId === lastWeek.s && (a.week ?? 0) === lastWeek.w);
  return [...week, ...main].map(view);
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** The user's roster with the card and detail of every player (docs/06 §4.2–4.4). @see docs/06 §4.2 */
async function roster(db: SqlExecutor): Promise<RosterData> {
  const c = content();
  const summary = await saveSummary(db);
  if (!summary) throw new Error('no game open');
  const club = (await leagueClubs(db)).find((x) => x.user)!;
  const team = await loadTeam(db, club.abbr, c);
  const bios = await playerBios(db, club.abbr);
  const arts = await clubArt(db, club.abbr);
  const abilityDefs = new Map(c.abilities.map((a) => [a.id, a]));
  const seed = hash64(parseSeed(summary.masterSeed), 'scheme-fit', club.abbr);
  const usage = schemeUsage(team, c, seed);
  const neutral = schemeUsage(defaultPlans(team), c, seed);
  const nameOf = new Map(team.players.map((p) => [p.id, p.name ?? p.id]));
  // Epiphany candidates and promotion lines (T4-12): this season's games so far.
  const played = await gamesPlayed(db, (await turnState(db)).seasonId);
  const ja = (id: string) => abilityDefs.get(id)?.nameJa ?? id;
  const knackRows = new Map<string, { id: string; level: number; points: number }[]>();
  for (const r of await db.query('SELECT player_id, ability_id, level, points FROM player_knacks ORDER BY player_id, ability_id'))
    knackRows.set(`P${Number(r['player_id'])}`, [
      ...(knackRows.get(`P${Number(r['player_id'])}`) ?? []),
      { id: String(r['ability_id']), level: Number(r['level']), points: Number(r['points']) },
    ]);
  const perKnackLevel = c.abilityGrowth.knack.pointsPerLevel;
  // The team cards (T12-14): the potential grade, the unique characters (main ones) and the affinity level.
  const grades = new Map(
    (await db.query('SELECT p.player_id, p.potential_grade FROM players p JOIN teams t USING (team_id) WHERE t.abbr = ?', [club.abbr])).map((r) => [
      `P${Number(r['player_id'])}`,
      String(r['potential_grade']),
    ]),
  );
  const roles = new Map(c.characters.map((d) => [d.id, d.role]));
  const charRows = await db.query('SELECT content_key, player_id FROM characters WHERE player_id IS NOT NULL ORDER BY player_id');
  const charOf = new Map(charRows.map((r) => [`P${Number(r['player_id'])}`, roles.get(String(r['content_key'])) ?? 'RIVAL']));
  const keyOf = new Map(charRows.map((r) => [`P${Number(r['player_id'])}`, String(r['content_key'])]));
  const bond = new Map((await db.query('SELECT player_id, level FROM relationships')).map((r) => [`P${Number(r['player_id'])}`, Number(r['level'])]));
  const knackFocus = new Map((await db.query('SELECT player_id, ability_id FROM knack_focus')).map((r) => [`P${Number(r['player_id'])}`, String(r['ability_id'])]));
  const growthOf = (p: (typeof team.players)[number], age: number): RosterPlayer['growth'] => {
    const holder = { position: p.position, age, attrs: p.attrs, abilities: p.abilities };
    const candidates = epiphanyCandidates(holder, { snapShare: 1, practiced: new Set() }, c.abilities, c.abilityGrowth)
      .sort((a, b) => b.level - b.minLevel - (a.level - a.minLevel) || (a.id < b.id ? -1 : 1))
      .slice(0, 5)
      .map((x) => ({ nameJa: ja(x.id), rarity: abilityDefs.get(x.id)?.rarity ?? '', level: Math.round(x.level), minLevel: x.minLevel }));
    const lines = promotionLines(holder, { games: played.get(p.id) ?? 0, awards: [] }, c.abilities, c.abilityGrowth).map((l) => ({
      from: ja(l.from),
      to: ja(l.to),
      kind: l.kind,
      level: Math.round(l.level),
      minLevel: l.minLevel,
      games: l.games,
      minGames: l.minGames,
    }));
    // Knacks (T6-11): what she holds, what they can be pointed at, the choice.
    const mineK = knackRows.get(p.id) ?? [];
    const choices = epiphanyCandidates(holder, { snapShare: 1, practiced: new Set() }, c.abilities, c.abilityGrowth)
      .filter((x) => abilityDefs.get(x.id) && takesKnack(abilityDefs.get(x.id)!))
      .map((x) => ({ id: x.id, nameJa: ja(x.id) }));
    const focus = knackFocus.get(p.id);
    return {
      candidates,
      lines,
      knacks: mineK.map((k) => ({
        id: k.id,
        nameJa: ja(k.id),
        level: k.level,
        ...(k.level < c.abilityGrowth.knack.maxLevel ? { toNext: perKnackLevel - (k.points % perKnackLevel) } : {}),
      })),
      knackChoices: choices,
      ...(focus ? { knackFocus: focus } : {}),
    };
  };
  const players = team.players.map((p): RosterPlayer => {
    const bio = bios.get(p.id)!;
    const o = ovr(p, c.ratings);
    const fit = schemeFit(p, team, c, seed, usage, neutral);
    return {
      id: p.id,
      name: p.name ?? p.id,
      portrait: { seed: bio.portraitSeed, appearance: bio.appearance },
      ...(arts.has(p.id) ? { art: arts.get(p.id)! } : {}),
      ...(bio.jersey !== undefined ? { jersey: bio.jersey } : {}),
      position: p.position,
      age: summary.year - bio.birthYear,
      ovr: o,
      stars: starsOf(o, c.ratings),
      ovrRank: rankOf(o, c.ratings),
      // The potential stays hidden (docs/04 §1) but for the main characters, whose S is part of their story (docs/02 §11.7).
      ...(grades.has(p.id) && charOf.get(p.id) === 'MAIN' ? { potential: grades.get(p.id)! } : {}),
      ...(charOf.has(p.id) ? { character: { main: charOf.get(p.id) === 'MAIN', level: bond.get(p.id) ?? 1, key: keyOf.get(p.id)! } } : {}),
      archetype: archetype(p, c).ja,
      stats: displayStats(p, c.ratings),
      abilities: p.abilities.flatMap((id) => {
        const a = abilityDefs.get(id);
        if (!a) return [];
        return [
          {
            id,
            name: a.name,
            nameJa: a.nameJa,
            rarity: a.rarity,
            category: a.category,
            description: a.description,
            counters: (a.counters ?? []).map((k) => ({
              nameJa:
                (k.ability && abilityDefs.get(k.ability)?.nameJa) || (k.ability ?? k.tag ?? ''),
              effect: k.effect,
            })),
          },
        ];
      }),
      growth: growthOf(p, summary.year - bio.birthYear),
      condition: p.condition,
      morale: bio.morale,
      fatigue: bio.seasonFatigue,
      heightCm: bio.heightCm,
      weightKg: bio.weightKg,
      handedness: bio.handedness,
      region: bio.region,
      nativeLang: bio.nativeLang,
      attrs: ATTR_CODES.map((k) => ({
        key: k,
        value: p.attrs[k],
        rank: rankOf(p.attrs[k], c.ratings),
      })),
      fit: (Object.entries(p.fit) as [Position, number][])
        .filter(([, v]) => v > 0)
        .sort(([a, x], [b, y]) => (a === p.position ? -1 : b === p.position ? 1 : y - x))
        .map(([pos, v]) => ({ position: pos, proficiency: v, ovr: ovr(p, c.ratings, pos) })),
      ...(fit
        ? {
            schemeFit: {
              fit: Math.round(fit.fit),
              families: fit.families
                .slice(0, 3)
                .map((f) => ({ family: f.family, contribution: round1(f.contribution) })),
            },
          }
        : {}),
      chemistry: team.players
        .filter((q) => q.id !== p.id)
        .map((q) => ({
          id: q.id,
          name: nameOf.get(q.id)!,
          value: team.chemistry?.[pairKey(p.id, q.id)] ?? 0,
        }))
        .filter((x) => x.value > 0)
        .sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1))
        .slice(0, 8),
    };
  });
  return { club: ref(club), players };
}

/** The user's club, loaded (the depth chart's jobs). */
async function userTeam(db: SqlExecutor) {
  const c = content();
  const club = (await leagueClubs(db)).find((x) => x.user);
  if (!club) throw new Error('no game open');
  return { c, club, team: await loadTeam(db, club.abbr, c) };
}

/** The depth chart screen's data (docs/06 §4.2). @see docs/06 §4.2 */
async function depth(db: SqlExecutor): Promise<DepthData> {
  const { c, club, team } = await userTeam(db);
  const bios = await playerBios(db, club.abbr);
  return {
    club: ref(club),
    players: team.players.map((p) => ({
      id: p.id,
      name: p.name ?? p.id,
      ...(bios.get(p.id)?.jersey !== undefined ? { jersey: bios.get(p.id)!.jersey! } : {}),
      position: p.position,
      ovr: ovr(p, c.ratings),
      ovrAt: Object.fromEntries(POSITIONS.map((pos) => [pos, ovr(p, c.ratings, pos)])) as Record<
        Position,
        number
      >,
      scoreAt: Object.fromEntries(
        POSITIONS.map((pos) => [
          pos,
          round1(ovr(p, c.ratings, pos) + positionFitPenalty(p.fit[pos] ?? 0, c.balance)),
        ]),
      ) as Record<Position, number>,
      fit: p.fit,
      returner: Math.round(slotScore(p, 'KR', c)),
    })),
    depth: team.depth,
  };
}

/** Saves a depth chart after checking it has no errors (empty slots, unknown players). */
async function saveDepthJob(db: SqlExecutor, chart: DepthChart): Promise<DepthData> {
  const { club, team } = await userTeam(db);
  const errors = depthIssues(team, chart).filter(
    (i) => i.kind === 'EMPTY' || i.kind === 'UNKNOWN_PLAYER',
  );
  if (errors.length)
    throw new Error(`depth chart: ${errors.map((e) => `${e.kind} ${e.slot}`).join(', ')}`);
  await saveDepth(db, club.abbr, chart);
  // The GM set it: the depth chart is no longer Hélène's (T21-05).
  await takeBack(db, 'DEPTH');
  return depth(db);
}

/** The playbook screen's data (docs/06 §4.5): the content's plays with the team's entries. */
async function playbook(db: SqlExecutor): Promise<PlaybookData> {
  const { c, team } = await userTeam(db);
  const p = c.pack;
  return {
    formations: p.formations.map((f) => ({
      id: f.id,
      nameJa: f.nameJa,
      qb: f.qb,
      variants: f.variants as Record<string, Record<string, string>>,
    })),
    fronts: p.fronts.map((f) => ({ id: f.id, nameJa: f.nameJa })),
    coverages: Object.fromEntries(p.coverages.map((x) => [x.id, x.nameJa])),
    routes: Object.fromEntries(
      p.routes.map((r) => [
        r.id,
        {
          nameJa: r.nameJa,
          depth: r.depth,
          dir: r.lateral.dir,
          ...(r.lateral.cols ? { cols: r.lateral.cols.min } : {}),
          cls: r.class,
        },
      ]),
    ),
    runConcepts: Object.fromEntries(
      p.runConcepts.map((r) => [
        r.id,
        { nameJa: r.nameJa, gaps: r.targetGaps, pullers: r.pullers ?? [] },
      ]),
    ),
    roles: Object.fromEntries(
      p.roles.map((r) => [r.id, { nameJa: r.nameJa, kind: r.kind, cells: r.cells ?? [] }]),
    ),
    offense: p.offPlays
      .filter((x) => x.kind === 'PASS' || x.kind === 'RUN')
      .map((x) => ({
        id: x.id,
        nameJa: x.nameJa,
        formation: x.formation,
        personnel: x.personnel,
        kind: x.kind as 'PASS' | 'RUN',
        family: x.family,
        routes: Object.fromEntries(
          Object.entries(x.routes ?? {}).map(([slot, r]) => [slot, r.route]),
        ),
        progression: x.progression ?? [],
        ...(x.run ? { run: { concept: x.run.concept, carrier: x.run.carrier } } : {}),
        aiTags: x.aiTags,
        baseWeight: x.baseWeight,
      })),
    defense: p.defCalls.map((x) => ({
      id: x.id,
      nameJa: x.nameJa,
      front: x.front,
      coverage: x.coverage,
      blitz: x.blitz !== undefined,
      assignments: x.assignments as Record<string, { role: string; side?: string }>,
      aiTags: x.aiTags,
      baseWeight: x.baseWeight,
    })),
    entries: { offense: team.playbook?.offense ?? {}, defense: team.playbook?.defense ?? {} },
  };
}

/** A team's plan, complete (defaults where it has none). */
function fullPlan(team: TeamSnapshot): GameplanPlan {
  return {
    plan: team.plan ?? DEFAULT_OFFENSE_PLAN,
    defensePlan: team.defensePlan ?? DEFAULT_DEFENSE_PLAN,
    rotation: team.rotation ?? { offense: 'STANDARD', defense: 'STANDARD' },
  };
}
const withPlan = (team: TeamSnapshot, p: GameplanPlan): TeamSnapshot => ({ ...team, ...p });

/** The user's next game: opponent and venue (none after the season). */
async function nextGame(db: SqlExecutor, user: string) {
  const next = (await seasonMatches(db, { team: user })).find(
    (g) => g.status === 'SCHEDULED' && (g.home === user || g.away === user),
  );
  if (!next) return null;
  const venue: 'HOME' | 'AWAY' = next.home === user ? 'HOME' : 'AWAY';
  return { turnCode: next.turnCode, venue, opponent: venue === 'HOME' ? next.away : next.home };
}

/** The game plan screen with the scouting of the next opponent (docs/06 §4.6–4.7). */
async function gameplan(db: SqlExecutor): Promise<GameplanData> {
  const c = content();
  const clubs = await leagueClubs(db);
  const club = clubs.find((x) => x.user);
  if (!club) throw new Error('no game open');
  const next = await nextGame(db, club.abbr);
  const saved = await loadPlan(db, club.abbr, next?.opponent);
  const team = await loadTeam(db, club.abbr, c, next ? { opponent: next.opponent } : {});
  const bios = await playerBios(db, club.abbr);
  const abilityDefs = new Map(c.abilities.map((a) => [a.id, a]));
  const pc = { pack: c.pack, balance: c.balance, rules: c.rules };
  const o = (p: TeamSnapshot['players'][number]) => ovr(p, c.ratings);
  const player = (
    p: TeamSnapshot['players'][number],
    jersey: number | undefined,
  ): GameplanPlayer => ({
    id: p.id,
    name: p.name ?? p.id,
    ...(jersey !== undefined ? { jersey } : {}),
    position: p.position,
    ovr: o(p),
    spd: p.attrs.SPD,
    abilities: p.abilities.flatMap((id) => {
      const a = abilityDefs.get(id);
      return a ? [{ nameJa: a.nameJa, rarity: a.rarity, description: a.description }] : [];
    }),
  });
  const plan = fullPlan(team);
  let opponent: GameplanData['opponent'];
  let advice: GameplanData['advice'] = [];
  if (next) {
    const opp = clubs.find((x) => x.abbr === next.opponent)!;
    const theirs = await loadTeam(db, opp.abbr, c);
    const theirBios = await playerBios(db, opp.abbr);
    const offense = expectedOffense(theirs, pc);
    const defense = expectedDefense(theirs, pc);
    const byOvr = [...theirs.players].sort((a, b) => o(b) - o(a) || (a.id < b.id ? -1 : 1));
    const wrs = byOvr.filter((p) => p.position === 'WR');
    const qbId = theirs.depth.QB?.[0];
    const shown = new Set([...byOvr.slice(0, 4), ...wrs.slice(0, 4)].map((p) => p.id));
    if (qbId) shown.add(qbId);
    opponent = {
      club: ref(opp),
      turnCode: next.turnCode,
      venue: next.venue,
      players: byOvr
        .filter((p) => shown.has(p.id))
        .map((p) => player(p, theirBios.get(p.id)?.jersey)),
      keyPlayers: byOvr.slice(0, 4).map((p) => p.id),
      ...(wrs[0] ? { wr1: wrs[0].id } : {}),
      ...(qbId ? { qb: qbId } : {}),
      offense,
      defense,
      passRatio: fullPlan(theirs).plan.passRatio,
    };
    advice = planAdvice({
      own: team,
      opponent: theirs,
      oppOffense: offense,
      oppDefense: defense,
      ovr: o,
    });
  }
  return {
    plan,
    forOpponent: saved.forOpponent,
    players: [...team.players]
      .sort((a, b) => o(b) - o(a) || (a.id < b.id ? -1 : 1))
      .map((p) => player(p, bios.get(p.id)?.jersey)),
    preview: { offense: expectedOffense(team, pc), defense: expectedDefense(team, pc) },
    ...(opponent ? { opponent } : {}),
    advice,
    coverages: Object.fromEntries(c.pack.coverages.map((x) => [x.id, x.nameJa])),
  };
}

/**
 * 「今日の鍵」 (T20-01, docs/02 §17.4): the three cards for the user's next game — the coach's plan
 * and two named keys (core `matchKeyOptions`), each previewed with the game plan screen's own
 * functions — the opponent's tendency and the club's strength. Also the plans, for choosing.
 * @see docs/02_gdd.md §17.4
 */
async function matchKeys(db: SqlExecutor) {
  const c = content();
  const clubs = await leagueClubs(db);
  const club = clubs.find((x) => x.user);
  if (!club) throw new Error('no game open');
  const match = (await seasonMatches(db, { team: club.abbr })).find((g) => g.status === 'SCHEDULED' && (g.home === club.abbr || g.away === club.abbr));
  if (!match) throw new Error('no game to play');
  const oppAbbr = match.home === club.abbr ? match.away : match.home;
  const opp = clubs.find((x) => x.abbr === oppAbbr)!;
  const team = await loadTeam(db, club.abbr, c, { opponent: oppAbbr });
  const theirs = await loadTeam(db, oppAbbr, c);
  const pc = { pack: c.pack, balance: c.balance, rules: c.rules };
  const o = (p: TeamSnapshot['players'][number]) => ovr(p, c.ratings);
  const offense = expectedOffense(theirs, pc);
  const defense = expectedDefense(theirs, pc);
  const advice = planAdvice({ own: team, opponent: theirs, oppOffense: offense, oppDefense: defense, ovr: o });
  const base = fullPlan(team);
  const options = matchKeyOptions(base, advice, c.gameplanKeys);
  const raw = await setting(db, MATCH_KEY);
  const saved = raw ? (JSON.parse(raw) as { match: number; key: string }) : undefined;
  const top = defense.coverages[0];
  const rival = await rivalAceOf(db, oppAbbr);
  const data: MatchKeysData = {
    opponent: ref(opp),
    tendency: {
      runPct: Math.round(offense.runPct),
      blitzPct: Math.round(defense.blitzPct),
      ...(top ? { coverage: c.pack.coverages.find((x) => x.id === top.coverage)?.nameJa ?? top.coverage } : {}),
    },
    strength: clubStrength(team, o).best,
    cards: options.map((x) => {
      const t = withPlan(team, { ...base, plan: x.plan, defensePlan: x.defensePlan });
      return { id: x.id, lean: x.lean, runPct: Math.round(expectedOffense(t, pc).runPct), blitzPct: Math.round(expectedDefense(t, pc).blitzPct), deepShots: x.plan.deepShots };
    }),
    ...(saved && saved.match === match.id ? { chosen: saved.key } : {}),
    ...(rival ? { rival } : {}),
  };
  return { data, options, match: match.id };
}

/**
 * Chooses a card of 「今日の鍵」 for the next game (null: none, the plan as it is). Only this game's
 * plan: the saved plan is not touched, and the choice is dropped after the game (`matchFinish`).
 * @see docs/02_gdd.md §17.4
 */
async function chooseMatchKey(db: SqlExecutor, key: string | null): Promise<void> {
  if (key === null) {
    await db.execBatch([{ sql: 'DELETE FROM game_settings WHERE key = ?', params: [MATCH_KEY] }]);
    return;
  }
  const { options, match } = await matchKeys(db);
  const o = options.find((x) => x.id === key);
  if (!o) throw new Error(`no key ${key}`);
  await db.execBatch([
    { sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)', params: [MATCH_KEY, JSON.stringify({ match, key, plan: o.plan, defensePlan: o.defensePlan })] },
  ]);
}

/** The expected calls of a plan being edited (docs/06 §4.6: updated at once). */
async function gameplanPreview(db: SqlExecutor, p: GameplanPlan) {
  const { c, team } = await userTeam(db);
  const t = withPlan(team, p);
  const pc = { pack: c.pack, balance: c.balance, rules: c.rules };
  return { offense: expectedOffense(t, pc), defense: expectedDefense(t, pc) };
}

/** The current year's cap ÷ the first year's (1 before a save exists). */
async function capScale(db: SqlExecutor): Promise<number> {
  try {
    const [r] = await db.query(
      'SELECT s.salary_cap_m AS cap FROM save_meta m JOIN seasons s ON s.season_id = m.current_season_id',
    );
    const cap = Number(r?.['cap'] ?? 0);
    return cap > 0 ? cap / content().economy.cap.first : 1;
  } catch {
    return 1;
  }
}

export async function runJob(job: WorkerJob, db: SqlExecutor): Promise<JobResult> {
  // Salaries grow with the cap (T4-14): the economy of the save's current year.
  setEconomyScale(await capScale(db));
  switch (job.kind) {
    case 'demoMatch':
      return { kind: 'demoMatch', match: demoMatch(job) };
    case 'newGame': {
      const summary = await newGame(job, db);
      await ensureContracts(db);
      return { kind: 'newGame', summary };
    }
    case 'dashboard':
      return { kind: 'dashboard', data: await dashboard(db) };
    case 'calendar':
      return { kind: 'calendar', data: await calendarData(db) };
    case 'stage':
      return { kind: 'stage', data: await stageData(db) };
    case 'album':
      return { kind: 'album', data: await albumData(db) };
    case 'wardrobe':
      return { kind: 'wardrobe', data: await wardrobeData(db, job.player) };
    case 'setDress':
      return { kind: 'setDress', data: await setDress(db, job.player, job.outfit) };
    case 'buyCostume':
      return { kind: 'buyCostume', data: await buyCostume(db, job) };
    case 'partner':
      return { kind: 'partner', data: await partnerData(db, job.character) };
    case 'studyData':
      return { kind: 'studyData', data: await studyData(db, job.character) };
    case 'setLearningPartner':
      return { kind: 'setLearningPartner', data: await setLearningPartner(db, job.character) };
    case 'collabPrompt':
      return { kind: 'collabPrompt', data: await collabSheet(db, job) };
    case 'collabLabels':
      return { kind: 'collabLabels', data: collabLabels(job.requests) };
    case 'collabCards':
      return { kind: 'collabCards', data: await collabCards(db, job) };
    case 'partnerSession':
      return { kind: 'partnerSession', data: await partnerSession(db) };
    case 'memorials':
      return { kind: 'memorials', data: await memorialData(db) };
    case 'setMemorialImage':
      return { kind: 'setMemorialImage', data: await setMemorialImage(db, job.id, job.hash) };
    case 'setMemorialStyle':
      return { kind: 'setMemorialStyle', data: await setMemorialStyle(db, job.style) };
    case 'setFaceSheet':
      await setFaceSheet(db, job.id, job.text);
      return { kind: 'setFaceSheet', data: await charactersData(db) };
    case 'setStageMemorial':
      return { kind: 'setStageMemorial', data: await setStageMemorial(db, job.id) };
    case 'characters':
      return { kind: 'characters', data: await charactersData(db) };
    case 'knackSummary': {
      // The resource screen (T22-04): knack levels on the user club, and the players holding them.
      const [r] = await db.query(
        `SELECT COALESCE(SUM(k.level), 0) AS levels, COUNT(DISTINCT CASE WHEN k.level > 0 THEN k.player_id END) AS players
           FROM player_knacks k JOIN players p ON p.player_id = k.player_id JOIN teams t ON t.team_id = p.team_id WHERE t.is_user = 1`,
      );
      return { kind: 'knackSummary', levels: Number(r?.['levels'] ?? 0), players: Number(r?.['players'] ?? 0) };
    }
    case 'advanceDay':
      return { kind: 'advanceDay', data: await advanceDay(db, job.action) };
    case 'nextStop':
      return { kind: 'nextStop', data: await nextStop(db) };
    case 'setTailwind': {
      const accepted = await setTailwind(db, job.answers, job.pct);
      const tw = await tailwindView(db);
      return { kind: 'setTailwind', data: { accepted, ...(tw ? { tailwind: tw } : {}) } };
    }
    case 'stageAction':
      return { kind: 'stageAction', data: await stageAction(db, job.action, job.partner, job.spot, job.promise, job.genre, job.short === true) };
    case 'chooseEvent':
      return { kind: 'chooseEvent', data: await chooseEvent(db, job.choice) };
    case 'visitVenue':
      return { kind: 'visitVenue', data: await visitVenue(db, job.venue, job.partner, job.promise) };
    case 'chooseVenue':
      return { kind: 'chooseVenue', data: await chooseVenue(db, job.choice) };
    case 'venuePhoto':
      await setVenuePhoto(db, job.hash);
      return { kind: 'venuePhoto' };
    case 'openScene':
      await openScene(db, job.id);
      return { kind: 'openScene' };
    case 'answerPress':
      return { kind: 'answerPress', data: await answerPress(db, job.matchId, job.answers) };
    case 'chapterSeen':
      await chapterSeen(db, job.chapter);
      return { kind: 'chapterSeen' };
    case 'goalSeen':
      await goalSeen(db, job.year);
      return { kind: 'goalSeen' };
    case 'skipPress':
      await skipPress(db, job.matchId);
      return { kind: 'skipPress' };
    case 'topicLikes': {
      // T15-08: the club's characters' liked genres (the topic picker puts them first).
      const defs = new Map(content().characters.map((c) => [c.id, c.topicLikes ?? []]));
      const rows = await db.query(
        `SELECT c.player_id, c.content_key FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id
          WHERE t.is_user = 1 ORDER BY c.player_id`,
      );
      const likes: Record<string, readonly string[]> = {};
      for (const r of rows) {
        const l = defs.get(String(r['content_key'])) ?? [];
        if (l.length) likes[`P${Number(r['player_id'])}`] = l;
      }
      return { kind: 'topicLikes', data: { likes } };
    }
    case 'letters':
      return { kind: 'letters', data: { letters: await sceneLetters(db), answers: content().relationship.letters.answers } };
    case 'drawMessage':
      return { kind: 'drawMessage', data: (await drawMessage(db, job.n)) ?? null };
    case 'answerMessage':
      return { kind: 'answerMessage', data: await answerMessage(db, job.id, job.reply) };
    case 'sceneCatalog':
      return { kind: 'sceneCatalog', data: await sceneCatalog(db) };
    case 'scenePrompt':
      return { kind: 'scenePrompt', data: await scenePromptOf(db, job.character, job.venue, job.seed) };
    case 'setKnackFocus':
      await setKnackFocus(db, job.playerId, job.ability);
      return { kind: 'setKnackFocus', data: { ok: true } };
    case 'replayEvent':
      return { kind: 'replayEvent', data: await replayEvent(db, job.id) };
    case 'setSetting':
      await db.execBatch([settingStatement(job.key, job.value)]);
      return { kind: 'setSetting', data: await calendarData(db) };
    case 'setDelegate':
      // T21-05: an item left to Hélène; the depth chart and practice become hers at once.
      await db.execBatch([delegateStatement(job.item, job.on)]);
      if (job.on && job.item === 'DEPTH') {
        const { c, club, team } = await userTeam(db);
        await saveDepth(db, club.abbr, autoDepth(team, c));
      }
      if (job.on && job.item === 'PRACTICE') await autoPractice(db);
      return { kind: 'setDelegate', data: await stageData(db) };
    case 'decide':
      // T21-06: a decision card's choice, carried out by the real negotiation.
      return { kind: 'decide', data: await decide(db, job.playerId, job.choice) };
    case 'renameClub': {
      // The club's name can be changed in the settings (T6-01, docs/02 §4.3).
      const name = job.nickname.trim();
      if (!validNickname(name) || isRealNickname(name)) throw new Error('INVALID_NICKNAME');
      await db.execBatch([{ sql: 'UPDATE teams SET nickname = ? WHERE is_user = 1', params: [name] }]);
      return { kind: 'renameClub', data: await dashboard(db) };
    }
    case 'tutorial':
      return { kind: 'tutorial', data: await tutorialData(db) };
    case 'tutorialSeen':
      return { kind: 'tutorialSeen', data: await markSeen(db, job.screen) };
    case 'tutorialReset':
      return { kind: 'tutorialReset', data: await resetTutorial(db) };
    case 'roster':
      return { kind: 'roster', data: await roster(db) };
    case 'depth':
      return { kind: 'depth', data: await depth(db) };
    case 'autoDepth': {
      const { c, team } = await userTeam(db);
      return { kind: 'autoDepth', depth: autoDepth(team, c) };
    }
    case 'saveDepth':
      return { kind: 'saveDepth', data: await saveDepthJob(db, job.depth) };
    case 'playbook':
      return { kind: 'playbook', data: await playbook(db) };
    case 'gameplan':
      return { kind: 'gameplan', data: await gameplan(db) };
    case 'matchKeys':
      return { kind: 'matchKeys', data: (await matchKeys(db)).data };
    case 'chooseMatchKey':
      await chooseMatchKey(db, job.key);
      return { kind: 'chooseMatchKey' };
    case 'freeAgents':
      return { kind: 'freeAgents', data: await freeAgentsData(db) };
    case 'faOffer': {
      const r = await faOffer(db, job.player, job.offer);
      return { kind: 'faOffer', ...(r.answer ? { answer: r.answer } : {}), data: r.data };
    }
    case 'faWithdraw':
      return { kind: 'faWithdraw', data: await faWithdraw(db, job.player) };
    case 'trade':
      return { kind: 'trade', data: await tradeData(db, job.partner) };
    case 'scouting':
      return { kind: 'scouting', data: await scoutingData(db) };
    case 'saveScouts':
      return { kind: 'saveScouts', data: await saveScouts(db, job.scouts) };
    case 'saveBoard':
      return { kind: 'saveBoard', data: await saveBoard(db, job.players) };
    case 'draft':
      return { kind: 'draft', data: await draftData(db) };
    case 'draftAdvance':
      return { kind: 'draftAdvance', data: await draftAdvance(db) };
    case 'draftPick':
      return { kind: 'draftPick', data: await draftPick(db, job.player) };
    case 'tradeEvaluate':
      return { kind: 'tradeEvaluate', verdict: await tradeEvaluate(db, job.partner, job.give, job.get, job.givePicks, job.getPicks) };
    case 'tradePropose': {
      const r = await tradePropose(db, job.partner, job.give, job.get, job.givePicks, job.getPicks);
      return { kind: 'tradePropose', verdict: r.verdict, data: r.data };
    }
    case 'tradeRespond':
      return { kind: 'tradeRespond', data: await tradeRespond(db, job.trade, job.accept) };
    case 'contracts':
      return { kind: 'contracts', data: await contractsData(db) };
    case 'negotiate': {
      const r = await negotiate(db, job.player, job.offer);
      return { kind: 'negotiate', answer: r.answer, data: r.data };
    }
    case 'releasePlayer':
      return { kind: 'releasePlayer', data: await release(db, job.player) };
    case 'setPractice':
      await setPracticeSquad(db, job.player, job.on);
      return { kind: 'setPractice', data: await contractsData(db) };
    case 'exerciseOption':
      return { kind: 'exerciseOption', data: await exerciseOption(db, job.player) };
    case 'staff':
      return { kind: 'staff', data: await staffData(db) };
    case 'hireStaff':
      return { kind: 'hireStaff', data: await hireStaff(db, job.staff) };
    case 'fireStaff':
      return { kind: 'fireStaff', data: await fireStaff(db, job.staff) };
    case 'extendStaff':
      return { kind: 'extendStaff', data: await extendStaff(db, job.staff) };
    case 'finance':
      return { kind: 'finance', data: await financeData(db) };
    case 'league':
      return { kind: 'league', data: await leagueData(db) };
    case 'clubPlayers':
      return { kind: 'clubPlayers', data: await clubPlayers(db, job.team) };
    case 'history':
      return { kind: 'history', data: await historyData(db, job.team) };
    case 'upgradeFacility':
      return { kind: 'upgradeFacility', data: await upgradeFacility(db, job.facility) };
    case 'upgradeRecovery':
      return { kind: 'upgradeRecovery', data: await upgradeRecovery(db) };
    case 'setScoutingBudget':
      return { kind: 'setScoutingBudget', data: await setScoutingBudget(db, job.budget) };
    case 'practice':
      return { kind: 'practice', data: await practiceData(db) };
    case 'learningUses':
      return { kind: 'learningUses', data: await learningUsesData(db) };
    case 'learningSpend': {
      const r = await applyLearningSpend(db, job);
      return r.ok ? { kind: 'learningSpend', ok: true, ...(r.growth ? { growth: r.growth } : {}) } : { kind: 'learningSpend', ok: false, reason: r.reason };
    }
    case 'savePractice':
      await savePractice(db, job.plan, job.menus);
      await takeBack(db, 'PRACTICE');
      return { kind: 'savePractice', data: await practiceData(db) };
    case 'gameplanPreview':
      return { kind: 'gameplanPreview', preview: await gameplanPreview(db, job.plan) };
    case 'saveGameplan': {
      const club = (await leagueClubs(db)).find((x) => x.user)!;
      const next = await nextGame(db, club.abbr);
      if (job.forOpponent && !next) throw new Error('no next opponent');
      await savePlan(db, club.abbr, job.plan, job.forOpponent ? next!.opponent : undefined);
      return { kind: 'saveGameplan', data: await gameplan(db) };
    }
    case 'savePlaybook': {
      const club = (await leagueClubs(db)).find((x) => x.user)!;
      await savePlaybook(db, club.abbr, job.side, job.entries);
      return { kind: 'savePlaybook', data: await playbook(db) };
    }
    case 'matchStart':
      return { kind: 'matchStart', data: await matchStart(db) };
    case 'matchFinish':
      return { kind: 'matchFinish', data: await matchFinish(db, job.plan) };
    case 'advanceTurn': {
      const data = await advanceTurn(db, job.auto ?? false);
      await syncCalendar(db);
      return { kind: 'advanceTurn', data };
    }
    case 'schedule':
      return { kind: 'schedule', data: await schedule(db) };
    case 'matchReport':
      return { kind: 'matchReport', data: await matchReport(db, job.matchId) };
    case 'visual':
      return { kind: 'visual', data: await visual(db, job.player) };
    case 'saveVisual':
      return { kind: 'saveVisual', data: await saveVisualJob(db, job.player, job.slots) };
    case 'restoreVisual':
      return {
        kind: 'restoreVisual',
        data: await restoreVisualJob(db, job.player, job.slot, job.version),
      };
    case 'clearVisual':
      return { kind: 'clearVisual', data: await clearVisualJob(db, job.player) };
    case 'saveAppearance':
      return {
        kind: 'saveAppearance',
        data: await saveAppearanceJob(db, job.player, job.appearance, job.memo),
      };
    case 'visualStatus':
      return { kind: 'visualStatus', data: await visualStatus(db) };
    case 'saveVisualSettings':
      return { kind: 'saveVisualSettings', data: await saveVisualSettingsJob(db, job.settings) };
    case 'bulkVisual':
      return { kind: 'bulkVisual', data: await bulkVisualJob(db, job.items) };
    case 'replaceAsset':
      return { kind: 'replaceAsset', data: await replaceAssetJob(db, job.from, job.to) };
  }
}
