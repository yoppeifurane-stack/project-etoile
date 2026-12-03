/**
 * Watching the user's game (docs/06 §5; T3-09c): the first half, the halftime report, the second
 * half with the halftime plan, then the game and the rest of the week saved. The game paused at
 * halftime lives only in the worker; if it is lost, the seed replays the first half exactly.
 * @see docs/06_ui_ux.md §5
 */
import { halftimeReport, ovr } from '@etoile/core';
import {
  DEFAULT_DEFENSE_PLAN,
  DEFAULT_OFFENSE_PLAN,
  createMatch,
  notableAbilities,
  parseSeed,
  simulateMatch,
  type MatchSim,
  type PlayRecord,
  type TeamSide,
  type TeamSnapshot,
} from '@etoile/engine';
import {
  leagueClubs,
  loadTeam,
  playerBios,
  saveMatchResult,
  seasonMatches,
  type SeasonMatch,
  type SqlExecutor,
} from '@etoile/persistence';
import type {
  ClubRef,
  GameplanPlan,
  GameplanPlayer,
  MatchFinishData,
  MatchStartData,
  PlayView,
} from '../ipc/protocol.ts';
import { content } from './content.ts';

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
/** Contributions shown in 「なぜ？」 (docs/06 §5.4: the top 3–5). */
export const MAX_FACTORS = 4;

const ref = (x: { abbr: string; name: string; colors: ClubRef['colors'] }): ClubRef => ({
  abbr: x.abbr,
  name: x.name,
  colors: x.colors,
});

/** Turns an engine play into what the viewer shows. */
export function playView(p: PlayRecord, names: ReadonlyMap<string, string>): PlayView {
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
    abilities: notableAbilities(p.abilities, p.players, rarityOf).flatMap((a) => {
      const d = abilityDefs.get(a.abilityId);
      return d
        ? [
            {
              nameJa: d.nameJa,
              rarity: d.rarity,
              description: d.description,
              player: names.get(a.playerId) ?? a.playerId,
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
}
let live: Live | null = null;

function setupOf(seed: string, home: TeamSnapshot, away: TeamSnapshot) {
  const c = content();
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
    options: { playoff: false },
  };
}

/** The user's next game and both teams (each with its plan for this opponent). */
async function prepare(db: SqlExecutor) {
  const c = content();
  const clubs = await leagueClubs(db);
  const club = clubs.find((x) => x.user);
  if (!club) throw new Error('no game open');
  const match = (await seasonMatches(db)).find(
    (g) => g.status === 'SCHEDULED' && (g.home === club.abbr || g.away === club.abbr),
  );
  if (!match) throw new Error('no game to play');
  const home = await loadTeam(db, match.home, c, { opponent: match.away });
  const away = await loadTeam(db, match.away, c, { opponent: match.home });
  const userSide: TeamSide = match.home === club.abbr ? 'HOME' : 'AWAY';
  return { clubs, match, home, away, userSide };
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
  const sim = createMatch(setupOf(match.seed, home, away));
  const half = sim.playFirstHalf();
  const user = userSide === 'HOME' ? home : away;
  const opp = userSide === 'HOME' ? away : home;
  live = { matchId: match.id, sim, userSide, user };
  const names = namesOf(home, away);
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
    plays: half.map((p) => playView(p, names)),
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

/** Plays and saves the week's other games (scores only; the plays are kept for the user's). */
async function playOthers(db: SqlExecutor, done: SeasonMatch) {
  const c = content();
  const out: MatchFinishData['others'][number][] = [];
  const week = (await seasonMatches(db)).filter(
    (g) => g.turnCode === done.turnCode && g.status === 'SCHEDULED' && g.id !== done.id,
  );
  for (const g of week) {
    const home = await loadTeam(db, g.home, c, { opponent: g.away });
    const away = await loadTeam(db, g.away, c, { opponent: g.home });
    const r = simulateMatch(setupOf(g.seed, home, away));
    await saveMatchResult(db, g.id, r);
    out.push({
      home: g.home,
      away: g.away,
      homeScore: r.finalScore.home,
      awayScore: r.finalScore.away,
    });
  }
  return out;
}

/** @see docs/06 §5, §5.5 — the second half with the halftime plan; saves the game and the week. */
export async function matchFinish(
  db: SqlExecutor,
  plan: GameplanPlan | undefined,
): Promise<MatchFinishData> {
  const { match, home, away, userSide } = await prepare(db);
  if (!live || live.matchId !== match.id) {
    // The worker was restarted at halftime: the seed replays the same first half.
    const sim = createMatch(setupOf(match.seed, home, away));
    sim.playFirstHalf();
    live = { matchId: match.id, sim, userSide, user: userSide === 'HOME' ? home : away };
  }
  const { sim } = live;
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
  await saveMatchResult(db, match.id, r, { plays: true });
  const others = await playOthers(db, match);
  const names = namesOf(home, away);
  return {
    plays: second.map((p) => playView(p, names)),
    final: r.finalScore,
    overtime: r.overtime,
    others,
  };
}
