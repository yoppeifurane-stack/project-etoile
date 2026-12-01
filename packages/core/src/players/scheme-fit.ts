/**
 * Scheme fit, an indicator only (no hidden bonus in the engine): how often the team's coaches
 * call each family (measured from the coach AI itself over typical situations, with a fixed seed),
 * and what those families ask of the player compared with a team on the default game plans.
 * value(usage) = Σ usage × Σ weight × attribute (relevant families only);
 * fit = clamp(round(50 + fitScale × (value(team) − value(default plans))), 0, 100).
 * @see docs/04_players_abilities.md §6.2
 */
import type { LoadedContent, SchemeFamily } from '@etoile/content';
import {
  callDefense,
  callOffense,
  createRng,
  emptyDefenseMemory,
  emptyOffenseMemory,
  initialState,
  type GameState,
  type PlayerSnapshot,
  type TeamSnapshot,
} from '@etoile/engine';

type Content = Pick<LoadedContent, 'pack' | 'balance' | 'rules' | 'ratings' | 'schemes'>;

export interface SchemeUsage {
  /** Share of the offense's calls by play family. */
  readonly offense: Readonly<Partial<Record<SchemeFamily, number>>>;
  /** Share of the defense's calls: BLITZ, or MAN / ZONE without a blitz. */
  readonly defense: Readonly<Partial<Record<SchemeFamily, number>>>;
}

const normalize = (r: Partial<Record<SchemeFamily, number>>) => {
  const total = Object.values(r).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v / total])) as Partial<
    Record<SchemeFamily, number>
  >;
};

/** How often the team calls each family (§6.2 usage). @see docs/04 §6.2 */
export function schemeUsage(team: TeamSnapshot, c: Content, seed: bigint): SchemeUsage {
  const S = c.schemes;
  const off: Partial<Record<SchemeFamily, number>> = {};
  const def: Partial<Record<SchemeFamily, number>> = {};
  S.situations.forEach((sit, i) => {
    const state: GameState = {
      ...initialState(c.rules, 'AWAY'),
      phase: 'SCRIMMAGE',
      possession: 'HOME',
      ballOn10: sit.ballOn * 10,
      down: sit.down as GameState['down'],
      distance10: Math.min(sit.toGo, 100 - sit.ballOn) * 10,
    };
    const rng = createRng(seed, `usage-offense-${i}`);
    const memory = emptyOffenseMemory();
    for (let k = 0; k < S.samples; k++) {
      const play = callOffense({ state, team, content: c.pack, balance: c.balance, rng, memory });
      off[play.family] = (off[play.family] ?? 0) + sit.weight / S.samples;
    }
    S.personnel.forEach((pers, j) => {
      const formation = c.pack.formations.find((f) => pers.personnel in f.variants);
      if (!formation) return;
      const drng = createRng(seed, `usage-defense-${i}-${j}`);
      const dmem = emptyDefenseMemory();
      for (let k = 0; k < S.samples; k++) {
        const { call } = callDefense({
          state,
          team,
          visible: { personnel: pers.personnel, formation: formation.id },
          content: c.pack,
          balance: c.balance,
          rng: drng,
          memory: dmem,
        });
        const cov = c.pack.coverages.find((x) => x.id === call.coverage);
        const fam: SchemeFamily =
          call.blitz !== undefined ? 'BLITZ' : cov?.under === 'MAN' ? 'MAN' : 'ZONE';
        def[fam] = (def[fam] ?? 0) + (sit.weight * pers.weight) / S.samples;
      }
    });
  });
  return { offense: normalize(off), defense: normalize(def) };
}

export interface SchemeFit {
  /** 0–100; 50 = the scheme suits him as well as the default game plans do. */
  readonly fit: number;
  /** Σ usage × value with the team's usage, and with the default plans' (attribute scale). */
  readonly value: number;
  readonly neutralValue: number;
  /** The families behind it, biggest |contribution| first (the "why" of docs/06). */
  readonly families: readonly {
    readonly family: SchemeFamily;
    readonly usage: number;
    readonly value: number;
    /** (usage − default usage) × (value − neutralValue): what this family adds; they sum to value − neutralValue. */
    readonly contribution: number;
  }[];
}

/** The team on the default game plans (the reference of the fit). */
export function defaultPlans(team: TeamSnapshot): TeamSnapshot {
  const { plan: _p, defensePlan: _d, ...rest } = team;
  void _p;
  void _d;
  return rest;
}

/**
 * The player's fit with the team's scheme (§6.2); null for positions no family asks anything of
 * (K, P). Pass the usages to reuse one measurement for a whole roster.
 */
export function schemeFit(
  p: PlayerSnapshot,
  team: TeamSnapshot,
  c: Content,
  seed: bigint,
  usage: SchemeUsage = schemeUsage(team, c, seed),
  neutral: SchemeUsage = schemeUsage(defaultPlans(team), c, seed),
): SchemeFit | null {
  const group = c.ratings.displayGroup[p.position]!;
  const attrs = p.attrs as Readonly<Record<string, number>>;
  const rows: { family: SchemeFamily; usage: number; base: number; value: number }[] = [];
  for (const [family, byGroup] of Object.entries(c.schemes.relevance) as [
    SchemeFamily,
    Record<string, Record<string, number>>,
  ][]) {
    const w = byGroup[group];
    if (!w) continue;
    const u = usage.offense[family] ?? usage.defense[family] ?? 0;
    const b = neutral.offense[family] ?? neutral.defense[family] ?? 0;
    if (u === 0 && b === 0) continue;
    rows.push({
      family,
      usage: u,
      base: b,
      value: Object.entries(w).reduce((t, [a, x]) => t + x * attrs[a]!, 0),
    });
  }
  const total = rows.reduce((t, r) => t + r.usage, 0);
  const baseTotal = rows.reduce((t, r) => t + r.base, 0);
  if (total === 0 || baseTotal === 0) return null;
  const share = rows.map((r) => ({ ...r, u: r.usage / total, b: r.base / baseTotal }));
  const value = share.reduce((t, r) => t + r.u * r.value, 0);
  const neutralValue = share.reduce((t, r) => t + r.b * r.value, 0);
  // Contributions add up to value − neutralValue.
  const families = share
    .map((r) => ({
      family: r.family,
      usage: r.u,
      value: r.value,
      contribution: (r.u - r.b) * (r.value - neutralValue),
    }))
    .sort(
      (a, b) =>
        Math.abs(b.contribution) - Math.abs(a.contribution) || (a.family < b.family ? -1 : 1),
    );
  const fit = Math.min(
    100,
    Math.max(0, Math.round(50 + c.schemes.fitScale * (value - neutralValue))),
  );
  return { fit, value, neutralValue, families };
}
