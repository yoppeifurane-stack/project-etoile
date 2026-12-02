/**
 * The M2 completion check (docs/09 Phase 2, T2-13): what the generated league looks like once
 * abilities are in play. ② Legendaries that fire show their gold line in the commentary; ④ the
 * starting abilities of generated players follow docs/04 §12.1; and the match KPIs of
 * docs/03 §14.1 on the generated league rosters (abilities and chemistry on), next to the standard
 * rosters that `pnpm calibrate` uses. ① is `pnpm ability-ab --all`, ③ is `pnpm ovr-vs-ability`.
 * @see docs/09_roadmap.md (M2), docs/04_players_abilities.md §12.1, docs/03 §14.1
 */
import {
  POSITIONS,
  type AbilityDef,
  type LoadedContent,
  type Position,
} from '../../packages/content/src/index.ts';
import { generatePlayer, startingChemistry } from '../../packages/core/src/index.ts';
import {
  createRng,
  hash64,
  simulateMatch,
  type MatchResult,
  type MatchSetup,
  type TeamSnapshot,
} from '../../packages/engine/src/index.ts';

/** The gold marker of the Legendary commentary line (content/commentary.ja.json ABILITY_LEGENDARY). */
export const GOLD_MARK = '★';

export interface LegendaryCount {
  /** Plays where a Legendary fired, by ability id. */
  readonly fired: Record<string, number>;
  /** Of those, plays whose commentary carries the gold line. */
  readonly gold: Record<string, number>;
}

export function emptyLegendaryCount(): LegendaryCount {
  return { fired: {}, gold: {} };
}

/** Adds one match: each play where a Legendary fired, and whether its text has the gold line (②). */
export function addLegendaries(
  count: LegendaryCount,
  r: Pick<MatchResult, 'plays'>,
  legendary: ReadonlySet<string>,
): void {
  const fired = count.fired as Record<string, number>;
  const gold = count.gold as Record<string, number>;
  for (const p of r.plays) {
    const ids = [...new Set(p.abilities.map((a) => a.abilityId))].filter((id) => legendary.has(id));
    for (const id of ids.sort()) {
      fired[id] = (fired[id] ?? 0) + 1;
      if (p.text.includes(GOLD_MARK)) gold[id] = (gold[id] ?? 0) + 1;
    }
  }
}

export const RARITY_ORDER = ['UNCOMMON', 'RARE', 'ELITE', 'LEGENDARY'] as const;
export type PositiveRarity = (typeof RARITY_ORDER)[number];

export interface BandSample {
  readonly ovr: number;
  readonly players: number;
  /** Positive abilities per player. */
  readonly meanCount: number;
  /** The band's mean in content/generation.json (docs/04 §12.1). */
  readonly targetMean: number;
  /** Share of each rarity among the positive abilities. */
  readonly shares: Record<PositiveRarity, number>;
  /** The band's rarity table (docs/04 §12.1). */
  readonly target: Record<PositiveRarity, number>;
  /** Share of players with a red ability, and the target. */
  readonly red: number;
  readonly targetRed: number;
}

/** Positions that hold an ability of every rarity (no step down: the table shows as drawn). */
export function fullRarityPositions(abilities: readonly AbilityDef[]): Position[] {
  return POSITIONS.filter((pos) =>
    RARITY_ORDER.every((r) =>
      abilities.some(
        (a) => a.category === 'POSITIVE' && a.rarity === r && a.positions.includes(pos),
      ),
    ),
  );
}

/**
 * ④: `n` generated players at OVR `ovr`, spread over `positions`; the mean count, the rarity
 * shares and the red share next to the band of docs/04 §12.1.
 */
export function sampleBand(
  c: LoadedContent,
  ovr: number,
  n: number,
  seed: bigint,
  positions: readonly Position[] = POSITIONS,
): BandSample {
  const byId = new Map(c.abilities.map((a) => [a.id, a]));
  const bands = c.generation.abilities.bands;
  const band = [...bands].reverse().find((b) => ovr >= b.minOvr)!;
  const counts: Record<PositiveRarity, number> = { UNCOMMON: 0, RARE: 0, ELITE: 0, LEGENDARY: 0 };
  let positive = 0;
  let red = 0;
  for (let i = 0; i < n; i++) {
    const position = positions[i % positions.length]!;
    const { player } = generatePlayer(
      { id: `M2-${i}`, position, ovr },
      c,
      createRng(hash64(seed, 'm2-check', ovr, i), 'generate'),
    );
    let hasRed = false;
    for (const id of player.abilities) {
      const a = byId.get(id)!;
      if (a.category === 'NEGATIVE') hasRed = true;
      else if (a.category === 'POSITIVE') {
        positive++;
        counts[a.rarity as PositiveRarity]++;
      }
    }
    if (hasRed) red++;
  }
  const R = c.generation.abilities.red;
  const shares = Object.fromEntries(
    RARITY_ORDER.map((r) => [r, positive ? counts[r] / positive : NaN]),
  ) as Record<PositiveRarity, number>;
  return {
    ovr,
    players: n,
    meanCount: positive / n,
    targetMean: band.mean,
    shares,
    target: { ...band.rarity } as Record<PositiveRarity, number>,
    red: red / n,
    targetRed: ovr >= R.highOvr ? R.highRate : R.rate,
  };
}

/** Whether a share is within 2 standard errors (binomial, `trials` draws) of its target. */
export function withinTwoSe(share: number, target: number, trials: number): boolean {
  const se = Math.sqrt(Math.max(target * (1 - target), 1e-9) / Math.max(1, trials));
  return Math.abs(share - target) <= 2 * se;
}

/**
 * Where a KPI gap of the league comes from: the same generated rosters with abilities and the
 * chemistry a season ends with (seasonEnd), as generated (asIs: abilities, starting chemistry),
 * without abilities, and without abilities or chemistry (bare).
 */
export const LEAGUE_VARIANTS = ['seasonEnd', 'asIs', 'noAbilities', 'bare'] as const;
export type LeagueVariant = (typeof LEAGUE_VARIANTS)[number];

/** One roster as a variant sees it (`endChemistry`: the season's last values, for seasonEnd). */
export function variantRoster(
  t: TeamSnapshot,
  v: LeagueVariant,
  c: LoadedContent,
  endChemistry?: Readonly<Record<string, number>>,
): TeamSnapshot {
  const keep = v === 'asIs' || v === 'seasonEnd';
  const players = keep ? t.players : t.players.map((p) => ({ ...p, abilities: [] }));
  const team = { ...t, players };
  if (v === 'bare') return team;
  if (v === 'seasonEnd') {
    if (!endChemistry) throw new Error('seasonEnd needs the chemistry a season ends with');
    return { ...team, chemistry: endChemistry };
  }
  return { ...team, chemistry: startingChemistry(team, c.balance) };
}

/**
 * The season's regular-season games played again by the variant rosters (T2-21: 32 clubs make an
 * all-pairs round robin too long): no injuries carried, the same seeds for every variant.
 */
export function replaySetups(
  c: LoadedContent,
  rosters: ReadonlyMap<string, TeamSnapshot>,
  fixtures: readonly { readonly week: number; readonly home: string; readonly away: string }[],
  seed: bigint,
  v: LeagueVariant,
  endChemistry?: ReadonlyMap<string, Readonly<Record<string, number>>>,
): MatchSetup[] {
  const teams = new Map(
    [...rosters.keys()].map((id) => [
      id,
      variantRoster(rosters.get(id)!, v, c, endChemistry?.get(id)),
    ]),
  );
  return fixtures.map((f) => ({
    seed: hash64(seed, 'm2-replay', f.week, f.home, f.away),
    rules: c.rules,
    balance: c.balance,
    commentary: c.commentary,
    content: c.pack,
    epTable: c.epTable,
    abilityDefs: c.abilities,
    home: teams.get(f.home)!,
    away: teams.get(f.away)!,
    options: { playoff: false },
  }));
}

/** The replayed matches, one by one (the setups of `replaySetups`). */
export function replaySchedule(
  c: LoadedContent,
  rosters: ReadonlyMap<string, TeamSnapshot>,
  fixtures: readonly { readonly week: number; readonly home: string; readonly away: string }[],
  seed: bigint,
  v: LeagueVariant,
  endChemistry?: ReadonlyMap<string, Readonly<Record<string, number>>>,
): MatchResult[] {
  return replaySetups(c, rosters, fixtures, seed, v, endChemistry).map(simulateMatch);
}
