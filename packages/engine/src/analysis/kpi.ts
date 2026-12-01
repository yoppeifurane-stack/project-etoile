/**
 * League KPIs of many matches next to the target ranges of docs/03 §14.1. Shared by
 * `pnpm calibrate` and `pnpm sensitivity`. The ranges are validation targets, not engine
 * coefficients, so they live here and not in balance.json.
 * @see docs/03_football_engine.md §14.1, docs/05_balance.md §2
 */
import type { MatchResult } from '../match/types.ts';

/** Running totals over matches (per-team KPIs divide by 2 × matches). */
export interface KpiTotals {
  matches: number;
  points: number;
  plays: number;
  att: number;
  comp: number;
  passYds: number;
  sacked: number;
  ints: number;
  rushes: number;
  rushYds: number;
  runs10: number;
  third: number;
  thirdConv: number;
  rzTrips: number;
  rzTd: number;
  fga: number;
  fgm: number;
  pat: number;
  patGood: number;
  punts: number;
  turnovers: number;
  penalties: number;
  injuries: number;
  homeWins: number;
  decided: number;
  overtime: number;
}

export function emptyKpiTotals(): KpiTotals {
  return {
    matches: 0, points: 0, plays: 0, att: 0, comp: 0, passYds: 0, sacked: 0, ints: 0,
    rushes: 0, rushYds: 0, runs10: 0, third: 0, thirdConv: 0, rzTrips: 0, rzTd: 0, fga: 0,
    fgm: 0, pat: 0, patGood: 0, punts: 0, turnovers: 0, penalties: 0, injuries: 0,
    homeWins: 0, decided: 0, overtime: 0,
  }; // prettier-ignore
}

/** Adds one match to the totals. @see docs/03 §14.1 */
export function addMatchKpis(t: KpiTotals, r: MatchResult): void {
  t.matches++;
  t.points += r.finalScore.home + r.finalScore.away;
  t.injuries += r.injuries.length;
  if (r.overtime) t.overtime++;
  if (r.winner !== 'TIE') {
    t.decided++;
    if (r.winner === 'HOME') t.homeWins++;
  }
  for (const side of ['HOME', 'AWAY'] as const) {
    const b = r.box[side];
    const s = r.stats.teams[side];
    t.plays += b.plays;
    t.att += b.passAttempts;
    t.comp += b.completions;
    t.passYds += b.passYards;
    t.sacked += b.sacked;
    t.ints += b.interceptionsThrown;
    t.rushes += b.rushes;
    t.rushYds += b.rushYards;
    t.fga += b.fieldGoalAttempts;
    t.fgm += b.fieldGoalsMade;
    t.punts += b.punts;
    t.turnovers += b.interceptionsThrown + b.fumblesLost;
    t.penalties += b.penalties;
    t.rzTrips += s.redZone.trips;
    t.rzTd += s.redZone.td;
  }
  for (const p of r.plays) {
    if ((p.result.type === 'RUN' || p.result.type === 'RUN_LOSS') && p.result.yards >= 10)
      t.runs10++;
    // As in the box score: snaps wiped out by a foul are not attempts (docs/03 §13.4).
    if (
      p.down === 3 &&
      (p.kind === 'RUN' || p.kind === 'PASS') &&
      !p.result.type.startsWith('PENALTY')
    ) {
      t.third++;
      if (p.result.firstDown || p.result.score === 'TOUCHDOWN') t.thirdConv++;
    }
    if (p.kind === 'PAT_KICK') {
      t.pat++;
      if (p.result.type === 'PAT_GOOD') t.patGood++;
    }
  }
}

export interface KpiTarget {
  readonly id: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  /** Decimal places when shown. */
  readonly digits: number;
  readonly value: (t: KpiTotals) => number;
}

const perTeam = (x: number, t: KpiTotals) => x / (2 * t.matches);
const pct = (a: number, b: number) => (100 * a) / b;

/** The KPIs and target ranges of docs/03 §14.1 (per team per game unless a rate). */
export const KPI_TARGETS: readonly KpiTarget[] = [
  { id: 'points', label: 'points per team', min: 20, max: 24, digits: 1, value: (t) => perTeam(t.points, t) },
  { id: 'plays', label: 'scrimmage plays per team', min: 60, max: 67, digits: 1, value: (t) => perTeam(t.plays, t) },
  { id: 'passAttempts', label: 'pass attempts', min: 32, max: 36, digits: 1, value: (t) => perTeam(t.att, t) },
  { id: 'completionPct', label: 'completion %', min: 62, max: 67, digits: 1, value: (t) => pct(t.comp, t.att) },
  { id: 'yardsPerAttempt', label: 'yards / attempt', min: 6.5, max: 7.4, digits: 2, value: (t) => t.passYds / t.att },
  { id: 'sackPct', label: 'sack % (per dropback)', min: 5.5, max: 8, digits: 1, value: (t) => pct(t.sacked, t.att + t.sacked) },
  { id: 'intPct', label: 'INT % (per attempt)', min: 1.8, max: 2.8, digits: 2, value: (t) => pct(t.ints, t.att) },
  { id: 'rushes', label: 'rushes', min: 25, max: 29, digits: 1, value: (t) => perTeam(t.rushes, t) },
  { id: 'yardsPerCarry', label: 'yards / carry', min: 4.1, max: 4.6, digits: 2, value: (t) => t.rushYds / t.rushes },
  { id: 'runs10Pct', label: 'runs of 10+ yd %', min: 9, max: 13, digits: 1, value: (t) => pct(t.runs10, t.rushes) },
  { id: 'thirdDownPct', label: '3rd down conversion %', min: 37, max: 42, digits: 1, value: (t) => pct(t.thirdConv, t.third) },
  { id: 'redZoneTdPct', label: 'red zone TD %', min: 52, max: 62, digits: 1, value: (t) => pct(t.rzTd, t.rzTrips) },
  { id: 'fgPct', label: 'FG %', min: 82, max: 88, digits: 1, value: (t) => pct(t.fgm, t.fga) },
  { id: 'patPct', label: 'PAT %', min: 93, max: 97, digits: 1, value: (t) => pct(t.patGood, t.pat) },
  { id: 'punts', label: 'punts', min: 3.5, max: 4.8, digits: 2, value: (t) => perTeam(t.punts, t) },
  { id: 'turnovers', label: 'turnovers', min: 1.1, max: 1.6, digits: 2, value: (t) => perTeam(t.turnovers, t) },
  { id: 'penalties', label: 'accepted penalties', min: 4.5, max: 6.5, digits: 2, value: (t) => perTeam(t.penalties, t) },
  { id: 'injuries', label: 'injuries (all severities)', min: 0.7, max: 1.2, digits: 2, value: (t) => perTeam(t.injuries, t) },
  { id: 'homeWinPct', label: 'home win %', min: 53, max: 57, digits: 1, value: (t) => pct(t.homeWins, t.decided) },
  { id: 'overtimePct', label: 'overtime %', min: 4, max: 7, digits: 1, value: (t) => pct(t.overtime, t.matches) },
]; // prettier-ignore

export interface KpiRow {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly digits: number;
  readonly inRange: boolean;
}

/** The KPI table of the totals (NaN when nothing was counted). @see docs/03 §14.1 */
export function kpiRows(t: KpiTotals): KpiRow[] {
  return KPI_TARGETS.map((k) => {
    const value = k.value(t);
    return {
      id: k.id,
      label: k.label,
      value,
      min: k.min,
      max: k.max,
      digits: k.digits,
      inRange: value >= k.min && value <= k.max,
    };
  });
}
