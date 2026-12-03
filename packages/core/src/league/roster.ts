/**
 * The simple league roster (T1-26): the standard roster's 45 players and depth chart, with the
 * team's level, position-group offsets and backups below the starters, plus per-player and
 * per-attribute noise from the seed, and (T2-03) the starting proficiency at every position. The
 * coaches and game plans come from content/league.json.
 * With the generation content (T2-11) each player comes from `generatePlayer`: the level is the
 * target OVR, with a play style, starting abilities by OVR band and a profile (name, age 22–32).
 * @see docs/09_roadmap.md T1-26, docs/02_gdd.md §2.1
 */
import type { LeagueTeam, Positions, RosterGroup } from '@etoile/content';
import { initialProficiency } from '../players/positions.ts';
import { generatePlayer, type GenerationContent, type PlayerProfile } from '../players/generate.ts';
import {
  ATTR_CODES,
  createRng,
  standardTeam,
  type Position,
  type Slot,
  type TeamSnapshot,
} from '@etoile/engine';

const GROUP: Readonly<Record<Position, RosterGroup>> = {
  QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE', OT: 'OL', OG: 'OL', C: 'OL',
  DE: 'DL', DT: 'DL', OLB: 'LB', ILB: 'LB', CB: 'DB', S: 'DB', K: 'K', P: 'K',
}; // prettier-ignore

/** The base offense and defense: whoever is first here is a starter. */
const STARTER_SLOTS: readonly Slot[] = [
  'QB', 'RB', 'FB', 'X', 'Z', 'SL', 'Y', 'LT', 'LG', 'C', 'RG', 'RT',
  'DE_L', 'DE_R', 'DT_L', 'DT_R', 'OLB_L', 'OLB_R', 'ILB_L', 'ILB_R', 'CB1', 'CB2', 'CB3', 'FS', 'SS',
  'K', 'P',
]; // prettier-ignore

/** Spread of a player's level around the team's, and of each attribute around the player's. */
const PLAYER_SD = 2.5;
const ATTR_SD = 4;

/** Ages of generated league players (not rookies). */
const VETERAN_AGE = { min: 22, max: 32 } as const;

/** The team's roster for a season. @see docs/09 T1-26, T2-11 */
export function leagueRoster(
  team: LeagueTeam,
  seed: bigint,
  positions?: Positions,
  gen?: GenerationContent,
): TeamSnapshot {
  return leagueRosterWithProfiles(team, seed, positions, gen).team;
}

/**
 * The same roster with each generated player's profile (name, age, region, hidden growth type and
 * potential, …) by player id, for saving a new game (T3-02). Same draws as `leagueRoster`.
 * @see docs/02 §4.2, docs/08 §4
 */
export function leagueRosterWithProfiles(
  team: LeagueTeam,
  seed: bigint,
  positions?: Positions,
  gen?: GenerationContent,
): { readonly team: TeamSnapshot; readonly profiles: ReadonlyMap<string, PlayerProfile> } {
  const profiles = new Map<string, PlayerProfile>();
  const base = standardTeam(team.id);
  const rng = createRng(seed, `roster-${team.id}`);
  const starters = new Set(
    STARTER_SLOTS.map((s) => base.depth[s]?.[0]).filter((x) => x !== undefined),
  );
  const R = team.roster;
  const players = base.players.map((p) => {
    const level =
      R.level +
      (R.groups[GROUP[p.position]] ?? 0) +
      (gen?.generation.leagueShape[GROUP[p.position]] ?? 0) -
      (starters.has(p.id) ? 0 : R.depthGap) +
      rng.normal(0, PLAYER_SD);
    const fit = positions ? { fit: initialProficiency(p.position, positions, rng) } : {};
    if (gen) {
      const g = generatePlayer(
        {
          id: p.id,
          position: p.position,
          ovr: Math.min(95, Math.max(40, Math.round(level))),
          age: rng.int(VETERAN_AGE.min, VETERAN_AGE.max),
        },
        gen,
        rng,
      );
      profiles.set(g.player.id, g.profile);
      return { ...g.player, ...fit };
    }
    const attrs = Object.fromEntries(
      ATTR_CODES.map((c) => [
        c,
        Math.min(99, Math.max(40, Math.round(level + rng.normal(0, ATTR_SD)))),
      ]),
    ) as typeof p.attrs;
    // Proficiency elsewhere from the table of docs/04 §5.2 (T2-03); without it only the natural position.
    return { ...p, attrs, ...fit };
  });
  const r = team.coach;
  const snapshot: TeamSnapshot = {
    ...base,
    players,
    coach: {
      offPlaycalling: r,
      defPlaycalling: r,
      adaptability: r,
      gameManagement: r,
      discipline: r,
    },
    plan: {
      passRatio: team.plan.passRatio,
      deepShots: team.plan.deepShots,
      aggression: team.plan.aggression,
      featured: [],
      qbDiscretion: 'STANDARD',
      tempo: 'NORMAL',
    },
    defensePlan: {
      blitzRate: team.plan.blitzRate,
      coverageLean: team.plan.coverageLean,
      shellLean: 'BALANCED',
      baseFront: team.plan.baseFront,
    },
  };
  return { team: snapshot, profiles };
}
