/**
 * The halftime report (docs/06 §5.5, D-04; T3-09c): what the opponent did in the first half, our
 * weakest play families, who is tired, and the coach's advice from what was seen (not from the
 * pre-game expectation). Pure: works on the first half's play records.
 * @see docs/06_ui_ux.md §5.5
 */
import type { BalanceConfig, ContentPack } from '@etoile/content';
import type { PlayRecord, PlayerId, PlayerSnapshot, TeamSide, TeamSnapshot } from '@etoile/engine';
import { planAdvice, type Advice } from '../team/plan-advice.ts';
import type { DefensePreview, OffensePreview } from '../team/plan-preview.ts';

/**
 * A successful play (the usual analytics rule): 40% of the distance on 1st down, 60% on 2nd, a
 * first down on 3rd and 4th; a touchdown always, a turnover never.
 */
export const SUCCESS_SHARE: Readonly<Record<number, number>> = { 1: 0.4, 2: 0.6, 3: 1, 4: 1 };
/** Fewest plays of a family before its success rate is shown. */
export const MIN_FAMILY_PLAYS = 3;
/** At most this many tired players are listed. */
export const MAX_TIRED = 5;

const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((1000 * n) / d) / 10);
const ranked = (counts: Map<string, number>, total: number) =>
  [...counts]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    .map(([k, n]) => [k, pct(n, total)] as const);

const scrimmage = (p: PlayRecord) => (p.kind === 'RUN' || p.kind === 'PASS') && p.offCall;

/** The play actually run (after an audible). */
const ranPlay = (p: PlayRecord) => p.offCall!.audibled ?? p.offCall!.play;

/** @see docs/06 §5.5 — `OffensePreview` from the plays `side`'s offense actually ran. */
export function observedOffense(
  plays: readonly PlayRecord[],
  side: TeamSide,
  pack: ContentPack,
): OffensePreview {
  const familyOf = new Map(pack.offPlays.map((p) => [p.id, p.family]));
  const families = new Map<string, number>();
  let runs = 0;
  let total = 0;
  const early = { pass: 0, n: 0 };
  const third = { pass: 0, n: 0 };
  for (const p of plays) {
    if (p.offense !== side || !scrimmage(p)) continue;
    total++;
    const f = familyOf.get(ranPlay(p)) ?? '?';
    families.set(f, (families.get(f) ?? 0) + 1);
    if (p.kind === 'RUN') runs++;
    const bucket = p.down === 3 ? third : early;
    bucket.n++;
    if (p.kind === 'PASS') bucket.pass++;
  }
  return {
    runPct: pct(runs, total),
    families: ranked(families, total).map(([family, x]) => ({ family, pct: x })),
    passEarlyPct: pct(early.pass, early.n),
    passThirdPct: pct(third.pass, third.n),
  };
}

/** @see docs/06 §5.5 — `DefensePreview` from the calls of `side`'s defense. */
export function observedDefense(plays: readonly PlayRecord[], side: TeamSide): DefensePreview {
  const coverages = new Map<string, number>();
  let blitz = 0;
  let total = 0;
  const third = { blitz: 0, n: 0 };
  for (const p of plays) {
    if (p.offense === side || !scrimmage(p) || !p.defCall) continue;
    total++;
    coverages.set(p.defCall.coverage, (coverages.get(p.defCall.coverage) ?? 0) + 1);
    const b = p.defCall.blitz !== undefined;
    if (b) blitz++;
    if (p.down === 3) {
      third.n++;
      if (b) third.blitz++;
    }
  }
  return {
    coverages: ranked(coverages, total).map(([coverage, x]) => ({ coverage, pct: x })),
    blitzPct: pct(blitz, total),
    blitzThirdPct: pct(third.blitz, third.n),
  };
}

/** Whether a run or pass was a success (`SUCCESS_SHARE`). */
export function successful(p: PlayRecord): boolean {
  if (p.result.turnover) return false;
  if (p.result.score === 'TOUCHDOWN') return p.result.scoringTeam === p.offense;
  if (p.down >= 3) return p.result.firstDown;
  return p.result.firstDown || p.result.yards >= (SUCCESS_SHARE[p.down] ?? 1) * p.distance;
}

export interface FamilySuccess {
  readonly family: string;
  readonly plays: number;
  readonly successPct: number;
}

/** `side`'s offensive families with at least `MIN_FAMILY_PLAYS`, least successful first. */
export function familySuccess(
  plays: readonly PlayRecord[],
  side: TeamSide,
  pack: ContentPack,
): FamilySuccess[] {
  const familyOf = new Map(pack.offPlays.map((p) => [p.id, p.family]));
  const tally = new Map<string, { n: number; ok: number }>();
  for (const p of plays) {
    if (p.offense !== side || !scrimmage(p)) continue;
    const f = familyOf.get(ranPlay(p)) ?? '?';
    const t = tally.get(f) ?? { n: 0, ok: 0 };
    t.n++;
    if (successful(p)) t.ok++;
    tally.set(f, t);
  }
  return [...tally]
    .filter(([, t]) => t.n >= MIN_FAMILY_PLAYS)
    .map(([family, t]) => ({ family, plays: t.n, successPct: pct(t.ok, t.n) }))
    .sort((a, b) => a.successPct - b.successPct || (a.family < b.family ? -1 : 1));
}

/** The team's players under the fatigue line (`injury.fatigueBelow`), most tired first. */
export function tiredPlayers(
  team: TeamSnapshot,
  energy: Readonly<Record<PlayerId, number>>,
  balance: BalanceConfig,
): { readonly id: PlayerId; readonly energy: number }[] {
  return team.players
    .map((p) => ({ id: p.id, energy: Math.round(energy[p.id] ?? 100) }))
    .filter((x) => x.energy < balance.injury.fatigueBelow)
    .sort((a, b) => a.energy - b.energy || (a.id < b.id ? -1 : 1))
    .slice(0, MAX_TIRED);
}

export interface HalftimeReport {
  readonly oppOffense: OffensePreview;
  readonly oppDefense: DefensePreview;
  /** Our families, least successful first. */
  readonly ownFamilies: readonly FamilySuccess[];
  readonly tired: readonly { readonly id: PlayerId; readonly energy: number }[];
  /** The plan advice (T3-08b rules) from the opponent's first half. */
  readonly advice: readonly Advice[];
}

/** @see docs/06 §5.5 */
export function halftimeReport(input: {
  readonly plays: readonly PlayRecord[];
  readonly side: TeamSide;
  /** Our team with the plan it played the first half with. */
  readonly own: TeamSnapshot;
  readonly opponent: TeamSnapshot;
  readonly energy: Readonly<Record<PlayerId, number>>;
  readonly pack: ContentPack;
  readonly balance: BalanceConfig;
  readonly ovr: (p: PlayerSnapshot) => number;
}): HalftimeReport {
  const other: TeamSide = input.side === 'HOME' ? 'AWAY' : 'HOME';
  const oppOffense = observedOffense(input.plays, other, input.pack);
  const oppDefense = observedDefense(input.plays, other);
  return {
    oppOffense,
    oppDefense,
    ownFamilies: familySuccess(input.plays, input.side, input.pack),
    tired: tiredPlayers(input.own, input.energy, input.balance),
    advice: planAdvice({
      own: input.own,
      opponent: input.opponent,
      oppOffense,
      oppDefense,
      ovr: input.ovr,
    }),
  };
}
