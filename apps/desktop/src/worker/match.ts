/**
 * Watching the user's game (docs/06 §5; T3-09c): the first half, the halftime report, the second
 * half with the halftime plan, then the game and the rest of the week saved. The game paused at
 * halftime lives only in the worker; if it is lost, the seed replays the first half exactly.
 * @see docs/06_ui_ux.md §5
 */
import { rivalIdsOf } from './rival.ts';
import {
  TURNS_PER_YEAR,
  chemistryAfterMatch,
  chemistryDecay,
  halftimeReport,
  ovr,
  recoveredWeeks,
  reasons,
  successful,
  completeDepth,
  highlightsOf,
  isBigPlay,
  mvpLine,
  type HighlightReason,
} from '@etoile/core';
import {
  DEFAULT_DEFENSE_PLAN,
  DEFAULT_OFFENSE_PLAN,
  createMatch,
  notableAbilities,
  parseSeed,
  simulateMatch,
  type MatchResult,
  type MatchSetup,
  type MatchSim,
  type PlayRecord,
  type TeamSide,
  type TeamSnapshot,
  type OffensePlan,
  type DefensePlan,
} from '@etoile/engine';
import {
  leagueClubs,
  loadMatchReport,
  loadLeagueRows,
  loadTeam,
  chemistryStatements,
  injuryStatements,
  matchResultStatements,
  clubArt,
  playerBios,
  seasonMatches,
  turnState,
  type SavedPlay,
  type SeasonMatch,
  type SqlExecutor,
  type SqlStatement,
} from '@etoile/persistence';
import type {
  ClubRef,
  GameplanPlan,
  GameplanPlayer,
  MatchFace,
  MatchFinishData,
  MatchMvp,
  MatchReportData,
  MatchStartData,
  PlayView,
  ScheduleData,
} from '../ipc/protocol.ts';
import { content } from './content.ts';
import { facilityLevels } from './finance.ts';
import { withClub } from './staff.ts';
import { calendarData } from './day.ts';
import { dressedArt } from './stage.ts';

/** Slots with nobody available get the automatic chart or an emergency fill-in (docs/02 §9.1). */
const playable = (t: TeamSnapshot, c: ReturnType<typeof content>): TeamSnapshot => ({ ...t, depth: completeDepth(t, c) });

/** Penalty checks: made on every snap, never what decided a play (left out of 「なぜ？」). */
export const PENALTY_CHECKS: ReadonlySet<string> = new Set([
  'falseStart',
  'offside',
  'delayOfGame',
  'offensiveHolding',
  'defensiveHolding',
  'offensivePassInterference',
  'passInterference',
  'roughingThePasser',
]);

/** The check that decided a play, by result (the first one made on the play). */
const DECISIVE: Readonly<Record<string, readonly string[]>> = {
  COMPLETE: ['catch', 'passDefense'],
  INCOMPLETE: ['catch', 'passDefense', 'throwAway'],
  INTERCEPTION: ['interception'],
  SACK: ['sackFinish', 'escape', 'pocketMove'],
  RUN: ['runBlock', 'sneak', 'tackle'],
  RUN_LOSS: ['runBlock', 'sneak', 'tackle'],
  FUMBLE: ['fumble', 'strip'],
  FG_GOOD: ['fieldGoal'],
  FG_MISS: ['fieldGoal'],
  PAT_GOOD: ['fieldGoal'],
  PAT_MISS: ['fieldGoal'],
  PUNT: ['puntFairCatch'],
  PUNT_MUFF: ['puntFairCatch'],
  KICK_RETURN: ['kickoffShort', 'kickoffDeep'],
  KICK_TOUCHBACK: ['kickoffShort', 'kickoffDeep'],
  KICK_SHORT: ['kickoffShort', 'kickoffDeep'],
  ONSIDE_RECOVERED: ['onside'],
  ONSIDE_FAILED: ['onside'],
};
/** Ability rows in the match result (the most frequent). */
export const MAX_ABILITY_ROWS = 15;
/** Contributions shown in 「なぜ？」 (docs/06 §5.4: the top 3–5). */
export const MAX_FACTORS = 4;

const ref = (x: { abbr: string; name: string; colors: ClubRef['colors'] }): ClubRef => ({
  abbr: x.abbr,
  name: x.name,
  colors: x.colors,
});

/**
 * Who made the play (T20-02): the sacker on a sack, the interceptor on an interception, else the
 * ball carrier and the receiver — not the quarterback who was sacked.
 */
function makers(p: PlayRecord): string[] {
  const w = p.players;
  const ids = p.result.type === 'SACK' ? [w.tacklers[0], w.pressurer] : p.result.type === 'INTERCEPTION' ? [w.interceptor] : [w.carrier, w.target];
  return ids.filter((x): x is string => x !== undefined);
}

/**
 * A game's highlights in order (T20-02, core `highlightsOf`): the score before each play, the told
 * abilities, whether a main character of the user club made it.
 * @see docs/02_gdd.md §17.4
 */
export function gameHighlights(records: readonly PlayRecord[], mains: { has(id: string): boolean }): (HighlightReason | undefined)[] {
  const c = content();
  const rarity = new Map(c.abilities.map((a) => [a.id, a.rarity]));
  return highlightsOf(
    records.map((p) => {
      const before = { home: p.score.HOME, away: p.score.AWAY };
      if (p.result.points && p.result.scoringTeam) before[p.result.scoringTeam === 'HOME' ? 'home' : 'away'] -= p.result.points;
      return {
        kind: p.kind,
        result: p.result.type,
        yards: p.result.yards,
        ...(p.result.score ? { scoreType: p.result.score } : {}),
        ...(p.result.turnover ? { turnover: p.result.turnover } : {}),
        period: p.period,
        clock: p.clock,
        down: p.down,
        before,
        abilities: notableAbilities(p.abilities, p.players, (id) => rarity.get(id)).map((a) => ({ key: `${a.playerId}:${a.abilityId}`, rarity: rarity.get(a.abilityId) ?? '' })),
        main: makers(p).some((id) => mains.has(id)),
      };
    }),
    c.matchHighlights,
  );
}

/**
 * The main character who made each big play (T20-04, core `isBigPlay`): her cut-in; none on the
 * other plays.
 * @see docs/02_gdd.md §17.4
 */
export function gameStars(records: readonly PlayRecord[], mains: { has(id: string): boolean }, rivals: { has(id: string): boolean } = new Set()): (string | undefined)[] {
  const h = content().matchHighlights;
  return records.map((p) => {
    if (!isBigPlay({ kind: p.kind, result: p.result.type, yards: p.result.yards, ...(p.result.score ? { scoreType: p.result.score } : {}) }, h)) return undefined;
    // A main character first; else the opponent's ace (T22-03) — a rival is never on the user's club.
    const by = makers(p);
    return by.find((id) => mains.has(id)) ?? by.find((id) => rivals.has(id));
  });
}

/** Turns an engine play into what the viewer shows. */
export function playView(p: PlayRecord, names: ReadonlyMap<string, string>, highlight?: HighlightReason, star?: string, keys?: ReadonlyMap<string, string>, rivals?: ReadonlyMap<string, string>): PlayView {
  const c = content();
  const abilityDefs = new Map(c.abilities.map((a) => [a.id, a]));
  const playName = new Map(c.pack.offPlays.map((x) => [x.id, x.nameJa]));
  const covName = new Map(c.pack.coverages.map((x) => [x.id, x.nameJa]));
  const checks = Object.entries(p.probabilities)
    .filter(([k]) => !PENALTY_CHECKS.has(k))
    .map(([check, prob]) => ({ check, p: prob }));
  const decisiveId = (DECISIVE[p.result.type] ?? []).find((k) => k in p.probabilities);
  const summed = new Map<string, number>();
  for (const f of p.keyFactors) {
    if (PENALTY_CHECKS.has(f.key.split('.')[0]!)) continue;
    summed.set(f.key, (summed.get(f.key) ?? 0) + f.logit);
  }
  const factors = [...summed]
    .sort(([a, x], [b, y]) => Math.abs(y) - Math.abs(x) || (a < b ? -1 : 1))
    .slice(0, MAX_FACTORS)
    .map(([key, logit]) => {
      const ability = key.startsWith('ability:') ? abilityDefs.get(key.slice(8)) : undefined;
      return {
        label: ability?.nameJa ?? c.factors.labels[key] ?? key,
        logit,
        ...(ability ? { rarity: ability.rarity } : {}),
      };
    });
  const rarityOf = (id: string) => abilityDefs.get(id)?.rarity;
  const ran = p.offCall ? (p.offCall.audibled ?? p.offCall.play) : undefined;
  const told = notableAbilities(p.abilities, p.players, rarityOf);
  return {
    no: p.no,
    period: p.period,
    clock: p.clock,
    offense: p.offense,
    down: p.down,
    distance: p.distance,
    ballOn: p.ballOn,
    drive: p.drive,
    kind: p.kind,
    result: p.result.type,
    yards: p.result.yards,
    firstDown: p.result.firstDown,
    ...(p.result.turnover ? { turnover: p.result.turnover } : {}),
    ...(p.result.score ? { scoreType: p.result.score } : {}),
    score: { home: p.score.HOME, away: p.score.AWAY },
    text: p.text,
    key: p.isKeyPlay,
    ...(ran ? { offCall: playName.get(ran) ?? ran } : {}),
    ...(p.defCall
      ? {
          defCall: covName.get(p.defCall.coverage) ?? p.defCall.coverage,
          blitz: p.defCall.blitz !== undefined,
        }
      : {}),
    ...(highlight ? { highlight } : {}),
    ...(star ? { star: { playerId: star, name: names.get(star) ?? star, ...(keys?.get(star) ? { contentKey: keys.get(star)! } : {}), ...(rivals?.has(star) ? { rival: true } : {}) } } : {}),
    abilities: told.flatMap((a) => {
      const d = abilityDefs.get(a.abilityId);
      return d
        ? [
            {
              nameJa: d.nameJa,
              rarity: d.rarity,
              description: d.description,
              player: names.get(a.playerId) ?? a.playerId,
              playerId: a.playerId,
            },
          ]
        : [];
    }),
    ...(decisiveId ? { decisive: { check: decisiveId, p: p.probabilities[decisiveId]! } } : {}),
    checks,
    factors,
  };
}

/** The game being watched, paused at halftime. */
interface Live {
  readonly matchId: number;
  readonly sim: MatchSim;
  readonly userSide: TeamSide;
  readonly user: TeamSnapshot;
  /** The first half's plays (the second half's highlights count the abilities shown in it). */
  readonly first: readonly PlayRecord[];
}
let live: Live | null = null;

/** A game's setup; playoff games use the playoff rules, the Étoile Bowl a neutral site (T4-01). */
export function setupOf(
  seed: string,
  home: TeamSnapshot,
  away: TeamSnapshot,
  game?: { readonly kind: string; readonly turnCode: string },
) {
  const c = content();
  const playoff = game?.kind === 'PLAYOFF';
  return {
    seed: parseSeed(seed),
    rules: c.rules,
    balance: c.balance,
    commentary: c.commentary,
    content: c.pack,
    epTable: c.epTable,
    abilityDefs: c.abilities,
    home,
    away,
    options: { playoff, ...(playoff && game?.turnCode === 'PO4' ? { neutralSite: true } : {}) },
  };
}

/** The user's next game and both teams (each with its plan for this opponent). */
async function prepare(db: SqlExecutor) {
  const c = content();
  const clubs = await leagueClubs(db);
  const club = clubs.find((x) => x.user);
  if (!club) throw new Error('no game open');
  const match = (await seasonMatches(db, { team: club.abbr })).find(
    (g) => g.status === 'SCHEDULED' && (g.home === club.abbr || g.away === club.abbr),
  );
  if (!match) throw new Error('no game to play');
  const userSide: TeamSide = match.home === club.abbr ? 'HOME' : 'AWAY';
  const key = await matchKeyOf(db, match.id);
  const withKey = (t: TeamSnapshot, side: TeamSide) => (key && side === userSide ? { ...t, plan: key.plan, defensePlan: key.defensePlan } : t);
  const home = withKey(await withClub(db, playable(await loadTeam(db, match.home, c, { opponent: match.away, available: true }), c)), 'HOME');
  const away = withKey(await withClub(db, playable(await loadTeam(db, match.away, c, { opponent: match.home, available: true }), c)), 'AWAY');
  return { clubs, match, home, away, userSide };
}

/** The setting that holds 「今日の鍵」 for one game: `{ match, key, plan, defensePlan }` (T20-01). */
export const MATCH_KEY = 'matchKey';

/**
 * The plan of 「今日の鍵」 chosen for this game (T20-01): it replaces the user's plan for this game
 * only; another game's choice is ignored.
 * @see docs/02_gdd.md §17.4
 */
async function matchKeyOf(db: SqlExecutor, matchId: number): Promise<{ plan: OffensePlan; defensePlan: DefensePlan } | undefined> {
  const [r] = await db.query('SELECT value FROM game_settings WHERE key = ?', [MATCH_KEY]);
  if (!r) return undefined;
  const k = JSON.parse(String(r['value'])) as { match: number; plan: OffensePlan; defensePlan: DefensePlan };
  return k.match === matchId ? { plan: k.plan, defensePlan: k.defensePlan } : undefined;
}

/**
 * The user club's main characters' engine ids (`P<player_id>`): their big plays are highlights (T20-02).
 * @see docs/02_gdd.md §17.4
 */
export async function mainIdsOf(db: SqlExecutor): Promise<Map<string, string>> {
  const roles = new Map(content().characters.map((x) => [x.id, x.role]));
  const rows = await db.query('SELECT c.content_key, c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id WHERE t.is_user = 1 ORDER BY c.player_id');
  // Engine id → content key (the key names her voices, T21-04).
  return new Map(rows.filter((r) => roles.get(String(r['content_key'])) === 'MAIN').map((r) => [`P${Number(r['player_id'])}`, String(r['content_key'])]));
}

/** Player id → display name, both teams. */
function namesOf(home: TeamSnapshot, away: TeamSnapshot) {
  const names = new Map<string, string>();
  for (const t of [home, away]) for (const p of t.players) names.set(p.id, p.name ?? p.id);
  return names;
}

const planOf = (t: TeamSnapshot): GameplanPlan => ({
  plan: t.plan ?? DEFAULT_OFFENSE_PLAN,
  defensePlan: t.defensePlan ?? DEFAULT_DEFENSE_PLAN,
  rotation: t.rotation ?? { offense: 'STANDARD', defense: 'STANDARD' },
});

async function pickerPlayers(db: SqlExecutor, abbr: string, team: TeamSnapshot) {
  const c = content();
  const bios = await playerBios(db, abbr);
  const defs = new Map(c.abilities.map((a) => [a.id, a]));
  const o = (p: TeamSnapshot['players'][number]) => ovr(p, c.ratings);
  return [...team.players]
    .sort((a, b) => o(b) - o(a) || (a.id < b.id ? -1 : 1))
    .map((p): GameplanPlayer => ({
      id: p.id,
      name: p.name ?? p.id,
      ...(bios.get(p.id)?.jersey !== undefined ? { jersey: bios.get(p.id)!.jersey } : {}),
      position: p.position,
      ovr: o(p),
      spd: p.attrs.SPD,
      abilities: p.abilities.flatMap((id) => {
        const a = defs.get(id);
        return a ? [{ nameJa: a.nameJa, rarity: a.rarity, description: a.description }] : [];
      }),
    }));
}

/** @see docs/06 §5, §5.5 — plays the user's next game to halftime. */
export async function matchStart(db: SqlExecutor): Promise<MatchStartData> {
  const c = content();
  const { clubs, match, home, away, userSide } = await prepare(db);
  const sim = createMatch(setupOf(match.seed, home, away, match));
  const half = sim.playFirstHalf();
  const user = userSide === 'HOME' ? home : away;
  const opp = userSide === 'HOME' ? away : home;
  live = { matchId: match.id, sim, userSide, user, first: half };
  const names = namesOf(home, away);
  const mains = await mainIdsOf(db);
  const rivals = await rivalIdsOf(db);
  const report = halftimeReport({
    plays: half,
    side: userSide,
    own: user,
    opponent: opp,
    energy: sim.result().endEnergy,
    pack: c.pack,
    balance: c.balance,
    ovr: (p) => ovr(p, c.ratings),
  });
  const club = (abbr: string) => ref(clubs.find((x) => x.abbr === abbr)!);
  const byId = new Map(user.players.map((p) => [p.id, p]));
  return {
    matchId: match.id,
    turnCode: match.turnCode,
    home: club(match.home),
    away: club(match.away),
    userSide,
    plays: ((hl, st) => half.map((p, i) => playView(p, names, hl[i], st[i], mains, rivals)))(gameHighlights(half, mains), gameStars(half, mains, rivals)),
    faces: await facesOf(db, [match.home, match.away]),
    halftime: {
      oppOffense: report.oppOffense,
      oppDefense: report.oppDefense,
      ownFamilies: report.ownFamilies,
      tired: report.tired.map((x) => ({
        label: `${byId.get(x.id)?.position ?? ''} ${names.get(x.id) ?? x.id}`,
        energy: x.energy,
      })),
      advice: report.advice,
      plan: planOf(user),
      players: await pickerPlayers(db, userSide === 'HOME' ? match.home : match.away, user),
      oppPlayers: (await pickerPlayers(db, userSide === 'HOME' ? match.away : match.home, opp))
        .filter((p) => p.position === 'WR' || p.position === 'QB')
        .slice(0, 8),
    },
    coverages: Object.fromEntries(c.pack.coverages.map((x) => [x.id, x.nameJa])),
  };
}

/**
 * What a played game writes (docs/08 §13.1 step 5; T4-02): the result and stats, the injuries
 * and both clubs' chemistry after the game (with the decay of the pairs that did not play).
 */
export async function gameStatements(
  db: SqlExecutor,
  g: { readonly id: number },
  home: TeamSnapshot,
  away: TeamSnapshot,
  r: MatchResult,
  options: { readonly plays?: boolean } = {},
): Promise<SqlStatement[]> {
  const c = content();
  const st = await turnState(db);
  const out = await matchResultStatements(db, g.id, r, c, options);
  // The medical centre shortens the time out (docs/02 §8.5, T4-10).
  const levels = await facilityLevels(db);
  const medical = new Map(
    [home, away].flatMap((t) => t.players.map((p) => [p.id, levels.get(t.id)?.MEDICAL ?? 1] as const)),
  );
  const injuries = r.injuries.map((i) => ({ ...i, weeks: recoveredWeeks(i.weeks, medical.get(i.playerId) ?? 1, c.finance) }));
  out.push(...injuryStatements(st.seasonId, st.turnIndex, g.id, injuries, TURNS_PER_YEAR));
  for (const team of [home, away]) {
    const { values, together } = chemistryAfterMatch(team, team.chemistry ?? {}, r, c.balance);
    const positions = new Map(team.players.map((p) => [p.id, p.position]));
    out.push(
      ...chemistryStatements(chemistryDecay(values, together, c.balance), positions, st.turnIndex),
    );
  }
  return out;
}

/**
 * Plays a turn's games still to play and returns what to write (scores, stats, injuries,
 * chemistry; the plays are kept for the user's games, whose play-by-play the report shows).
 * @see docs/08 §13.1
 */
export async function turnGames(db: SqlExecutor, turnCode: string, userClub?: string) {
  const c = content();
  const results: MatchFinishData['others'][number][] = [];
  const statements: SqlStatement[] = [];
  const week = (await seasonMatches(db, { turnCode })).filter(
    (g) => g.turnCode === turnCode && g.status === 'SCHEDULED',
  );
  // The teams first, then the games at once (in parallel where a pool is set), then the saving
  // in the games' order: the same results as one by one (each depends only on its setup).
  const teams: { home: Awaited<ReturnType<typeof withClub>>; away: Awaited<ReturnType<typeof withClub>> }[] = [];
  // Every club's rows in one read a table (T7-02), not two clubs' a game.
  const league = week.length > 1 ? await loadLeagueRows(db) : undefined;
  const opts = (opponent: string) => ({ opponent, available: true, ...(league ? { league } : {}) });
  for (const g of week)
    teams.push({
      home: await withClub(db, playable(await loadTeam(db, g.home, c, opts(g.away)), c)),
      away: await withClub(db, playable(await loadTeam(db, g.away, c, opts(g.home)), c)),
    });
  const played = await simulator(week.map((g, i) => setupOf(g.seed, teams[i]!.home, teams[i]!.away, g)));
  for (const [i, g] of week.entries()) {
    const { home, away } = teams[i]!;
    const r = played[i]!;
    const mine = userClub !== undefined && (g.home === userClub || g.away === userClub);
    statements.push(...(await gameStatements(db, g, home, away, r, mine ? { plays: true } : {})));
    results.push({
      home: g.home,
      away: g.away,
      homeScore: r.finalScore.home,
      awayScore: r.finalScore.away,
    });
  }
  return { results, statements };
}

/** Plays a turn's games (results in the same order). */
export type MatchSimulator = (setups: readonly MatchSetup[]) => Promise<MatchResult[]>;

const inline: MatchSimulator = async (setups) => setups.map((s) => simulateMatch(s));
let simulator: MatchSimulator = inline;

/**
 * Where the turn's other games are played: a pool of workers (the app's match workers, the
 * league-sim's threads) or, by default, one by one here. @see docs/07 §10, T4-14
 */
export function setMatchSimulator(s: MatchSimulator | undefined): void {
  simulator = s ?? inline;
}

/** @see docs/06 §5, §5.5 — the second half with the halftime plan; saves the game and the week. */
export async function matchFinish(
  db: SqlExecutor,
  plan: GameplanPlan | undefined,
): Promise<MatchFinishData> {
  const c = content();
  const { match, home, away, userSide } = await prepare(db);
  if (!live || live.matchId !== match.id) {
    // The worker was restarted at halftime: the seed replays the same first half.
    const sim = createMatch(setupOf(match.seed, home, away, match));
    const first = sim.playFirstHalf();
    live = { matchId: match.id, sim, userSide, user: userSide === 'HOME' ? home : away, first };
  }
  const { sim, first } = live;
  if (plan) {
    const before = planOf(live.user);
    const change = {
      ...(JSON.stringify(plan.plan) !== JSON.stringify(before.plan) ? { plan: plan.plan } : {}),
      ...(JSON.stringify(plan.defensePlan) !== JSON.stringify(before.defensePlan)
        ? { defensePlan: plan.defensePlan }
        : {}),
    };
    if (change.plan || change.defensePlan) sim.adjustPlan(live.userSide, change);
  }
  const second: PlayRecord[] = [];
  for (let p = sim.step(); p; p = sim.step()) second.push(p);
  const r = sim.result();
  live = null;
  await db.execBatch(await gameStatements(db, match, home, away, r, { plays: true }));
  // 「今日の鍵」 was for this game only: the saved plan is the GM's again (T20-01).
  await db.execBatch([{ sql: 'DELETE FROM game_settings WHERE key = ?', params: [MATCH_KEY] }]);
  const week = await turnGames(db, match.turnCode);
  await db.execBatch(week.statements);
  const others = week.results;
  const names = namesOf(home, away);
  const mains = await mainIdsOf(db);
  const rivals = await rivalIdsOf(db);
  const mvp = await matchMvp(db, match.id, match.home, match.away, r.finalScore, userSide);
  return {
    plays: ((hl, st) => second.map((p, i) => playView(p, names, hl[first.length + i], st[i], mains, rivals)))(gameHighlights([...first, ...second], mains), gameStars(second, mains, rivals)),
    final: r.finalScore,
    overtime: r.overtime,
    others,
    ...(mvp ? { mvp } : {}),
    // Who says the win's voice (T21-04): the MVP when she is a main of the user club, else one of them.
    ...(((k) => (k ? { voiceKey: k } : {}))(mvp?.contentKey ?? [...mains.values()][match.id % Math.max(1, mains.size)])),
  };
}

/** Both clubs' faces by engine id (T12-06): the generated portrait, an imported picture, the number. */
async function facesOf(db: SqlExecutor, abbrs: readonly string[]): Promise<Record<string, MatchFace>> {
  const out: Record<string, MatchFace> = {};
  for (const abbr of abbrs) {
    const arts = await clubArt(db, abbr);
    for (const [id, b] of await playerBios(db, abbr)) {
      const art = arts.get(id);
      out[id] = { portrait: { seed: b.portraitSeed, appearance: b.appearance }, ...(art ? { art } : {}), ...(b.jersey !== undefined ? { jersey: b.jersey } : {}) };
    }
  }
  return out;
}

/** Each kind's numbers and its weight in choosing it (the most EPA wins; the kind is her biggest share). */
const MVP_LINES: Readonly<Record<MatchMvp['kind'], readonly string[]>> = {
  PASS: ['pass_cmp', 'pass_att', 'pass_yds', 'pass_td', 'pass_int'],
  RUSH: ['rush_att', 'rush_yds', 'rush_td'],
  REC: ['rec', 'rec_yds', 'rec_td'],
  DEF: ['tackles', 'sacks', 'ints', 'def_td'],
  KICK: ['fg_made', 'fg_att', 'fg_long'],
};

/**
 * The game's MVP (T12-06, docs/06 §5.6) from the saved box score: the winner's player with the most
 * EPA (on a tie, the user's club), the id breaking a tie. Her kind is what she did most: passing
 * yards, rushing, receiving, defense (tackles, sacks, interceptions) or kicking.
 */
export async function matchMvp(
  db: SqlExecutor,
  matchId: number,
  home: string,
  away: string,
  final: { readonly home: number; readonly away: number },
  userSide: 'HOME' | 'AWAY',
): Promise<MatchMvp | undefined> {
  const side: 'HOME' | 'AWAY' = final.home > final.away ? 'HOME' : final.away > final.home ? 'AWAY' : userSide;
  const abbr = side === 'HOME' ? home : away;
  // Only she who has a line of her own (a center's zero EPA is not an MVP's game, T12-11).
  const rows = await db.query(
    `SELECT s.*, p.first_name, p.last_name, p.position FROM match_player_stats s
       JOIN players p USING (player_id) JOIN teams t ON t.team_id = s.team_id
      WHERE s.match_id = ? AND t.abbr = ?
        AND (s.pass_att + s.rush_att + s.rec + s.tackles + s.sacks + s.ints + s.def_td + s.fg_made) > 0`,
    [matchId, abbr],
  );
  const scoreOf = (row: Readonly<Record<string, unknown>>): Readonly<Record<MatchMvp['kind'], number>> => {
    const n = (k: string) => Number(row[k] ?? 0);
    return {
      PASS: n('pass_yds') / 25 + n('pass_td') * 4,
      RUSH: n('rush_yds') / 10 + n('rush_td') * 6,
      REC: n('rec_yds') / 10 + n('rec_td') * 6,
      DEF: n('tackles') + n('sacks') * 4 + n('ints') * 5 + n('def_td') * 6,
      KICK: n('fg_made') * 3,
    };
  };
  const best = (row: Readonly<Record<string, unknown>>) => Math.max(...Object.values(scoreOf(row)));
  // The most EPA; then the biggest line; then the id.
  const r = [...rows].sort(
    (a, b) => Number(b['epa'] ?? 0) - Number(a['epa'] ?? 0) || best(b) - best(a) || Number(a['player_id']) - Number(b['player_id']),
  )[0];
  if (!r) return undefined;
  const score = scoreOf(r);
  const n = (k: string) => Number(r[k] ?? 0);
  const kind = (Object.keys(score) as MatchMvp['kind'][]).reduce((a, b) => (score[b] > score[a] ? b : a));
  const id = Number(r['player_id']);
  const face = (await facesOf(db, [abbr]))[`P${id}`];
  // A main character of the user club (T20-04): her picture dressed for the game and her own line.
  const [main] = await db.query(
    `SELECT c.content_key, p.personality FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id
      WHERE c.player_id = ? AND c.role = 'MAIN' AND t.is_user = 1`,
    [id],
  );
  const star = main
    ? {
        main: true,
        contentKey: String(main['content_key']),
        ...(await (async () => {
          const key = String(main['content_key']);
          const def = content().characters.find((x) => x.id === key);
          const say = mvpLine(content().matchdayLines, key, def?.personality ?? String(main['personality'] ?? 'LEADER'), matchId);
          // The month of today's date picks a season's outfit on a casual day only: a game's dress is the uniform.
          const { art } = await dressedArt(db, abbr, id, 'GAME', 'NIGHT', side === 'HOME', (await calendarData(db)).date);
          return { ...(say ? { say } : {}), ...(art ? { art } : {}) };
        })()),
      }
    : {};
  return {
    playerId: id,
    name: `${String(r['first_name'])} ${String(r['last_name'])}`,
    position: String(r['position']),
    side,
    kind,
    line: Object.fromEntries(MVP_LINES[kind].map((k) => [k, n(k)])),
    ...(face ?? { portrait: { seed: id, appearance: {} as MatchFace['portrait']['appearance'] } }),
    ...star,
  };
}

/** @see docs/06 §4.9 — the user's games with the results. */
export async function schedule(db: SqlExecutor): Promise<ScheduleData> {
  const clubs = await leagueClubs(db);
  const user = clubs.find((x) => x.user);
  if (!user) throw new Error('no game open');
  const games = (await seasonMatches(db, { team: user.abbr })).filter(
    (g) => g.home === user.abbr || g.away === user.abbr,
  );
  return {
    games: games.map((g) => {
      const venue: 'HOME' | 'AWAY' = g.home === user.abbr ? 'HOME' : 'AWAY';
      const opp = clubs.find((x) => x.abbr === (venue === 'HOME' ? g.away : g.home))!;
      const own = venue === 'HOME' ? g.homeScore : g.awayScore;
      const theirs = venue === 'HOME' ? g.awayScore : g.homeScore;
      return {
        id: g.id,
        turnCode: g.turnCode,
        venue,
        opponent: ref(opp),
        status: g.status,
        ...(g.status === 'FINAL' && own !== null && theirs !== null
          ? { score: { own: Number(own), opp: Number(theirs) } }
          : {}),
      };
    }),
  };
}

/** A saved play in the engine's shape (what the views and the analysis read). */
function asRecord(p: SavedPlay): PlayRecord {
  const scored = p.scoreType === 'TOUCHDOWN';
  return {
    no: p.no,
    period: p.period,
    clock: p.clock,
    offense: p.offense,
    down: p.down,
    distance: p.distance,
    ballOn: p.ballOn,
    drive: p.drive,
    ...(p.offPlay
      ? {
          offCall: {
            formation: '',
            play: p.offPlay,
            ...(p.audible ? { audibled: p.audible } : {}),
          },
        }
      : {}),
    ...(p.coverage
      ? { defCall: { front: '', coverage: p.coverage, ...(p.blitz ? { blitz: p.blitz } : {}) } }
      : {}),
    players: {
      ...(p.passer ? { passer: p.passer } : {}),
      ...(p.target ? { target: p.target } : {}),
      ...(p.carrier ? { carrier: p.carrier } : {}),
      ...(p.defender ? { defender: p.defender } : {}),
      ...(p.pressurer ? { pressurer: p.pressurer } : {}),
      tacklers: p.tacklers,
    },
    keyFactors: p.keyFactors,
    probabilities: p.probabilities,
    kind: p.kind,
    result: {
      type: p.resultType,
      yards: p.yards,
      firstDown: p.firstDown,
      ...(p.scoreType ? { score: p.scoreType } : {}),
      // A touchdown on a turnover belongs to the defense.
      ...(scored
        ? { scoringTeam: p.turnover ? (p.offense === 'HOME' ? 'AWAY' : 'HOME') : p.offense }
        : {}),
      ...(p.turnover ? { turnover: p.turnover } : {}),
    },
    score: p.score,
    abilities: p.abilities,
    text: p.text,
    isKeyPlay: p.key,
  } as PlayRecord;
}

/** @see docs/06 §4.9 — a played game's result. */
export async function matchReport(db: SqlExecutor, matchId: number): Promise<MatchReportData> {
  const c = content();
  const rep = await loadMatchReport(db, matchId);
  if (!rep) throw new Error(`match ${matchId} is not played`);
  const clubs = await leagueClubs(db);
  const club = (abbr: string) => ref(clubs.find((x) => x.abbr === abbr)!);
  const user = clubs.find((x) => x.user)?.abbr;
  const userSide = rep.home === user ? 'HOME' : rep.away === user ? 'AWAY' : undefined;
  const names = new Map(rep.players.map((p) => [p.id, p.name]));
  const sideOf = new Map(rep.players.map((p) => [p.id, p.side]));
  const records = rep.plays.map(asRecord);
  const hl = gameHighlights(records, await mainIdsOf(db));
  const views = records.map((p, i) => playView(p, names, hl[i]));
  const abilityDefs = new Map(c.abilities.map((a) => [a.id, a]));
  const counted = new Map<string, MatchReportData['abilities'][number]>();
  records.forEach((rec, i) => {
    for (const a of notableAbilities(
      rec.abilities,
      rec.players,
      (id) => abilityDefs.get(id)?.rarity,
    )) {
      const d = abilityDefs.get(a.abilityId);
      if (!d) continue;
      const k = `${a.playerId}:${a.abilityId}`;
      const x = counted.get(k);
      counted.set(k, {
        side: sideOf.get(a.playerId) ?? rec.offense,
        player: names.get(a.playerId) ?? a.playerId,
        nameJa: d.nameJa,
        rarity: d.rarity,
        description: d.description,
        count: (x?.count ?? 0) + 1,
      });
    }
  });
  const winner = rep.homeScore >= rep.awayScore ? 'HOME' : 'AWAY';
  const reasonsFor = userSide ?? winner;
  const familyOf = new Map(c.pack.offPlays.map((p) => [p.id, p.family]));
  return {
    id: rep.id,
    turnCode: rep.turnCode,
    home: club(rep.home),
    away: club(rep.away),
    ...(userSide ? { userSide } : {}),
    score: { home: rep.homeScore, away: rep.awayScore },
    overtime: rep.overtime,
    teams: rep.teams,
    players: rep.players,
    drives: rep.drives,
    keyPlays: views
      .map((v, i) => ({ ...v, epa: Math.round(rep.plays[i]!.epa * 10) / 10 }))
      .filter((v) => v.key),
    abilities: [...counted.values()]
      .sort((a, b) => b.count - a.count || (a.player < b.player ? -1 : a.player > b.player ? 1 : 0))
      .slice(0, MAX_ABILITY_ROWS),
    reasons: reasons(
      records,
      rep.plays.map((p) => p.epa),
      reasonsFor,
      (id) => familyOf.get(id),
      successful,
    ).map((r) => ({
      ...r,
      ...(r.coverage
        ? { coverage: c.pack.coverages.find((x) => x.id === r.coverage)?.nameJa ?? r.coverage }
        : {}),
    })),
    reasonsFor,
  };
}

/**
 * A preseason game (T6-03, docs/02 §16.1): played here, not on the week's pool, and kept out of the
 * standings, the stats, the injuries and the match KPIs (an exhibition). Returns the score.
 * @see docs/02_gdd.md §16.1
 */
export async function exhibition(db: SqlExecutor, home: string, away: string, seed: string): Promise<{ home: number; away: number }> {
  const c = content();
  const h = await withClub(db, playable(await loadTeam(db, home, c, { opponent: away, available: true }), c));
  const a = await withClub(db, playable(await loadTeam(db, away, c, { opponent: home, available: true }), c));
  const r = simulateMatch(setupOf(seed, h, a));
  return { home: r.finalScore.home, away: r.finalScore.away };
}
