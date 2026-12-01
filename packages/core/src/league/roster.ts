/**
 * The simple league roster (T1-26): the standard roster's 45 players and depth chart, with the
 * team's level, position-group offsets and backups below the starters, plus per-player and
 * per-attribute noise from the seed, and (T2-03) the starting proficiency at every position. The
 * coaches and game plans come from content/league.json.
 * Player generation proper (templates, OVR, abilities, profiles) is T2-11.
 * @see docs/09_roadmap.md T1-26, docs/02_gdd.md §2.1
 */
import type { LeagueTeam, Positions, RosterGroup } from '@etoile/content';
import { initialProficiency } from '../players/positions.ts';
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

/** The team's roster for a season. @see docs/09 T1-26 */
export function leagueRoster(team: LeagueTeam, seed: bigint, positions?: Positions): TeamSnapshot {
  const base = standardTeam(team.id);
  const rng = createRng(seed, `roster-${team.id}`);
  const starters = new Set(
    STARTER_SLOTS.map((s) => base.depth[s]?.[0]).filter((x) => x !== undefined),
  );
  const R = team.roster;
  const players = base.players.map((p) => {
    const level =
      R.level +
      (R.groups[GROUP[p.position]] ?? 0) -
      (starters.has(p.id) ? 0 : R.depthGap) +
      rng.normal(0, PLAYER_SD);
    const attrs = Object.fromEntries(
      ATTR_CODES.map((c) => [
        c,
        Math.min(99, Math.max(40, Math.round(level + rng.normal(0, ATTR_SD)))),
      ]),
    ) as typeof p.attrs;
    // Proficiency elsewhere from the table of docs/04 §5.2 (T2-03); without it only the natural position.
    return {
      ...p,
      attrs,
      ...(positions ? { fit: initialProficiency(p.position, positions, rng) } : {}),
    };
  });
  const r = team.coach;
  return {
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
}
