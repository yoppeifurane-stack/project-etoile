/**
 * The expansion club's start (docs/02 §4.3, ADR-008, T6-01, ADR-010). After the generated decade
 * the club in the user's slot leaves; its players go to the AI clubs in a dispersal draft (the
 * worst record first). The user's new club is a club to raise: the main characters and new
 * players, all 20, very raw and with very high potential. Pure: the caller writes it.
 * @see docs/02_gdd.md §4.3, §14
 */
import { POTENTIAL_GRADES, type CharacterDef, type League, type LeagueTeam, type LoadedContent, type PotentialGrade } from '@etoile/content';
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

export interface ExpansionResult {
  /** Every club's roster after the dispersal (the user's club included), depth charts redone. */
  readonly rosters: ReadonlyMap<string, Roster>;
  /** The departed club's players and where they went. */
  readonly dispersal: readonly { readonly playerId: string; readonly name: string; readonly to: string }[];
  /** Snapshot ids of the characters on the user's club, by character id. */
  readonly characters: ReadonlyMap<string, string>;
  /** The starting strength (for the record; nothing is searched to meet it). */
  readonly tsi: { readonly user: number; readonly aiMean: number; readonly aiMin: number };
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function withDepth(team: TeamSnapshot, c: LoadedContent): TeamSnapshot {
  return { ...team, depth: autoDepth(team, c) };
}

/**
 * The expansion club's start. `ai` holds the 31 AI clubs' rosters, `departed` the leaving club's,
 * `order` the AI clubs from the worst record of the last generated season. The user's club is a
 * club to raise (ADR-010): everyone on it is `start.age` (20), very raw now and with very high
 * potential — the main characters and new players filling the standard roster's other places.
 * @see docs/02 §4.3, docs/adr/ADR-010-young-expansion-club.md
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
  const S = c.expansion.start;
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

  // 2. The roster's places: the standard roster's positions; the main characters take theirs.
  const shift = S.level[o.difficulty] - S.level.NORMAL;
  const template = standardTeam(o.userTeam.id).players.map((p) => p.position);
  const mains = c.characters.filter((ch) => ch.role === 'MAIN').sort((a, b) => (a.id < b.id ? -1 : 1));
  const charRng = createRng(o.masterSeed, 'expansion-characters');
  const charPlayers = mains.map((ch) => characterPlayer(ch, c, charRng, S.age, shift));
  const open: Position[] = [...template];
  for (const cp of charPlayers) {
    const i = open.indexOf(cp.player.position);
    if (i >= 0) open.splice(i, 1);
  }

  // 3. The new players: 20, raw (the difficulty's level), with very high potential.
  const rng = createRng(o.masterSeed, 'expansion-young');
  const young = open.map((pos, k) => {
    const level = Math.round(Math.min(S.max, Math.max(S.min, rng.normal(S.level[o.difficulty], S.sd))));
    const g = generatePlayer({ id: `YOUNG-${k}`, position: pos, ovr: level, age: S.age }, c, rng);
    const potential = drawPotential(S.potential, rng);
    return { player: { ...g.player, fit: initialProficiency(pos, c.positions, rng) }, profile: { ...g.profile, potential } };
  });
  const members: { player: PlayerSnapshot; profile: PlayerProfile; char?: string }[] = [
    ...charPlayers.map((x) => ({ player: x.player, profile: x.profile, char: x.id })),
    ...young.map((x) => ({ player: x.player, profile: x.profile })),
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

  const rosters = new Map<string, Roster>();
  for (const [id, t] of teams) rosters.set(id, { team: withDepth({ ...t.base, players: t.players }, c), profiles: t.profiles });
  rosters.set(o.userTeam.id, { team, profiles });
  const aiTsi = [...rosters].filter(([id]) => id !== o.userTeam.id).map(([, r]) => teamStrength(r.team, rating));
  return {
    rosters,
    dispersal,
    characters,
    tsi: { user: teamStrength(team, rating), aiMean: aiTsi.reduce((s, x) => s + x, 0) / aiTsi.length, aiMin: Math.min(...aiTsi) },
  };
}

/** A potential grade drawn from the start's shares (in grade order, so the draw is stable). */
function drawPotential(shares: Readonly<Partial<Record<PotentialGrade, number>>>, rng: ReturnType<typeof createRng>): PotentialGrade {
  const grades = POTENTIAL_GRADES.filter((g) => (shares[g] ?? 0) > 0);
  return grades[rng.weightedIndex(grades.map((g) => shares[g]!))]!;
}

/** A main character's starting OVR (content lint requires one). */
function mainOvr(ch: CharacterDef): number {
  if (ch.ovr === undefined) throw new Error(`character ${ch.id} has no starting OVR`);
  return ch.ovr;
}

/**
 * A main character as a player: her position, her OVR (moved by the difficulty), the start's age
 * (ADR-010: the content's age is hers from the start), her name and nature.
 */
function characterPlayer(ch: CharacterDef, c: LoadedContent, rng: ReturnType<typeof createRng>, age: number, shift: number) {
  const g = generatePlayer({ id: `CHAR-${ch.id}`, position: ch.position, ovr: mainOvr(ch) + shift, age }, c, rng);
  const profile: PlayerProfile = {
    ...g.profile,
    firstName: ch.firstName,
    lastName: ch.lastName,
    age,
    heightCm: ch.heightCm,
    region: ch.region,
    nativeLang: ch.nativeLang,
    growthType: ch.growthType,
    potential: ch.potential,
    personality: ch.personality,
  };
  // Her own ability (T7-12, ADR-011), after the drawn ones; at the cap it takes the last one's place.
  const defs = new Map(c.abilities.map((a) => [a.id, a]));
  const positives = g.player.abilities.filter((id) => defs.get(id)?.category === 'POSITIVE');
  const kept = ch.ability && positives.length >= c.abilityGrowth.maxPositive ? g.player.abilities.filter((id) => id !== positives.at(-1)) : g.player.abilities;
  const abilities = ch.ability ? [...kept, ch.ability] : g.player.abilities;
  return {
    id: ch.id,
    player: { ...g.player, abilities, name: `${ch.firstName} ${ch.lastName}`, fit: initialProficiency(ch.position, c.positions, rng) },
    profile,
  };
}
