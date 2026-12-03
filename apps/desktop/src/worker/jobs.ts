/**
 * The worker's jobs (docs/07 §3.3): core and engine work off the UI thread. Database calls go
 * through `db` (in the worker: the relay to the UI thread). Kept apart from the worker's message
 * loop so tests can run the jobs in-process.
 * @see docs/07_tech_architecture.md §3.3
 */
import {
  archetype,
  autoDepth,
  depthIssues,
  slotScore,
  defaultPlans,
  displayStats,
  expectedWinPct,
  leagueRoster,
  newGameLeague,
  nflStandings,
  ovr,
  rankOf,
  schemeFit,
  schemeUsage,
  starsOf,
} from '@etoile/core';
import {
  ATTR_CODES,
  hash64,
  pairKey,
  positionFitPenalty,
  parseSeed,
  simulateMatch,
  teamStrength,
  type Position,
} from '@etoile/engine';
import { POSITIONS } from '@etoile/content';
import {
  leagueClubs,
  loadTeam,
  migrate,
  playerBios,
  saveDepth,
  savePlaybook,
  saveSummary,
  seasonMatches,
  writeNewGame,
  type LeagueClub,
  type SqlExecutor,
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
  WorkerJob,
} from '../ipc/protocol.ts';
import { content } from './content.ts';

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
  const summary = await saveSummary(db);
  if (!summary) throw new Error('the new game was not written');
  return summary;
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
  const tsiOf = async (abbr: string) => {
    const team = await loadTeam(db, abbr, c);
    return { team, tsi: teamStrength(team, (p) => ovr(p, c.ratings)) };
  };
  const mine = await tsiOf(user.abbr);
  const me = rowOf.get(user.abbr)!;
  const next = games.find(
    (g) => g.status === 'SCHEDULED' && (g.home === user.abbr || g.away === user.abbr),
  );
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
  };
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
  const abilityDefs = new Map(c.abilities.map((a) => [a.id, a]));
  const seed = hash64(parseSeed(summary.masterSeed), 'scheme-fit', club.abbr);
  const usage = schemeUsage(team, c, seed);
  const neutral = schemeUsage(defaultPlans(team), c, seed);
  const nameOf = new Map(team.players.map((p) => [p.id, p.name ?? p.id]));
  const players = team.players.map((p): RosterPlayer => {
    const bio = bios.get(p.id)!;
    const o = ovr(p, c.ratings);
    const fit = schemeFit(p, team, c, seed, usage, neutral);
    return {
      id: p.id,
      name: p.name ?? p.id,
      ...(bio.jersey !== undefined ? { jersey: bio.jersey } : {}),
      position: p.position,
      age: summary.year - bio.birthYear,
      ovr: o,
      stars: starsOf(o, c.ratings),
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

export async function runJob(job: WorkerJob, db: SqlExecutor): Promise<JobResult> {
  switch (job.kind) {
    case 'demoMatch':
      return { kind: 'demoMatch', match: demoMatch(job) };
    case 'newGame':
      return { kind: 'newGame', summary: await newGame(job, db) };
    case 'dashboard':
      return { kind: 'dashboard', data: await dashboard(db) };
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
    case 'savePlaybook': {
      const club = (await leagueClubs(db)).find((x) => x.user)!;
      await savePlaybook(db, club.abbr, job.side, job.entries);
      return { kind: 'savePlaybook', data: await playbook(db) };
    }
  }
}
