/**
 * The year by the day (docs/02 §16, T6-03, ADR-008): the save's date and slot, the day's kind, the
 * night's and the day off's action, the preseason games, and 「次の予定へ」. The week's processing
 * (`advanceTurn`) runs unchanged at the turn's boundary (its next turn's first day, or the day after a
 * Monday-night game); every other day only moves the calendar (docs/02 §16.3: ≤ 100 ms).
 * @see docs/02_gdd.md §16
 */
import { settleChapters } from './chapters.ts';
import {
  actionSlot,
  addDays,
  dayKind,
  dayNumber,
  gameDate,
  nextTurnStart,
  preseasonDates,
  turnPhase,
  turnStarts,
  weekday,
  timeOfDay,
  weatherOf,
  type DayAction,
  type DayKind,
  type DaySlot,
} from '@etoile/core';
import { hash64, parseSeed } from '@etoile/engine';
import { seasonMatches, turnState, type SqlExecutor, type TurnState } from '@etoile/persistence';
import type { AdvanceData, CalendarData, DayData, GrowthUp, PracticeDay } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { exhibition } from './match.ts';
import { drawEvent, pendingEvent, resolveEvent } from './events.ts';
import { fileLetters } from './letters.ts';
import { advanceTurn, growthUps } from './week.ts';
import { applyPractice } from './development.ts';
import { tailwindWeek } from './tailwind.ts';
import { practiceNow } from './practice.ts';
import { detectMemorials } from './memorials.ts';
import { syncCostumes } from './costumes.ts';
import { settleVenue } from './venues.ts';

/** The user's game of the current turn, if any. */
async function userGame(db: SqlExecutor, st: TurnState) {
  const [u] = await db.query('SELECT abbr FROM teams WHERE is_user = 1');
  const user = u ? String(u['abbr']) : '';
  const g = (await seasonMatches(db, { turnCode: st.turnCode, team: user })).find((m) => m.turnCode === st.turnCode && (m.home === user || m.away === user));
  if (!g) return undefined;
  const date = gameDate(parseSeed(st.masterSeed), st.year, st.turnCode, content().calendar.gameDay);
  return { date, user, opponent: g.home === user ? g.away : g.home, home: g.home === user, played: g.status === 'FINAL' };
}

/** The first day after the current turn: its week's processing runs that morning. */
function boundary(st: TurnState, game: string | undefined): string {
  const next = nextTurnStart(st.year, st.turnCode);
  return game !== undefined && dayNumber(game) >= dayNumber(next) ? addDays(game, 1) : next;
}

/** The save's date and slot (a save without one starts on its turn's first day). */
async function ensureCalendar(db: SqlExecutor, st: TurnState): Promise<{ date: string; slot: DaySlot }> {
  const [r] = await db.query('SELECT date, slot FROM calendar_state WHERE id = 1');
  if (r) return { date: String(r['date']), slot: String(r['slot']) as DaySlot };
  const date = turnStarts(st.year).get(st.turnCode)!;
  await db.execBatch([{ sql: "INSERT INTO calendar_state (id, date, slot) VALUES (1, ?, 'DAY')", params: [date] }]);
  return { date, slot: 'DAY' };
}

/** After a whole turn is advanced (the tools, the old 「次へ進む」): the date to the new turn's first day. */
export async function syncCalendar(db: SqlExecutor): Promise<void> {
  const st = await turnState(db);
  const { date } = await ensureCalendar(db, st);
  const start = turnStarts(st.year).get(st.turnCode)!;
  if (dayNumber(date) < dayNumber(start))
    await db.execBatch([{ sql: "UPDATE calendar_state SET date = ?, slot = 'DAY' WHERE id = 1", params: [start] }]);
}

/** A setting of the game (`game_settings`), as a string. */
export async function setting(db: SqlExecutor, key: string): Promise<string | undefined> {
  const [r] = await db.query('SELECT value FROM game_settings WHERE key = ?', [key]);
  return r ? String(r['value']) : undefined;
}

/** The day as the stage shows it. @see docs/02 §16.2 */
export async function calendarData(db: SqlExecutor): Promise<CalendarData> {
  const st = await turnState(db);
  const { date, slot } = await ensureCalendar(db, st);
  const game = await userGame(db, st);
  const kind: DayKind = dayKind(date, st.year, st.turnCode, game?.date);
  const [log] = await db.query('SELECT action FROM day_log WHERE date = ? AND slot = ?', [date, slot]);
  const pre = preseasonDates(st.year).indexOf(date);
  const [preRow] =
    pre >= 0
      ? await db.query(
          `SELECT t.abbr, p.is_home, p.user_score, p.opponent_score FROM preseason_games p JOIN teams t ON t.team_id = p.opponent_team_id
            WHERE p.year = ? AND p.game_no = ?`,
          [st.year, pre + 1],
        )
      : [];
  // Where the club is today (an away game's city on its eve and its day), the sky and the time (T6-04).
  const [u] = await db.query('SELECT abbr FROM teams WHERE is_user = 1');
  const home = u ? String(u['abbr']) : '';
  const away = (kind === 'TRAVEL' || kind === 'GAME') && game && !game.home ? game.opponent : kind === 'PRESEASON_GAME' && preRow && Number(preRow['is_home']) === 0 ? String(preRow['abbr']) : undefined;
  const place = away ?? home;
  const sky = weatherOf(parseSeed(st.masterSeed), date, place, content().calendar.climate);
  const nightGame = game !== undefined && game.date === date && weekday(date) !== 6;
  return {
    date,
    slot,
    weekday: weekday(date),
    place,
    away: away !== undefined,
    time: timeOfDay(slot, kind, nightGame),
    weather: sky.weather,
    temperature: sky.temperature,
    year: st.year,
    turnCode: st.turnCode,
    phase: turnPhase(st.turnCode),
    kind,
    actionSlot: actionSlot(kind, slot),
    ...(log ? { action: String(log['action']) as DayAction } : {}),
    ...(game ? { game: { date: game.date, opponent: game.opponent, home: game.home, played: game.played, today: game.date === date } } : {}),
    ...(preRow
      ? {
          preseason: {
            opponent: String(preRow['abbr']),
            home: Number(preRow['is_home']) === 1,
            userScore: Number(preRow['user_score']),
            opponentScore: Number(preRow['opponent_score']),
          },
        }
      : {}),
    nextTurn: boundary(st, game?.date),
    passGameDays: (await setting(db, 'passGameDays')) === '1',
    pressQuestions: (await setting(db, 'pressQuestions')) === '3' ? 3 : 1,
    skipGuide: (await setting(db, 'skipGuide')) === '1',
  };
}

/** The preseason game of the day, played once (an exhibition against an AI club by the seed). */
async function playPreseason(db: SqlExecutor, st: TurnState, date: string): Promise<void> {
  const n = preseasonDates(st.year).indexOf(date);
  if (n < 0) return;
  const [done] = await db.query('SELECT 1 AS x FROM preseason_games WHERE year = ? AND game_no = ?', [st.year, n + 1]);
  if (done) return;
  const clubs = (await db.query('SELECT team_id, abbr, is_user FROM teams ORDER BY abbr')).map((r) => ({
    id: Number(r['team_id']),
    abbr: String(r['abbr']),
    user: Number(r['is_user']) === 1,
  }));
  const user = clubs.find((c) => c.user);
  if (!user) return;
  const others = clubs.filter((c) => !c.user);
  const seed = hash64(parseSeed(st.masterSeed), 'preseason', st.year, n);
  const opp = others[Number(seed % BigInt(others.length))]!;
  const home = n % 2 === 0;
  const r = await exhibition(db, home ? user.abbr : opp.abbr, home ? opp.abbr : user.abbr, String(seed));
  await db.execBatch([
    {
      sql: `INSERT INTO preseason_games (year, game_no, date, opponent_team_id, is_home, user_score, opponent_score)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [st.year, n + 1, date, opp.id, home ? 1 : 0, home ? r.home : r.away, home ? r.away : r.home],
    },
  ]);
}

/**
 * One slot on: the action of a night or a day off is logged (resting when none is given); the
 * preseason game is played when its day ends; the morning after the turn's last day runs the
 * week's processing (`advanceTurn`, the user's game played automatically if it was not watched).
 * @see docs/02 §16.2, §16.3
 */
export async function advanceDay(db: SqlExecutor, action?: DayAction): Promise<DayData> {
  // A locked scene left unopened becomes a letter (T15-03).
  const filed = await fileLetters(db);
  // An event left on the stage is settled first (its declining choice, else its first; T6-09).
  if (await pendingEvent(db)) await resolveEvent(db, undefined, await calendarData(db));
  // So is an intimate spot's scene (its declining choice, T13-02).
  await settleVenue(db);
  const st = await turnState(db);
  const { date, slot } = await ensureCalendar(db, st);
  const game = await userGame(db, st);
  const kind = dayKind(date, st.year, st.turnCode, game?.date);
  const statements = [];
  if (actionSlot(kind, slot))
    statements.push({ sql: 'INSERT OR REPLACE INTO day_log (date, slot, action) VALUES (?, ?, ?)', params: [date, slot, action ?? 'REST'] });
  if (kind === 'PRESEASON_GAME' && slot === 'DAY') await playPreseason(db, st, date);
  // A practice day's end (T12-05): its share of the week's practice turns into attributes now.
  let practice: GrowthUp[] | undefined;
  let practiceDay: PracticeDay | undefined;
  if (kind === 'PRACTICE' && slot === 'DAY' && turnPhase(st.turnCode) !== 'OFFSEASON') {
    const days = practiceDays(st, game?.date);
    const before = await practiceNow(db);
    const twBefore = await tailwindWeek(db, st);
    const lines = await applyPractice(db, st, parseSeed(st.masterSeed), days > 0 ? 1 / days : 1);
    const twAfter = await tailwindWeek(db, st);
    const [u] = await db.query('SELECT abbr FROM teams WHERE is_user = 1');
    practice = lines.length && u ? await growthUps(db, String(u['abbr']), lines) : [];
    const after = await practiceNow(db);
    practiceDay = {
      dates: [date],
      unit: before.unit,
      levelFrom: before.level,
      levelTo: after.unit === before.unit ? after.level : before.level,
      stamina: after.stamina,
      ...(twAfter && twAfter.pct > 0 ? { tailwind: { pct: twAfter.pct, ups: twAfter.ups - (twBefore?.ups ?? 0) } } : {}),
    };
  }
  let turn: AdvanceData | undefined;
  let next = { date, slot: 'NIGHT' as DaySlot };
  if (slot === 'NIGHT') {
    next = { date: addDays(date, 1), slot: 'DAY' };
    if (dayNumber(next.date) >= dayNumber(boundary(st, game?.date))) {
      if (statements.length) await db.execBatch(statements.splice(0));
      turn = await advanceTurn(db, true);
      // The next turn starts on its first day (or the day after a Monday-night game).
      const st2 = await turnState(db);
      const start = turnStarts(st2.year).get(st2.turnCode)!;
      if (dayNumber(start) > dayNumber(next.date)) next = { date: start, slot: 'DAY' };
    }
  }
  statements.push({ sql: 'UPDATE calendar_state SET date = ?, slot = ? WHERE id = 1', params: [next.date, next.slot] });
  await db.execBatch(statements);
  const calendar = await calendarData(db);
  // The club's chapters reached (T19-02): kept once, their entry event's flag raised before the next scene is drawn.
  await settleChapters(db, date);
  // Milestones reached (a game, an event settled, the week's processing) keep their memorial prompt (T6-13).
  const memorials = await detectMemorials(db, date, calendar.weather, Boolean(turn));
  // Outfits reached (an affinity level, a won Étoile Bowl; T6-15).
  await syncCostumes(db, date, Boolean(turn));
  // The new slot may begin with a scene of its own (docs/02 §11.8): it waits locked on the stage (T15-03).
  const locked = await drawEvent(db, calendar, 'AUTO');
  return { calendar, ...(turn ? { turn } : {}), ...(locked ? { locked: true } : {}), ...(filed ? { filed } : {}), ...(memorials.length ? { memorials } : {}), ...(practice?.length ? { practice, ...(practiceDay ? { practiceDay } : {}) } : {}) };
}

/** The practice days of the turn (docs/02 §16.1): each turns its share of the week's practice into attributes (T12-05). */
function practiceDays(st: TurnState, game: string | undefined): number {
  const end = dayNumber(boundary(st, game));
  let n = 0;
  for (let d = turnStarts(st.year).get(st.turnCode)!; dayNumber(d) < end; d = addDays(d, 1))
    if (dayKind(d, st.year, st.turnCode, game) === 'PRACTICE') n++;
  return n;
}

/**
 * The practice days' rises over several days (「次の予定へ」 going through them): each player once,
 * from her first day's value to her last.
 */
export function mergeGrowth(a: readonly GrowthUp[], b: readonly GrowthUp[]): GrowthUp[] {
  const out = new Map(a.map((x) => [x.playerId, x]));
  for (const y of b) {
    const x = out.get(y.playerId);
    if (!x) {
      out.set(y.playerId, y);
      continue;
    }
    const ups = new Map(x.ups.map((u) => [u.key, u]));
    for (const u of y.ups) {
      const v = ups.get(u.key);
      ups.set(u.key, v ? { ...v, to: u.to, toRank: u.toRank, trained: v.trained || u.trained } : u);
    }
    out.set(y.playerId, {
      ...x,
      ovrTo: y.ovrTo,
      ups: [...ups.values()].sort((p, q) => q.to - q.from - (p.to - p.from) || Number(q.fromRank !== q.toRank) - Number(p.fromRank !== p.toRank)),
    });
  }
  const sum = (x: GrowthUp) => x.ups.reduce((t, u) => t + u.to - u.from, 0);
  return [...out.values()].sort((x, y) => sum(y) - sum(x) || y.ovrTo - y.ovrFrom - (x.ovrTo - x.ovrFrom) || x.playerId - y.playerId);
}

/** Several practice days' summary: every date, the first day's unit and level, the last day's level (of that unit) and stamina. */
export function mergeDays(a: PracticeDay | undefined, b: PracticeDay): PracticeDay {
  if (!a) return b;
  const tw = a.tailwind || b.tailwind ? { pct: b.tailwind?.pct ?? a.tailwind!.pct, ups: (a.tailwind?.ups ?? 0) + (b.tailwind?.ups ?? 0) } : undefined;
  return { dates: [...a.dates, ...b.dates], unit: a.unit, levelFrom: a.levelFrom, levelTo: b.unit === a.unit ? b.levelTo : a.levelTo, stamina: b.stamina, ...(tw ? { tailwind: tw } : {}) };
}

/** Turns whose start the player should see (decisions and phases; docs/02 §16.3). */
const STOP_TURNS = new Set(['O1', 'O2', 'O3', 'O5', 'O6', 'O7', 'O8', 'P1', 'W1', 'PO1', 'PO2', 'PO3', 'PO4']);

/** Whether a processed turn has something the user must see. */
function noteworthy(t: AdvanceData): boolean {
  return Boolean(t.tradeOffers || t.signed || t.emergencySigned || t.cutdown || t.abilities || t.staffLeft || t.hallOfFame || t.champion);
}

/**
 * 「次の予定へ」: on, resting through the nights, to the next day with a decision or an event (one
 * that begins on its own included): the
 * user's game day (unless the setting says not to stop), a preseason game, a turn worth seeing.
 * @see docs/02 §16.3
 */
export async function nextStop(db: SqlExecutor): Promise<DayData> {
  const passGames = (await setting(db, 'passGameDays')) === '1';
  let last: DayData | undefined;
  const turns: AdvanceData[] = [];
  let practice: GrowthUp[] = [];
  let practiceDay: PracticeDay | undefined;
  let filed = 0;
  for (let i = 0; i < 800; i++) {
    last = await advanceDay(db);
    filed += last.filed ?? 0;
    if (last.turn) turns.push(last.turn);
    if (last.practice) practice = mergeGrowth(practice, last.practice);
    if (last.practiceDay) practiceDay = mergeDays(practiceDay, last.practiceDay);
    const c = last.calendar;
    if (last.turn && (STOP_TURNS.has(c.turnCode) || noteworthy(last.turn))) break;
    if (last.event || last.locked || last.memorials) break;
    if (c.slot === 'DAY' && c.kind === 'PRESEASON_GAME') break;
    if (c.slot === 'DAY' && c.game?.today && !c.game.played && !passGames) break;
  }
  const { practice: _day, practiceDay: _summary, filed: _filed, ...rest } = last!;
  return {
    ...rest,
    ...(filed ? { filed } : {}),
    ...(turns.length ? { turn: turns.at(-1)!, turns: turns.length } : {}),
    ...(practice.length ? { practice, ...(practiceDay ? { practiceDay } : {}) } : {}),
  };
}

/** A study day's end (T23-03): the days on, and whether the time moved. */
export type StudyDayData = DayData & { readonly advanced: boolean };

/**
 * A study day (ADR-026, docs/02 §10.14): the rest of the day's slots go to French (`day_log`
 * FRENCH) and the game moves to the next day's first slot — a day off's day slot uses its night too.
 * The same way as any action (`advanceDay`), so the week's processing and the stops are as before.
 * Not in an action slot (a game day before or after the game) or with an event on the stage, the
 * time does not move. A scene that starts at the night slot stops there (it waits locked, as for
 * 「次の予定へ」).
 * @see docs/02 §10.14, §16.3
 */
export async function studyDay(db: SqlExecutor): Promise<StudyDayData> {
  const before = await calendarData(db);
  if (!before.actionSlot || (await pendingEvent(db))) return { calendar: before, advanced: false };
  const first = await advanceDay(db, 'FRENCH');
  if (first.turn || first.locked || first.calendar.date !== before.date || !first.calendar.actionSlot) return { ...first, advanced: true };
  const second = await advanceDay(db, 'FRENCH');
  const memorials = [...(first.memorials ?? []), ...(second.memorials ?? [])];
  const filed = (first.filed ?? 0) + (second.filed ?? 0);
  return { ...first, ...second, ...(memorials.length ? { memorials } : {}), ...(filed ? { filed } : {}), advanced: true };
}
