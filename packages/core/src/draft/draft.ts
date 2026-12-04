/**
 * Scouting, the yearly class of prospects and the draft (T4-08): the class (docs/05 §7.1, §7.3),
 * the draft order (docs/02 §7.3, D-15 in ADR-006: no lottery, the AI does not tank), the
 * information levels of scouting (§7.2) and the AI clubs' boards (§7.6). Pure: numbers from
 * content/draft.json, draws from the given rng.
 * @see docs/02_gdd.md §7.2–7.3, docs/05_balance.md §7
 */
import type { Draft, PotentialGrade } from '@etoile/content';
import { POTENTIAL_GRADES, rosterGroup } from '@etoile/content';
import { createRng, standardTeam, type Position, type Rng } from '@etoile/engine';
import { generatePlayer, type GeneratedPlayer, type GenerationContent } from '../players/generate.ts';
import type { TeamMode } from '../contracts/trade.ts';

/** The year of the draft a turn scouts for: O1–O6 this year's, O7 on next year's. @see docs/02 §5.1 */
export function draftYearOf(turnCode: string, year: number): number {
  const m = /^O([1-6])$/.exec(turnCode);
  return m ? year : year + 1;
}

/**
 * The new players' peak OVR shift from the league starters' mean OVR (the potential correction of
 * docs/05 §7.1, T7-01): `clamp((target − mean) × potentialK, ±potentialMax)`.
 * @see docs/05 §7.1
 */
export function potentialShift(startersMean: number, d: Draft): number {
  const T = d.thermostat;
  return Math.max(-T.potentialMax, Math.min(T.potentialMax, (T.target - startersMean) * T.potentialK));
}

/** The class's OVR shift from the league starters' mean OVR. @see docs/05 §7.1 */
export function classShift(startersMean: number, d: Draft): number {
  const T = d.thermostat;
  return Math.max(-T.max, Math.min(T.max, (T.target - startersMean) * T.k));
}

export interface Prospect extends GeneratedPlayer {
  /** The weaker pool that in practice goes undrafted (docs/02 §7.3 「UDFAプール」). */
  readonly udfa: boolean;
  /** At the combine (O5): the physical attributes become exact for every club. */
  readonly combine: boolean;
}

function drawGrade(shares: Readonly<Partial<Record<PotentialGrade, number>>>, rng: Rng): PotentialGrade {
  const keys = POTENTIAL_GRADES.filter((g) => (shares[g] ?? 0) > 0);
  return keys[rng.weightedIndex(keys.map((g) => shares[g]!))]!;
}

/** The standard roster's positions (45), the base of the class's position mix. */
export const ROSTER_POSITIONS: readonly Position[] = standardTeam('X').players.map((p) => p.position);

/**
 * A year's class: `size` draftable prospects plus the `udfa` pool. Ready players, high potentials
 * and sleepers as docs/05 §7.3; Europe and Quebec 15–20%. `demand` weights positions by the
 * league's need (players leaving), mixed with the standard roster.
 * @see docs/05 §7.3, docs/02 §7.3
 */
export function generateClass(
  o: {
    readonly year: number;
    /** Weight per position of the league's need (any scale). */
    readonly demand?: Readonly<Partial<Record<Position, number>>>;
    /** OVR shift of the thermostat. */
    readonly shift?: number;
    /** × on the Elite / Legendary rates (the ability thermostat, docs/05 §7.2). */
    readonly rarityScale?: Readonly<Partial<Record<'RARE' | 'ELITE' | 'LEGENDARY' | 'NEGATIVE', number>>>;
  },
  gen: GenerationContent,
  d: Draft,
  seed: bigint,
): Prospect[] {
  const rng = createRng(seed, `draft-class-${o.year}`);
  const C = d.class;
  const shift = o.shift ?? 0;
  const base = new Map<Position, number>();
  for (const p of ROSTER_POSITIONS) base.set(p, (base.get(p) ?? 0) + 1 / ROSTER_POSITIONS.length);
  const dem = o.demand ?? {};
  const demTotal = Object.values(dem).reduce((t, x) => t + (x ?? 0), 0);
  const positions = [...base.keys()].sort();
  const weights = positions.map(
    (p) => (1 - C.demand) * base.get(p)! + (demTotal > 0 ? C.demand * ((dem[p] ?? 0) / demTotal) : C.demand * base.get(p)!),
  );
  const regions = Object.keys(C.foreign.regions).sort();
  const foreignShare = rng.uniform(C.foreign.share[0], C.foreign.share[1]);
  const P = gen.generation.profile;
  const clampOvr = (n: { mean: number; sd: number; min: number; max: number }) =>
    Math.min(n.max, Math.max(n.min, Math.round(rng.normal(n.mean + shift, n.sd))));

  const ready = rng.int(C.ready.count[0], C.ready.count[1]);
  const high = rng.int(C.highPotential.count[0], C.highPotential.count[1]);
  const sleepers = rng.int(C.sleepers.count[0], C.sleepers.count[1]);
  const out: Prospect[] = [];
  for (let i = 0; i < C.size + C.udfa; i++) {
    const udfa = i >= C.size;
    const position = positions[rng.weightedIndex(weights)]!;
    let ovr = clampOvr(udfa ? C.udfaOvr : C.ovr);
    let potential = drawGrade(udfa ? C.udfaPotential : C.potential, rng);
    let growth: string | undefined;
    if (!udfa && i < ready) ovr = rng.int(C.ready.ovr[0], C.ready.ovr[1]) + Math.round(shift);
    else if (!udfa && i < ready + high) potential = rng.chance(C.highPotential.s) ? 'S' : 'A';
    else if (!udfa && i < ready + high + sleepers) {
      ovr = rng.int(C.sleepers.ovr[0], C.sleepers.ovr[1]);
      potential = C.sleepers.potential;
      growth = 'LATE';
    } else if (udfa && rng.chance(C.lateBloomer)) {
      potential = 'B';
      growth = 'LATE';
    }
    const g = generatePlayer({ id: `D${o.year}-${i + 1}`, position, ovr, ...(o.rarityScale ? { rarityScale: o.rarityScale } : {}) }, gen, rng);
    const foreign = rng.chance(foreignShare);
    const region = foreign ? P.regions.find((r) => r.id === regions[rng.weightedIndex(regions.map((x) => C.foreign.regions[x]!))]) : P.regions.find((r) => r.id === 'US');
    const named =
      region && region.id !== g.profile.region
        ? { firstName: rng.pick(region.first), lastName: rng.pick(region.last), region: region.id, nativeLang: region.lang }
        : {};
    const profile = {
      ...g.profile,
      ...named,
      potential,
      ...(growth ? { growthType: growth as typeof g.profile.growthType } : {}),
    };
    out.push({
      player: { ...g.player, name: `${profile.firstName} ${profile.lastName}` },
      profile,
      udfa,
      combine: !udfa && rng.chance(d.scouting.combine),
    });
  }
  return out;
}

export interface DraftOrderRow {
  readonly team: string;
  /** Regular season win share (ties half). */
  readonly pct: number;
  /** Strength of schedule: the opponents' win share. */
  readonly sos: number;
  /** 0 out of the playoffs, 1–4 the round lost in, 5 the champion. */
  readonly exit: number;
}

/**
 * The draft order, worst first: clubs out of the playoffs by win share, then by the round they lost
 * in (same round by win share), the runner-up, the champion. Ties: lower SOS first, then a draw
 * from the seed. No lottery; the AI does not tank (D-15, ADR-006). @see docs/02 §7.3
 */
export function draftOrder(rows: readonly DraftOrderRow[], seed: bigint, year: number): string[] {
  const rng = createRng(seed, `draft-order-${year}`);
  const draw = new Map([...rows].sort((a, b) => (a.team < b.team ? -1 : 1)).map((r) => [r.team, rng.next()]));
  return [...rows]
    .sort((a, b) => a.exit - b.exit || a.pct - b.pct || a.sos - b.sos || draw.get(a.team)! - draw.get(b.team)!)
    .map((r) => r.team);
}

/** Scouting points a scout makes a week. @see docs/02 §7.2 */
export function scoutPoints(d: Draft, ability = d.scouting.ability): number {
  return d.scouting.base + ability * d.scouting.perAbility;
}

/** The information level for accumulated points (0–3). */
export function scoutLevel(points: number, d: Draft): 0 | 1 | 2 | 3 {
  let need = 0;
  let level = 0;
  for (const c of d.scouting.levels) {
    need += c;
    if (points + 1e-9 < need) break;
    level++;
  }
  return level as 0 | 1 | 2 | 3;
}

/** Points still needed for the next level (0 at L3). */
export function pointsToNext(points: number, d: Draft): number {
  let need = 0;
  for (const c of d.scouting.levels) {
    need += c;
    if (points + 1e-9 < need) return Math.round((need - points) * 10) / 10;
  }
  return 0;
}

/**
 * The OVR range shown at a level: ± the level's width, around the true value moved by a fixed
 * offset (so the range always holds it and does not jump around week to week).
 * @see docs/02 §7.2
 */
export function ovrRange(trueOvr: number, level: number, key: bigint, d: Draft): readonly [number, number] | undefined {
  if (level < 1) return undefined;
  const w = d.scouting.ovrWidth[Math.min(3, level) - 1]!;
  const off = Math.round(createRng(key, `scout-ovr-${level}`).uniform(-w, w));
  return [trueOvr + off - w, trueOvr + off + w];
}

/** The potential grade estimate at L3: the true grade ± 1 step (the shown range holds it). */
export function potentialRange(grade: PotentialGrade, level: number, key: bigint): readonly [PotentialGrade, PotentialGrade] | undefined {
  if (level < 3) return undefined;
  const i = POTENTIAL_GRADES.indexOf(grade);
  const up = createRng(key, 'scout-potential').chance(0.5);
  const lo = Math.max(0, up ? i - 1 : i);
  const hi = Math.min(POTENTIAL_GRADES.length - 1, up ? i : i + 1);
  return [POTENTIAL_GRADES[lo]!, POTENTIAL_GRADES[hi]!];
}

/**
 * An AI club's board score of a prospect: its estimate (true OVR + the club's noise), the
 * potential bonus (more for a rebuilding club) and the need bonus × weight. @see docs/02 §7.6
 */
export function aiBoardScore(
  p: { readonly ovr: number; readonly potential: PotentialGrade; readonly position: string },
  club: { readonly mode: TeamMode; readonly needs: readonly string[] },
  noise: number,
  d: Draft,
): number {
  const A = d.ai;
  const pot = (A.potential[p.potential] ?? 0) * (club.mode === 'REBUILD' ? A.rebuildPotential : 1);
  const need = club.needs.includes(rosterGroup(p.position)) ? A.needBonus * A.needWeight : 0;
  return p.ovr + noise + pot + need;
}

/** A pick's value to a club [$M-years]: by round, young-player factors of its mode. @see docs/02 §7.5 */
export function pickValue(round: number, mode: TeamMode, d: Draft, youth: { readonly contend: number; readonly rebuild: number }): number {
  const v = d.pickValue[Math.min(d.pickValue.length, Math.max(1, round)) - 1]!;
  return mode === 'CONTEND' ? v * youth.contend : mode === 'REBUILD' ? v * youth.rebuild : v;
}
