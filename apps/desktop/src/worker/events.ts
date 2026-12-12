/**
 * Events on the stage (docs/02 §11.4, §11.5, §11.8, T6-09): the context of the slot read from the
 * save, a talk or a session (with an event, or the plain one), the events that start on their own
 * as a slot begins, the choice and its effects, and the recollection (no effects).
 * @see docs/02_gdd.md §11.8
 */
import {
  affinityLevel,
  eventDeltas,
  letterDeltas,
  likedEffects,
  pickEvent,
  refuses,
  stageLocation,
  type EventContext,
  type EventPerson,
  type EventPick,
  type EventTrigger,
} from '@etoile/core';
import type { EventDef, EventScene } from '@etoile/content';
import { parseSeed } from '@etoile/engine';
import { clubArt, playerBios, turnState, type SqlExecutor } from '@etoile/persistence';
import type {
  CalendarData,
  ChoiceEffect,
  EventOutcome,
  EventView,
  GameSettings,
  ReplayData,
} from '../ipc/protocol.ts';
import { eventMemorial } from './memorials.ts';
import { content } from './content.ts';
import { delegation } from './delegate.ts';
import { addKnack } from './knacks.ts';
import { eventCostumes } from './costumes.ts';

const pid = (n: unknown) => `P${Number(n)}`;
/** The dating flag keeps the day as YYYYMMDD (T7-17). */
export const datingValue = (date: string) => Number(date.replaceAll('-', ''));
export const datingDay = (v: number) => {
  const s = String(v).padStart(8, '0');
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
};
const num = (id: string) => Number(id.slice(1));

/** The settings of the character layer (docs/02 §14.1; T6-12 makes them changeable). */
export async function eventSettings(db: SqlExecutor): Promise<GameSettings> {
  const d = content().relationship.defaults;
  const rows = await db.query(
    "SELECT key, value FROM game_settings WHERE key IN ('fanService', 'romance', 'display', 'partners')",
  );
  const get = (k: string) => rows.find((y) => y['key'] === k)?.['value'];
  const [meta] = await db.query('SELECT difficulty FROM save_meta WHERE id = 1');
  return {
    fanService: get('fanService') === undefined ? d.fanService : Number(get('fanService')),
    romance: get('romance') === undefined ? d.romance : Number(get('romance')),
    display: get('display') === 'MINIMAL' ? 'MINIMAL' : 'FULL',
    partners: (get('partners') ?? d.partners) === 'ONE' ? 'ONE' : 'MANY',
    difficulty: String(meta?.['difficulty'] ?? 'NORMAL') as GameSettings['difficulty'],
    delegate: await delegation(db),
  };
}

/**
 * A save from before T7-17 (no migration, ADR-013): a confession accepted then becomes dating from its
 * day, once (`game_settings.datingFromLog`).
 * @see docs/02 §11.5
 */
export async function datingFromLog(db: SqlExecutor): Promise<void> {
  const [done] = await db.query("SELECT value FROM game_settings WHERE key = 'datingFromLog'");
  if (done) return;
  const st: { sql: string; params: (string | number)[] }[] = [];
  for (const e of content().events) {
    const accept = e.choices.filter((c) => !c.decline && c.effects.some((x) => x.type === 'DATING')).map((c) => c.id);
    if (accept.length === 0) continue;
    for (const r of await db.query('SELECT cast_json, choice, date FROM event_log WHERE event_id = ? AND refused = 0 ORDER BY log_id', [e.id])) {
      if (!accept.includes(String(r['choice']))) continue;
      const cast = JSON.parse(String(r['cast_json'])) as Record<string, string>;
      for (const x of e.choices.find((c) => c.id === String(r['choice']))!.effects)
        if (x.type === 'DATING' && cast[x.role])
          st.push({ sql: "INSERT OR IGNORE INTO story_flags (scope, flag, value) VALUES (?, 'dating', ?)", params: [cast[x.role]!, datingValue(String(r['date']))] });
    }
  }
  st.push({ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('datingFromLog', '1')", params: [] });
  await db.execBatch(st);
}

/** The people who can be cast: the user's active players and the rivals. */
async function people(db: SqlExecutor, year: number): Promise<EventPerson[]> {
  const defs = new Map(content().characters.map((c) => [c.id, c]));
  const rows = await db.query(
    `SELECT p.player_id, p.position, p.personality, p.birth_year, t.is_user, c.content_key, COALESCE(r.level, 1) AS level, f.value AS dating, l.value AS living
       FROM players p JOIN teams t ON t.team_id = p.team_id
       LEFT JOIN characters c ON c.player_id = p.player_id
       LEFT JOIN relationships r ON r.player_id = p.player_id
       LEFT JOIN story_flags f ON f.scope = 'P' || p.player_id AND f.flag = 'dating'
       LEFT JOIN story_flags l ON l.scope = 'P' || p.player_id AND l.flag = 'living'
      WHERE p.status = 'ACTIVE' AND (t.is_user = 1 OR c.role = 'RIVAL')
      ORDER BY p.player_id`,
  );
  return rows.map((r) => {
    const char = r['content_key'] === null ? undefined : String(r['content_key']);
    const def = char ? defs.get(char) : undefined;
    return {
      playerId: pid(r['player_id']),
      ...(char ? { char } : {}),
      position: String(r['position']),
      personality: String(r['personality']),
      age: year - Number(r['birth_year']),
      level: Number(r['level']),
      ...(def ? { birthday: def.birthday } : {}),
      home: Number(r['is_user']) === 1,
      ...(r['dating'] !== null && r['dating'] !== undefined ? { dating: datingDay(Number(r['dating'])) } : {}),
      ...(r['living'] !== null && r['living'] !== undefined ? { living: datingDay(Number(r['living'])) } : {}),
    };
  });
}

/**
 * The result of the user's most recent match (T6-19, `when.result`). On a game day, only once the
 * day's game is played (watched; else it is played with the week's processing): before, none.
 */
async function lastResult(
  db: SqlExecutor,
  calendar: CalendarData,
  st: { seasonId: number; turnCode: string },
): Promise<'W' | 'L' | 'T' | undefined> {
  if (calendar.kind === 'GAME') {
    const [today] = await db.query(
      `SELECT 1 AS x FROM matches m JOIN teams t ON t.is_user = 1 AND t.team_id IN (m.home_team_id, m.away_team_id)
        WHERE m.season_id = ? AND m.turn_code = ? AND m.status = 'FINAL'`,
      [st.seasonId, st.turnCode],
    );
    if (!today) return undefined;
  }
  const [m] = await db.query(
    `SELECT CASE WHEN m.home_score = m.away_score THEN 'T'
                 WHEN (m.home_team_id = t.team_id) = (m.home_score > m.away_score) THEN 'W' ELSE 'L' END AS r
       FROM matches m JOIN teams t ON t.is_user = 1 AND t.team_id IN (m.home_team_id, m.away_team_id)
      WHERE m.status = 'FINAL' AND m.season_id >= ? ORDER BY m.season_id DESC, m.match_id DESC LIMIT 1`,
    // This season's or the last (T7-02: not every season's games; the club plays each season).
    [st.seasonId - 1],
  );
  return m ? (String(m['r']) as 'W' | 'L' | 'T') : undefined;
}

const ROUND_OF_TURN: Record<string, 'WILD_CARD' | 'DIVISIONAL' | 'CONFERENCE' | 'BOWL'> = { PO1: 'WILD_CARD', PO2: 'DIVISIONAL', PO3: 'CONFERENCE', PO4: 'BOWL' };

/** The playoff round the user's club plays in the turn (T7-23, `when.playoffRound`): none when out. */
export async function playoffRound(db: SqlExecutor, st: { seasonId: number; turnCode: string }) {
  const round = ROUND_OF_TURN[st.turnCode];
  if (!round) return undefined;
  const [m] = await db.query(
    `SELECT 1 AS x FROM matches m JOIN teams t ON t.is_user = 1 AND t.team_id IN (m.home_team_id, m.away_team_id)
      WHERE m.season_id = ? AND m.turn_code = ?`,
    [st.seasonId, st.turnCode],
  );
  return m ? round : undefined;
}

/** The context of the current slot for a trigger. */
export async function eventContext(
  db: SqlExecutor,
  calendar: CalendarData,
  trigger: EventTrigger,
  partner?: string,
  place?: string,
): Promise<EventContext> {
  await datingFromLog(db);
  const st = await turnState(db);
  const seed = parseSeed(st.masterSeed);
  const location =
    place ??
    stageLocation({
      seed,
      date: calendar.date,
      slot: calendar.slot,
      kind: calendar.kind,
      turnCode: calendar.turnCode,
      away: calendar.away,
    });
  const s = await eventSettings(db);
  const flags = new Set(
    (await db.query('SELECT scope, flag FROM story_flags')).map(
      (r) => `${String(r['scope'])}:${String(r['flag'])}`,
    ),
  );
  const seen = new Map(
    (
      await db.query(
        // A locked scene or a letter (T15-03) counts as read: it is not drawn again meanwhile; so does a message (T15-04).
        `SELECT event_id, COUNT(*) AS n, MAX(date) AS last FROM (
           SELECT event_id, date FROM event_log UNION ALL SELECT event_id, date FROM scene_letters UNION ALL SELECT event_id, date FROM learning_messages
         ) GROUP BY event_id`,
      )
    ).map((r) => [String(r['event_id']), { count: Number(r['n']), last: String(r['last']) }]),
  );
  const result = await lastResult(db, calendar, st);
  const round = await playoffRound(db, st);
  return {
    seed,
    ...(result ? { result } : {}),
    ...(round ? { playoffRound: round } : {}),
    date: calendar.date,
    slot: calendar.slot,
    dayKind: calendar.kind,
    phase: calendar.phase,
    location,
    weather: calendar.weather,
    trigger,
    ...(partner ? { partner } : {}),
    settings: s,
    minimal: s.display === 'MINIMAL',
    people: await people(db, st.year),
    flags,
    seen,
  };
}

/** Draws the slot's event for a trigger and keeps it on the stage until its choice. */
export async function drawEvent(
  db: SqlExecutor,
  calendar: CalendarData,
  trigger: EventTrigger,
  partner?: string,
  place?: string,
  /** On a topic of a genre A likes (T15-08): kept with the waiting event. */
  liked = false,
  /** A short talk without topics (T19-04): no chapter, its affinity a size smaller. */
  short = false,
): Promise<EventPick | undefined> {
  const ctx = await eventContext(db, calendar, trigger, partner, place);
  const pick = pickEvent(content().events, short ? { ...ctx, short: true } : ctx, content().relationship);
  // A scene that begins on its own waits locked on the stage (T15-03, ADR-021): it opens with answers.
  if (pick && trigger === 'AUTO')
    await db.execBatch([
      {
        sql: "INSERT INTO scene_letters (event_id, cast_json, place, date, slot, state) VALUES (?, ?, ?, ?, ?, 'LOCKED')",
        params: [pick.event.id, JSON.stringify(pick.cast), place ?? null, calendar.date, calendar.slot],
      },
    ]);
  else if (pick)
    await db.execBatch([
      {
        sql: 'INSERT OR REPLACE INTO pending_event (id, event_id, trigger, cast_json, date, slot, place, liked, short) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)',
        params: [
          pick.event.id,
          trigger,
          JSON.stringify(pick.cast),
          calendar.date,
          calendar.slot,
          place ?? null,
          liked && pick.cast['A'] === partner ? 1 : 0,
          short ? 1 : 0,
        ],
      },
    ]);
  return pick;
}

/** The event waiting on the stage, if any. */
export async function pendingEvent(
  db: SqlExecutor,
): Promise<
  | { event: EventDef; trigger: EventTrigger; cast: Record<string, string>; place?: string; letter: boolean; liked: boolean; short: boolean }
  | undefined
> {
  const [r] = await db.query(
    'SELECT event_id, trigger, cast_json, place, letter, liked, short FROM pending_event WHERE id = 1',
  );
  if (!r) return undefined;
  const event = content().events.find((e) => e.id === String(r['event_id']));
  if (!event) {
    // The content changed under the save: the event is dropped.
    await db.execBatch([{ sql: 'DELETE FROM pending_event WHERE id = 1', params: [] }]);
    return undefined;
  }
  return {
    event,
    trigger: String(r['trigger']) as EventTrigger,
    cast: JSON.parse(String(r['cast_json'])) as Record<string, string>,
    ...(r['place'] !== null && r['place'] !== undefined ? { place: String(r['place']) } : {}),
    letter: Number(r['letter'] ?? 0) === 1,
    liked: Number(r['liked'] ?? 0) === 1,
    short: Number(r['short'] ?? 0) === 1,
  };
}

/** Her 「話が合う」 line (T15-08), one of `relationship.json` `liked.lines` by the day. */
export function likedLine(cast: EventView['cast'], key: string): EventOutcome['reply'][number] {
  const lines = content().relationship.liked.lines;
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { speaker: 'A', name: cast['A']?.name ?? '', text: fill(lines[h % lines.length]!, cast), expression: 'SMILE' };
}

/** The cast as the stage shows them: names (a unique character's nickname) and pictures. */
export async function castView(
  db: SqlExecutor,
  cast: Readonly<Record<string, string>>,
): Promise<EventView['cast']> {
  const defs = new Map(content().characters.map((c) => [c.id, c]));
  const out: Record<string, EventView['cast'][string]> = {};
  const clubs = new Map<
    string,
    { bios: Awaited<ReturnType<typeof playerBios>>; arts: Awaited<ReturnType<typeof clubArt>> }
  >();
  for (const [role, id] of Object.entries(cast).sort()) {
    const [r] = await db.query(
      `SELECT t.abbr, c.content_key FROM players p JOIN teams t ON t.team_id = p.team_id LEFT JOIN characters c ON c.player_id = p.player_id WHERE p.player_id = ?`,
      [num(id)],
    );
    if (!r) continue;
    const abbr = String(r['abbr']);
    if (!clubs.has(abbr))
      clubs.set(abbr, { bios: await playerBios(db, abbr), arts: await clubArt(db, abbr) });
    const c = clubs.get(abbr)!;
    const bio = c.bios.get(id);
    if (!bio) continue;
    const def = r['content_key'] === null ? undefined : defs.get(String(r['content_key']));
    const art = c.arts.get(id);
    out[role] = {
      playerId: id,
      name: def?.nicknameJa ?? bio.firstName,
      portrait: { seed: bio.portraitSeed, appearance: bio.appearance },
      ...(art ? { art } : {}),
      ...(bio.jersey !== undefined ? { jersey: bio.jersey } : {}),
      ...(def ? { key: def.id } : {}),
    };
  }
  return out;
}

/** `{A}`, `{B}` → the cast's names. */
export const fill = (text: string, cast: EventView['cast']) =>
  text.replace(/\{([A-Z])\}/g, (m, r: string) => cast[r]?.name ?? m);

function scenes(list: readonly EventScene[], cast: EventView['cast']): EventView['scenes'] {
  return list.map((s) => ({
    speaker: s.speaker,
    ...(s.speaker !== 'GM' && s.speaker !== 'NARRATION' && cast[s.speaker]
      ? { name: cast[s.speaker]!.name }
      : {}),
    text: fill(s.textJa, cast),
    ...(s.expression ? { expression: s.expression } : {}),
  }));
}

/** The event as the stage plays it. */
export async function eventView(
  db: SqlExecutor,
  e: EventDef,
  castIds: Readonly<Record<string, string>>,
  place?: string,
  /** On a topic of a genre A likes (T15-08): 「話が合う」 first. */
  liked = false,
): Promise<EventView> {
  const cast = await castView(db, castIds);
  const location = place ?? e.scenes.find((x) => x.location)?.location;
  // A unique character in role A brings back a learned word (docs/02 §10.8, §10.12 の5; T6-14 for
  // the learning partner, every event since T15-07).
  const wordLine = Boolean(cast['A']?.key) && e.kind !== 'MESSAGE';
  return {
    ...(wordLine ? { wordLine } : {}),
    ...(location ? { location } : {}),
    id: e.id,
    title: e.titleJa,
    kind: e.kind,
    cast,
    // On a topic of a genre she likes (T15-08): her 「話が合う」 first.
    scenes: liked && cast['A'] ? [likedLine(cast, e.id), ...scenes(e.scenes, cast)] : scenes(e.scenes, cast),
    ...(liked && cast['A'] ? { liked: true } : {}),
    choices: e.choices.map((c) => {
      // The marks of what a choice does (T12-15): the kind and the size, nothing hidden is told.
      const effects = c.effects.flatMap((x): ChoiceEffect[] =>
        x.type === 'AFFINITY' || x.type === 'MORALE' ? [{ type: x.type, size: x.size }] : x.type === 'FLAG' ? [] : [{ type: x.type }],
      );
      return { id: c.id, text: fill(c.textJa, cast), ...(effects.length ? { effects } : {}) };
    }),
    // A character's story: its episode (「第3話」) from the id's number.
    ...(e.kind === 'STORY' && /_(\d+)$/.test(e.id) ? { episode: Number(/_(\d+)$/.exec(e.id)![1]) } : {}),
  };
}

/** Adds affinity points (and the level) for a player. */
export async function addAffinity(db: SqlExecutor, id: string, points: number) {
  const [r] = await db.query('SELECT points, level FROM relationships WHERE player_id = ?', [
    num(id),
  ]);
  const before = r ? Number(r['points']) : 0;
  const from = r ? Number(r['level']) : 1;
  const after = Math.max(0, before + points);
  const level = affinityLevel(after, content().relationship);
  await db.execBatch([
    {
      sql: 'INSERT OR REPLACE INTO relationships (player_id, points, level) VALUES (?, ?, ?)',
      params: [num(id), after, level],
    },
  ]);
  return { points: after, level, levelUp: level > from };
}

/** A plain talk or session (no event): the base affinity. */
export async function plainAction(
  db: SqlExecutor,
  partner: string,
  points: number,
): Promise<EventOutcome> {
  const [p] = await db.query('SELECT first_name FROM players WHERE player_id = ?', [num(partner)]);
  const [c] = await db.query('SELECT content_key FROM characters WHERE player_id = ?', [
    num(partner),
  ]);
  const name = c
    ? (content().characters.find((x) => x.id === String(c['content_key']))?.nicknameJa ??
      String(p?.['first_name']))
    : String(p?.['first_name']);
  const a = await addAffinity(db, partner, points);
  return {
    reply: [],
    refused: false,
    lines:
      points > 0 ? [{ kind: 'AFFINITY', name, points, level: a.level, levelUp: a.levelUp }] : [],
  };
}

/**
 * The choice of the waiting event (none when it has no choice, or when it is skipped: then the
 * declining choice, else the first): the character's own refusal, the effects, the log.
 * @see docs/02 §11.5, §11.8
 */
export async function resolveEvent(
  db: SqlExecutor,
  choiceId: string | undefined,
  calendar: CalendarData,
): Promise<{ outcome: EventOutcome; trigger: EventTrigger } | undefined> {
  const p = await pendingEvent(db);
  if (!p) return undefined;
  const { event: e, cast: ids } = p;
  const cast = await castView(db, ids);
  const choice =
    e.choices.length === 0
      ? undefined
      : (e.choices.find((c) => c.id === choiceId) ??
        e.choices.find((c) => c.decline) ??
        e.choices[0]!);
  const partnerLevel = ids['A']
    ? Number(
        (
          await db.query('SELECT level FROM relationships WHERE player_id = ?', [num(ids['A'])])
        )[0]?.['level'] ?? 1,
      )
    : 1;
  const refused = choice ? refuses(choice, partnerLevel) : false;
  const effects = [...e.effects, ...(choice && !refused ? choice.effects : [])];
  // Read from a letter (T15-03): a step smaller.
  // On a topic of a genre she likes (T15-08): A's affinity a size larger.
  // In a short talk without topics (T19-04): a step smaller too.
  const d = (p.letter || p.short ? letterDeltas : eventDeltas)(p.liked ? likedEffects(effects, 'A') : effects, ids, content().relationship);
  const lines: EventOutcome['lines'][number][] = [];
  const nameOf = (id: string) => Object.values(cast).find((x) => x.playerId === id)?.name ?? id;
  for (const [id, pts] of [...d.affinity].sort()) {
    const a = await addAffinity(db, id, pts);
    lines.push({
      kind: 'AFFINITY',
      name: nameOf(id),
      points: pts,
      level: a.level,
      levelUp: a.levelUp,
    });
  }
  for (const [id, levels] of [...d.knacks].sort()) {
    const k = await addKnack(db, id, levels);
    if (k) {
      // T7-01: points make the levels; `levelUp` when this gain reached a new level, else how far.
      const per = content().abilityGrowth.knack.pointsPerLevel;
      const levelUp = Math.floor((k.points - levels) / per) < k.level;
      const toNext =
        k.level < content().abilityGrowth.knack.maxLevel ? per - (k.points % per) : undefined;
      lines.push({
        kind: 'KNACK',
        name: nameOf(id),
        points: levels,
        level: k.level,
        levelUp,
        ...(toNext !== undefined ? { toNext } : {}),
        ability: content().abilities.find((a) => a.id === k.ability)?.nameJa ?? k.ability,
      });
    }
  }
  const st = [];
  for (const [id, pts] of [...d.morale].sort()) {
    if (id === 'TEAM')
      st.push({
        sql: 'UPDATE players SET morale = MIN(100, morale + ?) WHERE status = ? AND team_id = (SELECT team_id FROM teams WHERE is_user = 1)',
        params: [pts, 'ACTIVE'],
      });
    else
      st.push({
        sql: 'UPDATE players SET morale = MIN(100, morale + ?) WHERE player_id = ?',
        params: [pts, num(id)],
      });
    lines.push({
      kind: 'MORALE',
      name: id === 'TEAM' ? '' : nameOf(id),
      points: pts,
      level: 0,
      levelUp: false,
    });
  }
  // Event outfits (T6-15).
  st.push(...eventCostumes(d.costumes, calendar.date));
  for (const x of d.costumes) {
    const at = x.indexOf(':');
    const outfit = content().costumes.outfits.find((o) => o.id === x.slice(at + 1));
    lines.push({
      kind: 'COSTUME',
      name: nameOf(x.slice(0, at)),
      points: 0,
      level: 0,
      levelUp: false,
      ability: outfit?.nameJa ?? x.slice(at + 1),
    });
  }
  // Dating (T7-17): the day is the flag's value, for the anniversaries and the memorials.
  for (const id of d.dating) {
    st.push({
      sql: "INSERT OR IGNORE INTO story_flags (scope, flag, value) VALUES (?, 'dating', ?)",
      params: [id, datingValue(calendar.date)],
    });
    lines.push({ kind: 'DATING', name: nameOf(id), points: 0, level: 0, levelUp: false });
  }
  // Living together (ADR-029): the day is the flag's value, like dating's.
  for (const id of d.living) {
    st.push({
      sql: "INSERT OR IGNORE INTO story_flags (scope, flag, value) VALUES (?, 'living', ?)",
      params: [id, datingValue(calendar.date)],
    });
    lines.push({ kind: 'LIVING', name: nameOf(id), points: 0, level: 0, levelUp: false });
  }
  for (const f of d.flags) {
    const at = f.indexOf(':');
    st.push({
      sql: 'INSERT OR REPLACE INTO story_flags (scope, flag, value) VALUES (?, ?, 1)',
      params: [f.slice(0, at), f.slice(at + 1)],
    });
  }
  const [aChar] = ids['A']
    ? await db.query('SELECT content_key FROM characters WHERE player_id = ?', [num(ids['A'])])
    : [];
  st.push(
    {
      sql: `INSERT INTO event_log (event_id, date, slot, cast_json, choice, refused, effects_json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [
        e.id,
        calendar.date,
        calendar.slot,
        JSON.stringify(ids),
        choice?.id ?? null,
        refused ? 1 : 0,
        JSON.stringify({
          affinity: [...d.affinity],
          morale: [...d.morale],
          flags: d.flags,
          knacks: [...d.knacks],
          ...(d.dating.length ? { dating: d.dating } : {}),
          ...(d.living.length ? { living: d.living } : {}),
        }),
      ],
    },
    {
      sql: `INSERT INTO seen_events (event_id, character_key, first_date, times) VALUES (?, ?, ?, 1)
            ON CONFLICT(event_id) DO UPDATE SET times = times + 1`,
      params: [e.id, aChar ? String(aChar['content_key']) : null, calendar.date],
    },
    { sql: 'DELETE FROM pending_event WHERE id = 1', params: [] },
  );
  await db.execBatch(st);
  // A key intimate scene's picture prompt (T7-17), unless it was declined or refused.
  if (e.art && !refused && !choice?.decline)
    await eventMemorial(db, e.id, Object.keys(ids).sort().map((r) => num(ids[r]!)), calendar.date, calendar.weather);
  const reply = choice ? (refused ? (choice.refusal ?? []) : choice.reply) : [];
  return { outcome: { reply: scenes(reply, cast), refused, lines }, trigger: p.trigger };
}

/** The recollection (docs/02 §11.12): the event as it was played, with the choice made, and no effects. */
export async function replayEvent(db: SqlExecutor, eventId: string): Promise<ReplayData> {
  const e = content().events.find((x) => x.id === eventId);
  if (!e) throw new Error(`unknown event ${eventId}`);
  const [log] = await db.query(
    'SELECT cast_json, choice, refused FROM event_log WHERE event_id = ? ORDER BY log_id LIMIT 1',
    [eventId],
  );
  if (!log) throw new Error(`event ${eventId} was not read`);
  const ids = JSON.parse(String(log['cast_json'])) as Record<string, string>;
  const view = await eventView(db, e, ids);
  const choice = e.choices.find((c) => c.id === log['choice']);
  const after = choice
    ? Number(log['refused']) === 1
      ? (choice.refusal ?? [])
      : choice.reply
    : [];
  return { ...view, choices: [], after: scenes(after, view.cast) };
}
