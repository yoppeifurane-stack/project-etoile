/**
 * The expansion club's start (docs/02 §4.3, ADR-008, T6-01). After the generated decade the club
 * in the user's slot leaves; its players go to the AI clubs in a dispersal draft (the worst record
 * first); the user's new club picks AI clubs' unprotected players in an expansion draft, adds the
 * main characters (raw now, with room to grow) and undrafted rookies. The quality of the picks is
 * searched so the club's starting TSI is the difficulty's gap under the AI clubs' mean and under
 * the weakest AI club. Nobody's ratings are rewritten. Pure: the caller writes it.
 * @see docs/02_gdd.md §4.3, §14
 */
import type { CharacterDef, League, LeagueTeam, LoadedContent } from '@etoile/content';
import { createRng, standardTeam, teamStrength, type PlayerSnapshot, type Position, type TeamSnapshot } from '@etoile/engine';
import { generatePlayer, type PlayerProfile } from '../players/generate.ts';
import { ovr } from '../players/ratings.ts';
import { initialProficiency } from '../players/positions.ts';
import { autoDepth } from '../team/depth.ts';
import type { Difficulty } from './new-game.ts';

export interface Roster {
  readonly team: TeamSnapshot;
  readonly profiles: ReadonlyMap<string, PlayerProfile>;
}

/** The league of the generated decade: the departed club in the user's slot (ADR-008). */
export function historyLeague(league: League, c: Pick<LoadedContent, 'expansion'>): League {
  const d = c.expansion.departed;
  return {
    ...league,
    teams: league.teams.map((t): LeagueTeam =>
      t.user
        ? { ...t, id: d.id, city: d.city, nickname: d.nickname, name: `${d.city} ${d.nickname}`, colors: d.colors, user: false, main: false }
        : t,
    ),
  };
}

/** A player's value to its club for protecting (younger players count a little more). */
function keepValue(p: PlayerSnapshot, age: number, c: Pick<LoadedContent, 'ratings'>): number {
  return ovr(p, c.ratings) + (age <= 25 ? 3 : 0);
}

export interface ExpansionPick {
  readonly from: string;
  readonly playerId: string;
  readonly name: string;
  readonly position: Position;
  readonly ovr: number;
}

export interface ExpansionResult {
  /** Every club's roster after the drafts (the user's club included), depth charts redone. */
  readonly rosters: ReadonlyMap<string, Roster>;
  /** The departed club's players and where they went. */
  readonly dispersal: readonly { readonly playerId: string; readonly name: string; readonly to: string }[];
  readonly picks: readonly ExpansionPick[];
  /** Snapshot ids of the characters on the user's club, by character id. */
  readonly characters: ReadonlyMap<string, string>;
  readonly tsi: { readonly user: number; readonly aiMean: number; readonly aiMin: number; readonly target: number; readonly cap: number };
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function withDepth(team: TeamSnapshot, c: LoadedContent): TeamSnapshot {
  return { ...team, depth: autoDepth(team, c) };
}

/**
 * The expansion club's start. `ai` holds the 31 AI clubs' rosters, `departed` the leaving club's,
 * `order` the AI clubs from the worst record of the last generated season.
 * @see docs/02 §4.3
 */
export function buildExpansion(o: {
  readonly content: LoadedContent;
  readonly masterSeed: bigint;
  readonly difficulty: Difficulty;
  readonly userTeam: LeagueTeam;
  /** The user's club's base snapshot (coach, plans) — its players are replaced. */
  readonly userBase: TeamSnapshot;
  readonly ai: ReadonlyMap<string, Roster>;
  readonly departed: Roster;
  readonly order: readonly string[];
}): ExpansionResult {
  const c = o.content;
  const E = c.expansion;
  const rating = (p: PlayerSnapshot) => ovr(p, c.ratings);

  // 1. Dispersal: the departed club's players by OVR, one per club in the order, round after round.
  const teams = new Map<string, { players: PlayerSnapshot[]; profiles: Map<string, PlayerProfile>; base: TeamSnapshot }>();
  for (const [id, r] of [...o.ai].sort(([a], [b]) => (a < b ? -1 : 1)))
    teams.set(id, { players: [...r.team.players], profiles: new Map(r.profiles), base: r.team });
  const leaving = [...o.departed.team.players].sort((a, b) => rating(b) - rating(a) || byId(a, b));
  const dispersal: ExpansionResult['dispersal'][number][] = [];
  leaving.forEach((p, i) => {
    const to = o.order[i % o.order.length]!;
    const t = teams.get(to)!;
    t.players.push(p);
    t.profiles.set(p.id, o.departed.profiles.get(p.id)!);
    dispersal.push({ playerId: p.id, name: p.name ?? p.id, to });
  });

  // 2. Protection: each AI club keeps its best `protect` players (younger ones a little ahead).
  const pool: { from: string; p: PlayerSnapshot; prof: PlayerProfile }[] = [];
  for (const [id, t] of teams) {
    const ranked = [...t.players].sort(
      (a, b) => keepValue(b, t.profiles.get(b.id)!.age, c) - keepValue(a, t.profiles.get(a.id)!.age, c) || byId(a, b),
    );
    for (const p of ranked.slice(E.draft.protect)) pool.push({ from: id, p, prof: t.profiles.get(p.id)! });
  }
  pool.sort((a, b) => rating(b.p) - rating(a.p) || byId(a.p, b.p));

  // 3. The roster's places: the standard roster's positions; the main characters take theirs.
  const template = standardTeam(o.userTeam.id).players.map((p) => p.position);
  const mains = c.characters.filter((ch) => ch.role === 'MAIN').sort((a, b) => (a.id < b.id ? -1 : 1));
  const charRng = createRng(o.masterSeed, 'expansion-characters');
  const charPlayers = mains.map((ch) => characterPlayer(ch, c, charRng));
  const need: Position[] = [...template];
  for (const cp of charPlayers) {
    const i = need.indexOf(cp.player.position);
    if (i >= 0) need.splice(i, 1);
  }
  const udfaRng = (cap: number) => createRng(o.masterSeed, `expansion-udfa-${cap}`);

  const roster = (cap: number) => {
    const open = [...need];
    const taken = new Map<string, number>();
    const picks: typeof pool = [];
    for (const x of pool) {
      if (picks.length >= E.draft.picks) break;
      if (rating(x.p) > cap) continue;
      if ((taken.get(x.from) ?? 0) >= E.draft.maxPerClub) continue;
      const i = open.indexOf(x.p.position);
      if (i < 0) continue;
      open.splice(i, 1);
      taken.set(x.from, (taken.get(x.from) ?? 0) + 1);
      picks.push(x);
    }
    const rng = udfaRng(cap);
    const udfa = open.map((pos, k) => {
      const g = generatePlayer(
        { id: `UDFA-${k}`, position: pos, ovr: Math.round(Math.min(70, Math.max(40, rng.normal(E.udfa.level, E.udfa.sd)))) },
        c,
        rng,
      );
      return { player: { ...g.player, fit: initialProficiency(pos, c.positions, rng) }, profile: g.profile };
    });
    const members: { player: PlayerSnapshot; profile: PlayerProfile; char?: string }[] = [
      ...charPlayers.map((x) => ({ player: x.player, profile: x.profile, char: x.id })),
      ...picks.map((x) => ({ player: x.p, profile: x.prof })),
      ...udfa.map((x) => ({ player: x.player, profile: x.profile })),
    ];
    // Ids `<club>-<POS><n>`, best first at each position.
    const count = new Map<Position, number>();
    const sorted = [...members].sort((a, b) => (a.player.position < b.player.position ? -1 : a.player.position > b.player.position ? 1 : rating(b.player) - rating(a.player)));
    const players: PlayerSnapshot[] = [];
    const profiles = new Map<string, PlayerProfile>();
    const characters = new Map<string, string>();
    for (const m of sorted) {
      const n = (count.get(m.player.position) ?? 0) + 1;
      count.set(m.player.position, n);
      const id = `${o.userTeam.id}-${m.player.position}${n}`;
      players.push({ ...m.player, id });
      profiles.set(id, m.profile);
      if (m.char) characters.set(m.char, id);
    }
    const team = withDepth({ ...o.userBase, players }, c);
    return { team, profiles, picks, characters, tsi: teamStrength(team, rating) };
  };

  // AI clubs' strength without the picks (the target), then the cap whose TSI is closest under it.
  const aiTsi = [...teams].map(([, t]) => teamStrength(withDepth({ ...t.base, players: t.players }, c), rating));
  const aiMean = aiTsi.reduce((s, x) => s + x, 0) / aiTsi.length;
  const aiMin = Math.min(...aiTsi);
  const X = c.balance.expansion ?? { tsiGap: { ROOKIE: -6, NORMAL: -9, VETERAN: -11, LEGEND: -13 }, belowWorst: 2 };
  const target = Math.min(aiMean + X.tsiGap[o.difficulty], aiMin - X.belowWorst);
  let lo = E.minCap;
  let hi = E.maxCap;
  let best = roster(lo);
  let cap = lo;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const r = roster(mid);
    if (r.tsi <= target) {
      best = r;
      cap = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }

  // The picked players leave their clubs; depth charts redone.
  const gone = new Set(best.picks.map((x) => x.p.id));
  const rosters = new Map<string, Roster>();
  for (const [id, t] of teams) {
    const players = t.players.filter((p) => !gone.has(p.id));
    const profiles = new Map([...t.profiles].filter(([pid]) => !gone.has(pid)));
    rosters.set(id, { team: withDepth({ ...t.base, players }, c), profiles });
  }
  rosters.set(o.userTeam.id, { team: best.team, profiles: best.profiles });
  return {
    rosters,
    dispersal,
    picks: best.picks.map((x) => ({ from: x.from, playerId: x.p.id, name: x.p.name ?? x.p.id, position: x.p.position, ovr: Math.round(rating(x.p)) })),
    characters: best.characters,
    tsi: { user: best.tsi, aiMean, aiMin, target, cap },
  };
}

/** A main character's starting OVR (content lint requires one). */
function mainOvr(ch: CharacterDef): number {
  if (ch.ovr === undefined) throw new Error(`character ${ch.id} has no starting OVR`);
  return ch.ovr;
}

/** A main character as a player: the character's position, age and OVR, her name and nature. */
function characterPlayer(ch: CharacterDef, c: LoadedContent, rng: ReturnType<typeof createRng>) {
  const g = generatePlayer({ id: `CHAR-${ch.id}`, position: ch.position, ovr: mainOvr(ch), age: ch.age }, c, rng);
  const profile: PlayerProfile = {
    ...g.profile,
    firstName: ch.firstName,
    lastName: ch.lastName,
    age: ch.age,
    heightCm: ch.heightCm,
    region: ch.region,
    nativeLang: ch.nativeLang,
    growthType: ch.growthType,
    potential: ch.potential,
    personality: ch.personality,
  };
  return {
    id: ch.id,
    player: { ...g.player, name: `${ch.firstName} ${ch.lastName}`, fit: initialProficiency(ch.position, c.positions, rng) },
    profile,
  };
}
