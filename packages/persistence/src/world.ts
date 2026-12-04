/**
 * The league in the save (T3-02): writing a new game (league, conferences, divisions, clubs,
 * season, meta, players with attributes, fit and abilities, depth charts, game plans, chemistry)
 * and reading a club back as the engine's TeamSnapshot. Engine player ids are `P<player_id>`.
 * Coach ratings come from the content until the staff table (Phase 4).
 * @see docs/08_data_model.md §3–4, §8; docs/02_gdd.md §4.2
 */
import { conferenceOf, divisionIds, type League, type LoadedContent } from '@etoile/content';
import {
  appearanceOf,
  autoPlan,
  DEFENSE_POSITIONS,
  injuryFactor,
  injWithFactor,
  jerseyNumbers,
  ovr,
  type PlayerProfile,
} from '@etoile/core';
import {
  ATTR_CODES,
  ENGINE_VERSION,
  INHERITED,
  pairKey,
  type DefensePlan,
  type OffensePlan,
  type PlayerSnapshot,
  type Position,
  type Slot,
  type TeamSnapshot,
  type PlaybookEntry,
} from '@etoile/engine';
import type { SqlExecutor, SqlRow, SqlStatement, SqlValue } from './index.ts';
import { SCHEMA_VERSION } from './migrate.ts';
import { loadPlans } from './practice.ts';

/** The engine id of a saved player. */
export const playerKey = (id: number): string => `P${id}`;

/** The saved player id of an engine id `P<n>`. */
export function playerIdOf(key: string): number {
  const m = /^P(\d+)$/.exec(key);
  if (!m) throw new Error(`not a saved player id: ${key}`);
  return Number(m[1]);
}

/** A generated club roster with its players' profiles (core `leagueRosterWithProfiles`). */
export interface GeneratedRoster {
  readonly team: TeamSnapshot;
  readonly profiles: ReadonlyMap<string, PlayerProfile>;
}

export interface NewGameInput {
  readonly content: LoadedContent;
  /** The league to write (default the content's; a new game renames the user's club, T3-03). */
  readonly league?: League;
  /** The first season's year. */
  readonly year: number;
  readonly masterSeed: bigint;
  /** The user's club (its league id, e.g. LVE). */
  readonly userTeam: string;
  readonly difficulty: string;
  /** Every club's roster by club id. */
  readonly rosters: ReadonlyMap<string, GeneratedRoster>;
  /** ISO time of creation (the caller's clock: the save, not the engine). */
  readonly now: string;
  readonly settings?: Readonly<Record<string, unknown>>;
  /** The first regular season's games (T3-04), by club id. */
  readonly schedule?: readonly ScheduledMatch[];
}

/** A regular-season game to write (`matches`, status SCHEDULED). */
export interface ScheduledMatch {
  readonly week: number;
  readonly home: string;
  readonly away: string;
  /** The game's seed (docs/03 §1: from the master seed, week and clubs). */
  readonly seed: bigint;
}

/** The game plan as saved (`gameplans.plan_json`). */
export interface SavedPlan {
  readonly plan?: OffensePlan;
  readonly defensePlan?: DefensePlan;
  readonly rotation?: TeamSnapshot['rotation'];
}

const OL = new Set<Position>(['OT', 'OG', 'C']);
const RECEIVERS = new Set<Position>(['RB', 'FB', 'WR', 'TE']);
const LB = new Set<Position>(['OLB', 'ILB']);

/** The kind of a chemistry pair (docs/08 §4 `chemistry.kind`). */
export function chemistryKind(a: Position, b: Position): string {
  if ((a === 'QB' && RECEIVERS.has(b)) || (b === 'QB' && RECEIVERS.has(a))) return 'PASS';
  if (OL.has(a) && OL.has(b)) return 'OL';
  if (LB.has(a) && LB.has(b)) return 'LB';
  if ((a === 'CB' && b === 'S') || (a === 'S' && b === 'CB')) return 'DB';
  return 'OTHER';
}

/** The statements of a new game, in insert order. @see docs/02 §4.2 */
export function newGameStatements(input: NewGameInput): SqlStatement[] {
  const c = input.content;
  const L = input.league ?? c.league;
  const out: SqlStatement[] = [];
  const add = (sql: string, params: readonly SqlValue[]) => out.push({ sql, params });
  add('INSERT INTO leagues (league_id, name, short_name, founded_year) VALUES (1, ?, ?, ?)', [
    L.name,
    'EL',
    input.year - 10,
  ]);
  const confId = new Map<string, number>();
  L.conferences.forEach((conf, i) => {
    confId.set(conf.id, i + 1);
    add('INSERT INTO conferences (conference_id, league_id, code, name) VALUES (?, 1, ?, ?)', [
      i + 1,
      conf.id,
      conf.name,
    ]);
  });
  const divId = new Map<string, number>();
  divisionIds(L).forEach((d, i) => {
    divId.set(d, i + 1);
    const name = L.conferences.flatMap((x) => x.divisions).find((x) => x.id === d)!.name;
    add('INSERT INTO divisions (division_id, conference_id, code, name) VALUES (?, ?, ?, ?)', [
      i + 1,
      confId.get(conferenceOf(L, d))!,
      d,
      name,
    ]);
  });
  const teamId = new Map<string, number>();
  L.teams.forEach((t, i) => {
    teamId.set(t.id, i + 1);
    add(
      `INSERT INTO teams (team_id, league_id, division_id, city, nickname, abbr, color_primary,
        color_secondary, color_accent, is_main, is_user, personality)
       VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        i + 1,
        divId.get(t.division)!,
        t.city,
        t.nickname,
        t.id,
        t.colors.primary,
        t.colors.secondary,
        t.colors.accent ?? null,
        t.main ? 1 : 0,
        t.id === input.userTeam ? 1 : 0,
        t.personality,
      ],
    );
  });
  if (!teamId.has(input.userTeam)) throw new Error(`unknown user team ${input.userTeam}`);
  add('INSERT INTO seasons (season_id, league_id, year) VALUES (1, 1, ?)', [input.year]);
  for (const g of input.schedule ?? []) {
    const [h, a] = [teamId.get(g.home), teamId.get(g.away)];
    if (h === undefined || a === undefined) throw new Error(`unknown club in ${g.home}–${g.away}`);
    add(
      `INSERT INTO matches (season_id, turn_code, kind, home_team_id, away_team_id, status, seed)
       VALUES (1, ?, 'REGULAR', ?, ?, 'SCHEDULED', ?)`,
      [`W${g.week}`, h, a, g.seed.toString()],
    );
  }
  add(
    `INSERT INTO save_meta (id, schema_version, content_version, engine_version, balance_version,
      master_seed, user_team_id, current_season_id, turn_index, turn_code, turn_stage, difficulty,
      settings_json, created_at, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, 1, 6, 'O7', 'PREP', ?, ?, ?, ?)`,
    [
      SCHEMA_VERSION,
      L.version,
      ENGINE_VERSION,
      c.balance.version,
      input.masterSeed.toString(),
      teamId.get(input.userTeam)!,
      input.difficulty,
      JSON.stringify(input.settings ?? {}),
      input.now,
      input.now,
    ],
  );

  let next = 1;
  for (const t of L.teams) {
    const roster = input.rosters.get(t.id);
    if (!roster) throw new Error(`no roster for ${t.id}`);
    const tid = teamId.get(t.id)!;
    const key = new Map<string, number>();
    const jersey = jerseyNumbers(roster.team.players);
    for (const p of roster.team.players) {
      const pid = next++;
      key.set(p.id, pid);
      const prof = roster.profiles.get(p.id);
      if (!prof) throw new Error(`no profile for ${p.id}`);
      for (const x of newPlayerStatements(
        {
          playerId: pid,
          player: p,
          profile: prof,
          year: input.year,
          status: 'ACTIVE',
          teamId: tid,
          jersey: jersey.get(p.id)!,
          seasonId: 1,
          turnIndex: 6,
        },
        c,
      ))
        add(x.sql, x.params ?? []);
    }
    for (const [slot, ids] of Object.entries(roster.team.depth).sort(([a], [b]) =>
      a < b ? -1 : 1,
    ))
      (ids ?? []).forEach((id, i) => {
        const pid = key.get(id);
        if (pid !== undefined)
          add('INSERT INTO depth_charts (team_id, slot, depth, player_id) VALUES (?, ?, ?, ?)', [
            tid,
            slot,
            i + 1,
            pid,
          ]);
      });
    const plan: SavedPlan = {
      ...(roster.team.plan ? { plan: roster.team.plan } : {}),
      ...(roster.team.defensePlan ? { defensePlan: roster.team.defensePlan } : {}),
      ...(roster.team.rotation ? { rotation: roster.team.rotation } : {}),
    };
    add(
      'INSERT INTO gameplans (team_id, match_id, opponent_team_id, plan_json, updated_turn_index) VALUES (?, NULL, NULL, ?, 6)',
      [tid, JSON.stringify(plan)],
    );
    const byId = new Map(roster.team.players.map((p) => [p.id, p]));
    for (const [pair, value] of Object.entries(roster.team.chemistry ?? {}).sort(([a], [b]) =>
      a < b ? -1 : 1,
    )) {
      const [a, b] = pair.split('|') as [string, string];
      const [pa, pb] = [key.get(a), key.get(b)];
      if (pa === undefined || pb === undefined) continue;
      add(
        `INSERT INTO chemistry (player_a_id, player_b_id, kind, value, updated_turn_index)
         VALUES (?, ?, ?, ?, 6)`,
        [
          Math.min(pa, pb),
          Math.max(pa, pb),
          chemistryKind(byId.get(a)!.position, byId.get(b)!.position),
          value,
        ],
      );
    }
  }
  return out;
}

/** Writes a new game into an empty, migrated save (one transaction). */
export async function writeNewGame(db: SqlExecutor, input: NewGameInput): Promise<void> {
  await db.execBatch(newGameStatements(input));
}

/** A club of the save as the engine's TeamSnapshot (its id is the club's league id). */
/**
 * The rows `loadTeam` reads, for every club at once, by `team_id` (T7-02): a week's games load
 * all 32 clubs, and one query a table is much less than 32 (in the app each is a round trip).
 * Each club's rows come in the order of `loadTeam`'s own queries. Good until the next write.
 */
export interface LeagueRows {
  readonly hurt: ReadonlyMap<number, readonly SqlRow[]>;
  readonly players: ReadonlyMap<number, readonly SqlRow[]>;
  readonly fit: ReadonlyMap<number, readonly SqlRow[]>;
  readonly abilities: ReadonlyMap<number, readonly SqlRow[]>;
  readonly depth: ReadonlyMap<number, readonly SqlRow[]>;
  readonly chemistry: ReadonlyMap<number, readonly SqlRow[]>;
  readonly playbook: ReadonlyMap<number, readonly SqlRow[]>;
}

const byTeam = (rows: readonly SqlRow[]): Map<number, SqlRow[]> => {
  const m = new Map<number, SqlRow[]>();
  for (const r of rows) {
    if (r['team_id'] === null) continue;
    const t = Number(r['team_id']);
    let l = m.get(t);
    if (!l) m.set(t, (l = []));
    l.push(r);
  }
  return m;
};

/** @see LeagueRows */
export async function loadLeagueRows(db: SqlExecutor): Promise<LeagueRows> {
  return {
    hurt: byTeam(
      await db.query(
        `SELECT DISTINCT p.team_id, i.player_id FROM injuries i JOIN players p USING (player_id), save_meta m
          WHERE m.id = 1 AND i.resolved = 0 AND i.return_turn_index > m.turn_index`,
      ),
    ),
    players: byTeam(
      await db.query(
        `SELECT p.team_id, p.player_id, p.first_name, p.last_name, p.position, p.condition, p.season_fatigue, a.*
           FROM players p JOIN player_attributes a USING (player_id)
          WHERE p.status = 'ACTIVE' ORDER BY p.player_id`,
      ),
    ),
    fit: byTeam(
      await db.query(
        `SELECT p.team_id, f.player_id, f.position, f.proficiency FROM player_position_fit f
           JOIN players p USING (player_id) WHERE p.team_id IS NOT NULL ORDER BY f.player_id, f.position`,
      ),
    ),
    abilities: byTeam(
      await db.query(
        `SELECT p.team_id, b.player_id, b.ability_id, b.inherited FROM player_abilities b
           JOIN players p USING (player_id) WHERE p.team_id IS NOT NULL ORDER BY b.player_id, b.slot`,
      ),
    ),
    depth: byTeam(
      await db.query(
        'SELECT team_id, slot, player_id FROM depth_charts ORDER BY team_id, slot, depth',
      ),
    ),
    chemistry: byTeam(
      await db.query(
        `SELECT p.team_id, c.player_a_id, c.player_b_id, c.value FROM chemistry c
           JOIN players p ON p.player_id = c.player_a_id WHERE p.team_id IS NOT NULL
          ORDER BY c.player_a_id, c.player_b_id`,
      ),
    ),
    playbook: byTeam(
      await db.query(
        'SELECT team_id, side, play_id, enabled, weight FROM team_playbooks ORDER BY team_id, side, play_id',
      ),
    ),
  };
}

export async function loadTeam(
  db: SqlExecutor,
  abbr: string,
  content: LoadedContent,
  /**
   * The plan saved for this opponent is used when there is one (docs/06 §4.6, T3-08b).
   * `available`: without the injured players (a game's lineup, T4-02).
   * `league`: the rows already read for every club (`loadLeagueRows`, the same snapshot).
   */
  options: {
    readonly opponent?: string;
    readonly available?: boolean;
    readonly league?: LeagueRows;
  } = {},
): Promise<TeamSnapshot> {
  const [team] = await db.query('SELECT team_id FROM teams WHERE abbr = ?', [abbr]);
  if (!team) throw new Error(`no club ${abbr} in the save`);
  const tid = Number(team['team_id']);
  const league = options.league;
  const out = options.available
    ? new Set(
        (league
          ? (league.hurt.get(tid) ?? [])
          : await db.query(
              `SELECT DISTINCT i.player_id FROM injuries i JOIN players p USING (player_id), save_meta m
                WHERE m.id = 1 AND p.team_id = ? AND i.resolved = 0
                  AND i.return_turn_index > m.turn_index`,
              [tid],
            )
        ).map((r) => Number(r['player_id'])),
      )
    : new Set<number>();
  const rows = (
    league
      ? (league.players.get(tid) ?? [])
      : await db.query(
          `SELECT p.player_id, p.first_name, p.last_name, p.position, p.condition, p.season_fatigue, a.*
             FROM players p JOIN player_attributes a USING (player_id)
            WHERE p.team_id = ? AND p.status = 'ACTIVE' ORDER BY p.player_id`,
          [tid],
        )
  ).filter((r) => !out.has(Number(r['player_id'])));
  const fit = league
    ? (league.fit.get(tid) ?? [])
    : await db.query(
        `SELECT f.player_id, f.position, f.proficiency FROM player_position_fit f
           JOIN players p USING (player_id) WHERE p.team_id = ? ORDER BY f.player_id, f.position`,
        [tid],
      );
  const abilities = league
    ? (league.abilities.get(tid) ?? [])
    : await db.query(
        `SELECT b.player_id, b.ability_id, b.inherited FROM player_abilities b
           JOIN players p USING (player_id) WHERE p.team_id = ? ORDER BY b.player_id, b.slot`,
        [tid],
      );
  const fitOf = new Map<number, Partial<Record<Position, number>>>();
  for (const r of fit) {
    const id = Number(r['player_id']);
    fitOf.set(id, { ...fitOf.get(id), [String(r['position'])]: Number(r['proficiency']) });
  }
  const abOf = new Map<number, string[]>();
  for (const r of abilities) {
    const id = Number(r['player_id']);
    // A coach's teaching is held as `ID~`: the engine scales its effects (docs/04 §12 ⑦, T5-09).
    const ability = `${String(r['ability_id'])}${Number(r['inherited'] ?? 0) === 1 ? INHERITED : ''}`;
    abOf.set(id, [...(abOf.get(id) ?? []), ability]);
  }
  // Game day (T4-04): the week's practice. OPPONENT focus gives the defense PRC; season fatigue
  // and the intensity scale the injury chance through INJ (docs/02 §6.5, §9.6).
  const dev = content.development;
  let gameDay: ((p: Position, fatigue: number, attrs: Record<string, number>) => void) | undefined;
  if (options.available) {
    const stored = (await loadPlans(db)).get(tid);
    const mean =
      rows.reduce((t, r) => t + Number(r['season_fatigue']), 0) / Math.max(1, rows.length);
    const plan = stored && !stored.auto ? stored : autoPlan(mean, dev);
    const I = content.balance.injury;
    gameDay = (pos, fatigue, attrs) => {
      if (plan.focus === 'OPPONENT' && DEFENSE_POSITIONS.has(pos))
        attrs['PRC'] = Math.min(99, attrs['PRC']! + dev.practice.opponentPrc);
      const f = injuryFactor(fatigue, plan.intensity, dev);
      if (f !== 1) attrs['INJ'] = injWithFactor(attrs['INJ']!, f, I.injBase, I.injDiv);
    };
  }
  const players: PlayerSnapshot[] = rows.map((r) => {
    const id = Number(r['player_id']);
    const attrs = Object.fromEntries(ATTR_CODES.map((a) => [a, Number(r[a])])) as Record<
      string,
      number
    >;
    gameDay?.(String(r['position']) as Position, Number(r['season_fatigue']), attrs);
    return {
      id: playerKey(id),
      name: `${String(r['first_name'])} ${String(r['last_name'])}`,
      position: String(r['position']) as Position,
      attrs: attrs as PlayerSnapshot['attrs'],
      condition: String(r['condition']) as PlayerSnapshot['condition'],
      fit: fitOf.get(id) ?? {},
      abilities: abOf.get(id) ?? [],
    };
  });
  const depthRows = league
    ? (league.depth.get(tid) ?? [])
    : await db.query(
        'SELECT slot, player_id FROM depth_charts WHERE team_id = ? ORDER BY slot, depth',
        [tid],
      );
  const depth: Partial<Record<Slot, string[]>> = {};
  for (const r of depthRows) {
    // A slot whose players are all hurt stays (empty): the engine fills it by fit (§11.8).
    const list = (depth[String(r['slot']) as Slot] ??= []);
    if (!out.has(Number(r['player_id']))) list.push(playerKey(Number(r['player_id'])));
  }
  const plan = (await loadPlan(db, abbr, options.opponent)).plan;
  const chemRows = league
    ? (league.chemistry.get(tid) ?? [])
    : await db.query(
        `SELECT c.player_a_id, c.player_b_id, c.value FROM chemistry c
           JOIN players p ON p.player_id = c.player_a_id WHERE p.team_id = ?
          ORDER BY c.player_a_id, c.player_b_id`,
        [tid],
      );
  const chemistry: Record<string, number> = {};
  for (const r of chemRows)
    chemistry[pairKey(playerKey(Number(r['player_a_id'])), playerKey(Number(r['player_b_id'])))] =
      Number(r['value']);
  // The GM's playbook (T3-07): rows only for the plays the user has set.
  const pbRows = league
    ? (league.playbook.get(tid) ?? [])
    : await db.query(
        'SELECT side, play_id, enabled, weight FROM team_playbooks WHERE team_id = ? ORDER BY side, play_id',
        [tid],
      );
  const playbook: {
    offense: Record<string, PlaybookEntry>;
    defense: Record<string, PlaybookEntry>;
  } = {
    offense: {},
    defense: {},
  };
  for (const r of pbRows) {
    const side = r['side'] === 'DEFENSE' ? 'defense' : 'offense';
    playbook[side][String(r['play_id'])] = {
      enabled: Number(r['enabled']) === 1,
      weight: Number(r['weight']),
    };
  }
  const coach = content.league.teams.find((t) => t.id === abbr)?.coach ?? 50;
  return {
    id: abbr,
    players,
    depth,
    coach: {
      offPlaycalling: coach,
      defPlaycalling: coach,
      adaptability: coach,
      gameManagement: coach,
      discipline: coach,
    },
    ...(plan.plan ? { plan: plan.plan } : {}),
    ...(plan.defensePlan ? { defensePlan: plan.defensePlan } : {}),
    ...(plan.rotation ? { rotation: plan.rotation } : {}),
    ...(chemRows.length ? { chemistry } : {}),
    ...(pbRows.length ? { playbook } : {}),
  };
}

/** What a save slot shows (docs/06 §4.17): the user's club, season, turn, last write. */
export interface SaveSummary {
  readonly team: string;
  readonly abbr: string;
  readonly year: number;
  readonly turnCode: string;
  readonly difficulty: string;
  readonly updatedAt: string;
  /** The master seed (decimal, docs/03 §1). */
  readonly masterSeed: string;
}

/** The summary of the open save (null: no game in it). @see docs/06 §4.17 */
export async function saveSummary(db: SqlExecutor): Promise<SaveSummary | null> {
  const [r] = await db.query(
    `SELECT t.city || ' ' || t.nickname AS team, t.abbr, s.year, m.turn_code, m.difficulty, m.updated_at,
            m.master_seed
       FROM save_meta m JOIN teams t ON t.team_id = m.user_team_id
       JOIN seasons s ON s.season_id = m.current_season_id`,
  );
  if (!r) return null;
  return {
    team: String(r['team']),
    abbr: String(r['abbr']),
    year: Number(r['year']),
    turnCode: String(r['turn_code']),
    difficulty: String(r['difficulty']),
    updatedAt: String(r['updated_at']),
    masterSeed: String(r['master_seed']),
  };
}

/** Marks the save as written now (before a manual or automatic save). */
export async function touchSave(db: SqlExecutor, now: string): Promise<void> {
  await db.execBatch([{ sql: 'UPDATE save_meta SET updated_at = ? WHERE id = 1', params: [now] }]);
}

/**
 * A club's game plan (docs/06 §4.6, T3-08b): the one saved for `opponent` if there is one, else
 * the club's standing plan (`gameplans` rows without a match; the standing one has no opponent).
 */
export async function loadPlan(
  db: SqlExecutor,
  abbr: string,
  opponent?: string,
): Promise<{ readonly plan: SavedPlan; readonly forOpponent: boolean }> {
  const [team] = await db.query('SELECT team_id FROM teams WHERE abbr = ?', [abbr]);
  if (!team) throw new Error(`no club ${abbr} in the save`);
  const tid = Number(team['team_id']);
  if (opponent !== undefined) {
    const [row] = await db.query(
      `SELECT g.plan_json FROM gameplans g JOIN teams o ON o.team_id = g.opponent_team_id
        WHERE g.team_id = ? AND g.match_id IS NULL AND o.abbr = ?
        ORDER BY g.gameplan_id DESC LIMIT 1`,
      [tid, opponent],
    );
    if (row) return { plan: JSON.parse(String(row['plan_json'])) as SavedPlan, forOpponent: true };
  }
  const [row] = await db.query(
    `SELECT plan_json FROM gameplans
      WHERE team_id = ? AND match_id IS NULL AND opponent_team_id IS NULL
      ORDER BY gameplan_id DESC LIMIT 1`,
    [tid],
  );
  return {
    plan: row ? (JSON.parse(String(row['plan_json'])) as SavedPlan) : {},
    forOpponent: false,
  };
}

/**
 * The rows of a new player: players, appearance, attributes with the OVR, position fit, abilities
 * (T3-02; the draft class of T4-08 uses it too). @see docs/08 §4
 */
export function newPlayerStatements(
  n: {
    readonly playerId: number;
    readonly player: PlayerSnapshot;
    readonly profile: PlayerProfile;
    /** The season's year (the birth year is year − age). */
    readonly year: number;
    readonly status: string;
    readonly teamId: number | null;
    readonly jersey: number | null;
    readonly seasonId: number;
    readonly turnIndex: number;
  },
  c: Pick<LoadedContent, 'ratings' | 'abilities'>,
): SqlStatement[] {
  const { playerId: pid, player: p, profile: prof } = n;
  const out: SqlStatement[] = [];
  const add = (sql: string, params: readonly SqlValue[]) => out.push({ sql, params: [...params] });
  add(
    `INSERT INTO players (player_id, first_name, last_name, birth_year, region, native_lang,
      height_cm, weight_kg, handedness, position, archetype, status, team_id, growth_type,
      potential_grade, personality, condition, created_season_id, portrait_seed, jersey_no)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      pid,
      prof.firstName,
      prof.lastName,
      n.year - prof.age,
      prof.region,
      prof.nativeLang,
      prof.heightCm,
      prof.weightKg,
      prof.handedness,
      p.position,
      prof.archetype,
      n.status,
      n.teamId,
      prof.growthType,
      prof.potential,
      prof.personality,
      p.condition,
      n.seasonId,
      prof.portraitSeed,
      n.jersey,
    ],
  );
  const look = appearanceOf({
    portraitSeed: prof.portraitSeed,
    region: prof.region,
    position: p.position,
    heightCm: prof.heightCm,
    weightKg: prof.weightKg,
  });
  add(
    `INSERT INTO player_appearance (player_id, hair_color, hair_style, hair_length, eye_color,
      skin_tone, build, features_json, updated_turn_index) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      pid,
      look.hairColor,
      look.hairStyle,
      look.hairLength,
      look.eyeColor,
      look.skinTone,
      look.build,
      JSON.stringify(look.features),
      n.turnIndex,
    ],
  );
  add(
    `INSERT INTO player_attributes (player_id, ${ATTR_CODES.join(', ')}, ovr, updated_turn_index)
     VALUES (?, ${ATTR_CODES.map(() => '?').join(', ')}, ?, ?)`,
    [pid, ...ATTR_CODES.map((a) => p.attrs[a]), ovr(p, c.ratings), n.turnIndex],
  );
  for (const [pos, v] of Object.entries(p.fit).sort(([a], [b]) => (a < b ? -1 : 1)))
    add('INSERT INTO player_position_fit (player_id, position, proficiency) VALUES (?, ?, ?)', [
      pid,
      pos,
      v!,
    ]);
  let pos = 1;
  let neg = 101;
  for (const ab of p.abilities) {
    const red = c.abilities.find((x) => x.id === ab)?.category === 'NEGATIVE';
    add(
      `INSERT INTO player_abilities (player_id, ability_id, slot, acquired_season_id, acquired_via)
       VALUES (?, ?, ?, ?, 'INITIAL')`,
      [pid, ab, red ? neg++ : pos++, n.seasonId],
    );
  }
  return out;
}
