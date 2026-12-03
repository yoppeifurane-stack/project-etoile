/**
 * The match result's analysis (docs/06 §4.9; T3-10): EPA of every play, the drive chart and the
 * reasons the game was won or lost (the play groups with the biggest EPA). Pure: works on the
 * play records.
 * @see docs/06_ui_ux.md §4.9, docs/03_football_engine.md §11.6
 */
import type { BalanceConfig, EpTable, RuleSet } from '@etoile/content';
import { expectedPoints, type PlayRecord, type TeamSide } from '@etoile/engine';

const SNAPS = new Set(['RUN', 'PASS', 'PUNT', 'FIELD_GOAL', 'KNEEL', 'SPIKE']);
const TRIES = new Set(['PAT_KICK', 'TWO_POINT']);
const KICKS = new Set(['KICKOFF', 'ONSIDE_KICK', 'FREE_KICK']);
const other = (s: TeamSide): TeamSide => (s === 'HOME' ? 'AWAY' : 'HOME');

export interface EpaContent {
  readonly balance: BalanceConfig;
  readonly epTable?: EpTable;
}

/** What the state before `p` is worth to `team`, without the score (docs/03 §11.6). */
function worthAt(p: PlayRecord | undefined, team: TeamSide, c: EpaContent): number {
  if (!p) return 0;
  const sign = p.offense === team ? 1 : -1;
  if (SNAPS.has(p.kind))
    return sign * expectedPoints(p.ballOn, p.down, p.distance, c.balance, c.epTable);
  if (TRIES.has(p.kind)) return sign * (c.epTable?.pat ?? c.balance.ep.patValue);
  // A kickoff: the receiving team's expected points.
  if (KICKS.has(p.kind))
    return (
      -sign * (c.epTable?.kickoff ?? expectedPoints(c.balance.ep.kickoffStart, 1, 10, c.balance))
    );
  return 0;
}

/**
 * EPA of each play to its offense: the worth after (score margin + what the next play is worth)
 * minus the worth before. Plays without a down (kicks, tries) get 0.
 * @see docs/03 §11.6
 */
export function playEpa(plays: readonly PlayRecord[], c: EpaContent): number[] {
  return plays.map((p, i) => {
    if (!SNAPS.has(p.kind)) return 0;
    const team = p.offense;
    const before = i === 0 ? { HOME: 0, AWAY: 0 } : plays[i - 1]!.score;
    const marginBefore = before[team] - before[other(team)];
    const marginAfter = p.score[team] - p.score[other(team)];
    const next = plays[i + 1];
    // A half ends: what is left is not worth carrying over.
    const nextWorth = next && next.period === p.period ? worthAt(next, team, c) : 0;
    return marginAfter + nextWorth - (marginBefore + worthAt(p, team, c));
  });
}

export type DriveResult =
  'TD' | 'FG' | 'MISSED_FG' | 'PUNT' | 'TO' | 'DOWNS' | 'SAFETY' | 'END_HALF';

export interface DriveSummary {
  readonly no: number;
  readonly team: TeamSide;
  readonly startBallOn: number;
  readonly endBallOn: number;
  readonly startPeriod: number;
  readonly startClock: number;
  readonly plays: number;
  /** Net yards from the start to the end of the drive. */
  readonly yards: number;
  readonly timeSec: number;
  readonly result: DriveResult;
}

function driveResult(last: PlayRecord): DriveResult {
  const r = last.result;
  if (r.score === 'TOUCHDOWN') return r.scoringTeam === last.offense ? 'TD' : 'TO';
  if (r.score === 'SAFETY') return 'SAFETY';
  if (r.type === 'FG_GOOD') return 'FG';
  if (r.type === 'FG_MISS') return 'MISSED_FG';
  if (r.turnover === 'DOWNS') return 'DOWNS';
  if (r.turnover) return 'TO';
  if (last.kind === 'PUNT') return 'PUNT';
  return 'END_HALF';
}

/** The drives in order (scrimmage plays grouped by offense and drive number). */
export function driveChart(plays: readonly PlayRecord[], rules: RuleSet): DriveSummary[] {
  const Q = rules.game.periodSeconds;
  const elapsed = (p: PlayRecord) => (p.period - 1) * Q + (Q - p.clock);
  const groups: { first: number; last: number; n: number }[] = [];
  const key = (p: PlayRecord) => `${p.offense}:${p.drive}`;
  let current = '';
  plays.forEach((p, i) => {
    if (!SNAPS.has(p.kind)) return;
    if (key(p) !== current) {
      current = key(p);
      groups.push({ first: i, last: i, n: 0 });
    }
    const g = groups.at(-1)!;
    g.last = i;
    g.n++;
  });
  return groups.map((g, k) => {
    const a = plays[g.first]!;
    const z = plays[g.last]!;
    const after = plays[g.last + 1];
    const end = after ? elapsed(after) : rules.game.periods * Q;
    const endBallOn = Math.max(
      0,
      Math.min(
        100,
        z.ballOn +
          (SNAPS.has(z.kind) && (z.kind === 'RUN' || z.kind === 'PASS') ? z.result.yards : 0),
      ),
    );
    return {
      no: k + 1,
      team: a.offense,
      startBallOn: a.ballOn,
      endBallOn,
      startPeriod: a.period,
      startClock: a.clock,
      plays: g.n,
      yards: endBallOn - a.ballOn,
      timeSec: Math.max(0, end - elapsed(a)),
      result: driveResult(z),
    };
  });
}

/** One reason the game went the way it did (docs/06 §4.9: the biggest EPA contributions). */
export interface Reason {
  /** `PLAYS`: an offensive family against a coverage; `TURNOVERS`: giveaways. */
  readonly kind: 'PLAYS' | 'TURNOVERS';
  /** The team whose offense ran the plays. */
  readonly offense: TeamSide;
  readonly family?: string;
  readonly coverage?: string;
  /** Plays and successful plays (a turnover group: the turnovers). */
  readonly plays: number;
  readonly success: number;
  /** EPA to `side` (the team the summary is for): positive helped it. */
  readonly epa: number;
}

/** Fewest plays for a family-against-coverage group. */
export const MIN_REASON_PLAYS = 2;
/** Reasons shown. */
export const MAX_REASONS = 3;

/**
 * The reasons for `side`: groups of plays (the offense's family × the defense's coverage, and
 * each team's turnovers) ranked by the size of their EPA to `side`.
 */
export function reasons(
  plays: readonly PlayRecord[],
  epa: readonly number[],
  side: TeamSide,
  familyOf: (playId: string) => string | undefined,
  successful: (p: PlayRecord) => boolean,
): Reason[] {
  const groups = new Map<
    string,
    { r: Omit<Reason, 'plays' | 'success' | 'epa'>; n: number; ok: number; e: number }
  >();
  const add = (k: string, r: Omit<Reason, 'plays' | 'success' | 'epa'>, ok: boolean, e: number) => {
    const g = groups.get(k) ?? { r, n: 0, ok: 0, e: 0 };
    g.n++;
    if (ok) g.ok++;
    g.e += e;
    groups.set(k, g);
  };
  plays.forEach((p, i) => {
    if ((p.kind !== 'RUN' && p.kind !== 'PASS') || !p.offCall || !p.defCall) return;
    const toSide = p.offense === side ? epa[i]! : -epa[i]!;
    if (p.result.turnover === 'INTERCEPTION' || p.result.turnover === 'FUMBLE') {
      add(`TO:${p.offense}`, { kind: 'TURNOVERS', offense: p.offense }, true, toSide);
      return;
    }
    const family = familyOf(p.offCall.audibled ?? p.offCall.play) ?? '?';
    add(
      `P:${p.offense}:${family}:${p.defCall.coverage}`,
      { kind: 'PLAYS', offense: p.offense, family, coverage: p.defCall.coverage },
      successful(p),
      toSide,
    );
  });
  return [...groups]
    .filter(([, g]) => g.r.kind === 'TURNOVERS' || g.n >= MIN_REASON_PLAYS)
    .map(([, g]) => ({ ...g.r, plays: g.n, success: g.ok, epa: Math.round(g.e * 10) / 10 }))
    .sort((a, b) => Math.abs(b.epa) - Math.abs(a.epa) || b.plays - a.plays)
    .slice(0, MAX_REASONS);
}
