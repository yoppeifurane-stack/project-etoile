/**
 * Individual and team statistics of a match, computed from its play records.
 * @see docs/03_football_engine.md §13.4
 */
import type { PlayRecord } from '../match/types.ts';
import type { TeamSide } from '../state/game-state.ts';
import type { PlayerId } from '../team/types.ts';

export interface PlayerStats {
  passing: {
    att: number;
    comp: number;
    yards: number;
    td: number;
    int: number;
    sacked: number;
    rating: number;
  };
  rushing: {
    att: number;
    yards: number;
    td: number;
    fumblesLost: number;
    brokenTackles: number;
    long: number;
  };
  receiving: {
    targets: number;
    rec: number;
    yards: number;
    yac: number;
    td: number;
    drops: number;
  };
  defense: {
    tackles: number;
    tfl: number;
    sacks: number;
    qbHits: number;
    int: number;
    pd: number;
    ff: number;
  };
  kicking: {
    fgAtt: number;
    fgMade: number;
    /** By distance: < 30, 30–39, 40–49, 50+ as [attempts, made]. */
    fgByDistance: [number, number][];
    patAtt: number;
    patMade: number;
  };
  punting: { punts: number; gross: number; net: number };
  returns: { kr: number; krYards: number; pr: number; prYards: number };
}

export interface TeamStats {
  points: number;
  /** Net: passing − sack yards + rushing. */
  totalYards: number;
  /** Gross passing yards (completions). */
  passYards: number;
  sackYards: number;
  rushYards: number;
  firstDowns: number;
  thirdDown: { att: number; conv: number };
  /** Drives with a snap inside the opponent's 20, and those ending in a touchdown. */
  redZone: { trips: number; td: number };
  possessionSeconds: number;
  /** Accepted penalties against the team. */
  penalties: number;
  turnovers: number;
}

export interface BoxScore {
  readonly teams: Record<TeamSide, TeamStats>;
  readonly players: Record<PlayerId, PlayerStats>;
}

function emptyPlayer(): PlayerStats {
  return {
    passing: { att: 0, comp: 0, yards: 0, td: 0, int: 0, sacked: 0, rating: 0 },
    rushing: { att: 0, yards: 0, td: 0, fumblesLost: 0, brokenTackles: 0, long: 0 },
    receiving: { targets: 0, rec: 0, yards: 0, yac: 0, td: 0, drops: 0 },
    defense: { tackles: 0, tfl: 0, sacks: 0, qbHits: 0, int: 0, pd: 0, ff: 0 },
    kicking: {
      fgAtt: 0,
      fgMade: 0,
      fgByDistance: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ],
      patAtt: 0,
      patMade: 0,
    },
    punting: { punts: 0, gross: 0, net: 0 },
    returns: { kr: 0, krYards: 0, pr: 0, prYards: 0 },
  };
}

function emptyTeam(): TeamStats {
  return {
    points: 0,
    totalYards: 0,
    passYards: 0,
    sackYards: 0,
    rushYards: 0,
    firstDowns: 0,
    thirdDown: { att: 0, conv: 0 },
    redZone: { trips: 0, td: 0 },
    possessionSeconds: 0,
    penalties: 0,
    turnovers: 0,
  };
}

const clamp = (x: number) => Math.min(2.375, Math.max(0, x));

/** NFL passer rating (0 – 158.3). */
export function passerRating(p: {
  att: number;
  comp: number;
  yards: number;
  td: number;
  int: number;
}): number {
  if (p.att === 0) return 0;
  const a = clamp((p.comp / p.att - 0.3) * 5);
  const b = clamp((p.yards / p.att - 3) * 0.25);
  const c = clamp((p.td / p.att) * 20);
  const d = clamp(2.375 - (p.int / p.att) * 25);
  return ((a + b + c + d) / 6) * 100;
}

const other = (s: TeamSide): TeamSide => (s === 'HOME' ? 'AWAY' : 'HOME');

/** The statistics of a match from its plays (in order). @see docs/03 §13.4 */
export function boxScore(plays: readonly PlayRecord[]): BoxScore {
  const teams = { HOME: emptyTeam(), AWAY: emptyTeam() };
  const players: Record<PlayerId, PlayerStats> = {};
  const P = (id: PlayerId) => (players[id] ??= emptyPlayer());
  const redZoneDrives = new Map<string, boolean>(); // drive key → scored a touchdown

  plays.forEach((p, i) => {
    const r = p.result;
    const t = r.type;
    const off = teams[p.offense];
    const who = p.players;
    if (r.points && r.scoringTeam) teams[r.scoringTeam].points += r.points;
    const offenseTd = r.score === 'TOUCHDOWN' && r.scoringTeam === p.offense;
    const scrimmage = p.kind === 'RUN' || p.kind === 'PASS';

    // Time of possession: from this snap to the next one in the same period.
    const next = plays[i + 1];
    const elapsed = next && next.period === p.period ? p.clock - next.clock : p.clock;
    const kick = p.kind === 'KICKOFF' || p.kind === 'ONSIDE_KICK' || p.kind === 'FREE_KICK';
    teams[kick ? other(p.offense) : p.offense].possessionSeconds += Math.max(0, elapsed);

    if (r.firstDown) off.firstDowns++;
    if (p.down === 3 && scrimmage && !t.startsWith('PENALTY')) {
      off.thirdDown.att++;
      if (r.firstDown || offenseTd) off.thirdDown.conv++;
    }
    if (scrimmage && p.ballOn >= 80) {
      const key = `${p.offense}-${p.drive}`;
      redZoneDrives.set(key, (redZoneDrives.get(key) ?? false) || offenseTd);
    } else if (offenseTd) {
      const key = `${p.offense}-${p.drive}`;
      if (redZoneDrives.has(key)) redZoneDrives.set(key, true);
    }
    for (const f of r.penalties ?? [])
      if (f.accepted) teams[f.by === 'OFFENSE' ? p.offense : other(p.offense)].penalties++;
    if (r.turnover === 'INTERCEPTION' || r.turnover === 'FUMBLE') off.turnovers++;

    // Passing and receiving.
    if (t === 'COMPLETE' || t === 'INCOMPLETE' || t === 'INTERCEPTION') {
      if (who.passer) {
        const s = P(who.passer).passing;
        s.att++;
        if (t === 'COMPLETE') {
          s.comp++;
          s.yards += r.yards;
          if (offenseTd) s.td++;
        }
        if (t === 'INTERCEPTION') s.int++;
      }
      if (who.target) {
        const s = P(who.target).receiving;
        s.targets++;
        if (t === 'COMPLETE') {
          s.rec++;
          s.yards += r.yards;
          s.yac += Math.round(r.pass?.yac ?? 0);
          if (offenseTd) s.td++;
        }
        if (r.pass?.catchResult === 'DROP') s.drops++;
      }
      if (t === 'COMPLETE') off.passYards += r.yards;
      if (t === 'INTERCEPTION' && who.interceptor) P(who.interceptor).defense.int++;
      if (r.pass?.catchResult === 'PASS_DEFENSED' && who.defender) P(who.defender).defense.pd++;
    }
    if (t === 'SACK') {
      if (who.passer) P(who.passer).passing.sacked++;
      if (who.pressurer) P(who.pressurer).defense.sacks++;
      off.sackYards += -r.yards;
    }
    if (r.qbHit && who.pressurer) P(who.pressurer).defense.qbHits++;

    // Rushing (designed runs, scrambles, kneel-downs).
    const rush =
      (p.kind === 'RUN' || (p.kind === 'PASS' && (t === 'RUN' || t === 'RUN_LOSS'))) && who.carrier;
    if (rush && !t.startsWith('PENALTY') && who.carrier) {
      const s = P(who.carrier).rushing;
      s.att++;
      s.yards += r.yards;
      s.long = Math.max(s.long, r.yards);
      if (offenseTd) s.td++;
      if (r.turnover === 'FUMBLE') s.fumblesLost++;
      s.brokenTackles += r.run?.brokenTackles ?? 0;
      off.rushYards += r.yards;
    }
    if (p.kind === 'KNEEL' && who.carrier) {
      P(who.carrier).rushing.att++;
      P(who.carrier).rushing.yards += r.yards;
      off.rushYards += r.yards;
    }

    // Tackles, tackles for loss, forced fumbles.
    for (const id of who.tacklers) {
      const d = P(id).defense;
      d.tackles++;
      if (t === 'RUN_LOSS' && p.kind === 'RUN') d.tfl++;
    }
    if (who.forcedFumble) P(who.forcedFumble).defense.ff++;

    // Kicking, punting, returns.
    const k = r.kick;
    if (p.kind === 'FIELD_GOAL' && who.kicker) {
      const s = P(who.kicker).kicking;
      s.fgAtt++;
      if (t === 'FG_GOOD') s.fgMade++;
      const d = k?.distance ?? 0;
      const b = s.fgByDistance[d < 30 ? 0 : d < 40 ? 1 : d < 50 ? 2 : 3]!;
      b[0]++;
      if (t === 'FG_GOOD') b[1]++;
    }
    if (p.kind === 'PAT_KICK' && who.kicker) {
      const s = P(who.kicker).kicking;
      s.patAtt++;
      if (t === 'PAT_GOOD') s.patMade++;
    }
    if (p.kind === 'PUNT' && who.kicker) {
      const s = P(who.kicker).punting;
      s.punts++;
      s.gross += Math.round(k?.gross ?? 0);
      s.net += Math.round(k?.net ?? 0);
    }
    if (who.returner && k?.returnYards !== undefined) {
      const s = P(who.returner).returns;
      if (p.kind === 'PUNT') {
        s.pr++;
        s.prYards += Math.round(k.returnYards);
      } else {
        s.kr++;
        s.krYards += Math.round(k.returnYards);
      }
    }
  });

  for (const [key, td] of redZoneDrives) {
    const side = key.split('-')[0] as TeamSide;
    teams[side].redZone.trips++;
    if (td) teams[side].redZone.td++;
  }
  for (const side of ['HOME', 'AWAY'] as const) {
    const s = teams[side];
    s.totalYards = s.passYards - s.sackYards + s.rushYards;
  }
  for (const s of Object.values(players)) s.passing.rating = passerRating(s.passing);
  return { teams, players };
}
