/**
 * The expected call mix of a game plan (docs/06 §4.6 「想定コール比率」, §4.7 tendencies): the
 * engine's own coaches (`callOffense` / `callDefense`, docs/03 §11.2–11.3) are asked for calls in a
 * fixed mix of typical situations, outside a match, with a fixed seed. The same numbers serve the
 * user's preview and the scouting of an opponent (what its coach is expected to call).
 * @see docs/06_ui_ux.md §4.6–4.7
 */
import type { BalanceConfig, ContentPack, RuleSet } from '@etoile/content';
import {
  callDefense,
  callOffense,
  createRng,
  emptyDefenseMemory,
  emptyOffenseMemory,
  initialState,
  type Down,
  type GameState,
  type TeamSnapshot,
} from '@etoile/engine';

/** A typical situation and its share of the calls (percent; the shares add up to 100). */
interface PreviewSituation {
  readonly down: Down;
  readonly distance: number;
  /** Yards from the offense's own goal line. */
  readonly ballOn: number;
  readonly share: number;
}

/** The situations asked (roughly how often a drive meets them). */
export const PREVIEW_SITUATIONS: readonly PreviewSituation[] = [
  { down: 1, distance: 10, ballOn: 25, share: 30 },
  { down: 1, distance: 10, ballOn: 60, share: 10 },
  { down: 2, distance: 8, ballOn: 35, share: 12 },
  { down: 2, distance: 5, ballOn: 45, share: 10 },
  { down: 2, distance: 2, ballOn: 50, share: 6 },
  { down: 3, distance: 2, ballOn: 40, share: 6 },
  { down: 3, distance: 5, ballOn: 45, share: 7 },
  { down: 3, distance: 9, ballOn: 35, share: 8 },
  { down: 3, distance: 14, ballOn: 30, share: 3 },
  { down: 1, distance: 10, ballOn: 85, share: 5 },
  { down: 1, distance: 3, ballOn: 97, share: 3 },
];

/** The offense the defense is assumed to face: personnel, a formation with it, share (percent). */
const PERSONNEL_MIX = [
  { personnel: '11', formation: 'SHOTGUN', share: 60 },
  { personnel: '12', formation: 'SINGLEBACK', share: 25 },
  { personnel: '21', formation: 'I_FORM', share: 15 },
] as const;

/** Calls asked per 1% of situation share. */
const PER_SHARE = 6;

export interface PreviewContent {
  readonly pack: ContentPack;
  readonly balance: BalanceConfig;
  readonly rules: RuleSet;
}

export interface OffensePreview {
  /** Percent of runs among run and pass calls. */
  readonly runPct: number;
  /** Percent of the calls by family (`RUN_INSIDE`, `QUICK`, ...), largest first. */
  readonly families: readonly { readonly family: string; readonly pct: number }[];
  /** Percent of passes on 1st and 2nd down, and on 3rd down. */
  readonly passEarlyPct: number;
  readonly passThirdPct: number;
}

export interface DefensePreview {
  /** Percent of the calls by coverage id, largest first. */
  readonly coverages: readonly { readonly coverage: string; readonly pct: number }[];
  /** Percent of blitz calls, overall and on 3rd down. */
  readonly blitzPct: number;
  readonly blitzThirdPct: number;
}

const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((1000 * n) / d) / 10);
const ranked = (counts: Map<string, number>, total: number) =>
  [...counts]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    .map(([k, n]) => [k, pct(n, total)] as const);

function stateOf(rules: RuleSet, s: PreviewSituation): GameState {
  return {
    ...initialState(rules, 'AWAY'),
    phase: 'SCRIMMAGE',
    possession: 'HOME',
    ballOn10: s.ballOn * 10,
    down: s.down,
    distance10: s.distance * 10,
  };
}

/** What the team's offensive coach is expected to call with its plan and playbook. */
export function expectedOffense(team: TeamSnapshot, c: PreviewContent): OffensePreview {
  const rng = createRng(1n, 'plan-preview-offense');
  const families = new Map<string, number>();
  let runs = 0;
  let total = 0;
  const early = { pass: 0, n: 0 };
  const third = { pass: 0, n: 0 };
  for (const s of PREVIEW_SITUATIONS) {
    const state = stateOf(c.rules, s);
    for (let i = 0; i < s.share * PER_SHARE; i++) {
      const play = callOffense({
        state,
        team,
        content: c.pack,
        balance: c.balance,
        rng,
        memory: emptyOffenseMemory(),
      });
      if (play.kind !== 'RUN' && play.kind !== 'PASS') continue;
      total++;
      families.set(play.family, (families.get(play.family) ?? 0) + 1);
      if (play.kind === 'RUN') runs++;
      const bucket = s.down === 3 ? third : early;
      bucket.n++;
      if (play.kind === 'PASS') bucket.pass++;
    }
  }
  return {
    runPct: pct(runs, total),
    families: ranked(families, total).map(([family, p]) => ({ family, pct: p })),
    passEarlyPct: pct(early.pass, early.n),
    passThirdPct: pct(third.pass, third.n),
  };
}

/** What the team's defensive coach is expected to call with its plan and playbook. */
export function expectedDefense(team: TeamSnapshot, c: PreviewContent): DefensePreview {
  const rng = createRng(1n, 'plan-preview-defense');
  const coverages = new Map<string, number>();
  let blitz = 0;
  let total = 0;
  const third = { blitz: 0, n: 0 };
  for (const s of PREVIEW_SITUATIONS) {
    const state = stateOf(c.rules, s);
    for (const m of PERSONNEL_MIX) {
      const n = Math.round((s.share * PER_SHARE * m.share) / 100);
      for (let i = 0; i < n; i++) {
        const { call } = callDefense({
          state,
          team,
          visible: { personnel: m.personnel, formation: m.formation },
          content: c.pack,
          balance: c.balance,
          rng,
          memory: emptyDefenseMemory(),
        });
        total++;
        coverages.set(call.coverage, (coverages.get(call.coverage) ?? 0) + 1);
        const b = call.blitz !== undefined;
        if (b) blitz++;
        if (s.down === 3) {
          third.n++;
          if (b) third.blitz++;
        }
      }
    }
  }
  return {
    coverages: ranked(coverages, total).map(([coverage, p]) => ({ coverage, pct: p })),
    blitzPct: pct(blitz, total),
    blitzThirdPct: pct(third.blitz, third.n),
  };
}
