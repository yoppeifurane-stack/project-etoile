/**
 * `pnpm event-sim` (T6-09, docs/05 §13): goes through whole years of a new game day by day the way
 * the stage does (the same worker code over sql.js), the GM choosing the actions by a fixed policy
 * (talk to the one on the stage, an outing or a session now and then, a rest) and the choices by the seed, and
 * writes how many events happen a year (by kind and trigger, a day in season and off it), the share
 * of the events not seen yet, and how the characters are cast.
 * Run with vite-node (the worker's content is bundled by Vite):
 *   pnpm event-sim [--seasons 3] [--seed 20270301] [--fanService 1] [--romance 1] [--partners MANY] [--partner eva] [--venues 1] [--open 1] [--answers 0] [--right 0.8] [--workers N] [--out reports]
 *   pnpm event-sim --learn standard|daily|low|none   (the learning models of T23-04, T23-09: 2 study days a week, the day's cards up to 100 / 6 days a week, up to 100 / 1 day, the 10-minute course / none)
 * @see docs/05_balance.md §13
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { hash64, parseSeed, type MatchSetup } from '@etoile/engine';
import { createMatchPool, defaultWorkers } from '../../../../tools/lib/match-pool.ts';
import { arg, intArg } from '../../../../tools/lib/cli.ts';
import { mdTable, writeReports } from '../../../../tools/lib/report.ts';
import type { ActionData, DayData, EventView, MessageAnswer, MessageView, StageData } from '../ipc/protocol.ts';
import learningJson from '../../../../content/learning.json';
import { tailwindDraw } from '@etoile/learning';
import { createLearner, type LearnerConfig } from '../../../../tools/lib/learner.ts';
import { STUDY_WEEKDAYS, builtinItems } from '../../../../tools/learn-sim.ts';
import { sqlJsExecutor } from '../save-slots/browser-store.ts';
import { content } from '../worker/content.ts';
import { setAutopilot } from '../worker/contracts.ts';
import { setKeepMains } from '../worker/gm.ts';
import { runJob } from '../worker/jobs.ts';
import { setMatchSimulator } from '../worker/match.ts';

const seasons = intArg('seasons', 3);
const seed = arg('seed', '20270301');
/** The settings (0 allowed; absent = the defaults of relationship.json). */
const level = (name: string) => {
  const v = arg(name, '');
  if (v === '') return -1;
  if (!/^[0-3]$/.test(v)) throw new Error(`--${name} must be 0–3`);
  return Number(v);
};
const fanService = level('fanService');
const romance = level('romance');
/** The character layer shown (docs/02 §14.1): MINIMAL leaves only sessions and rests (M6). */
const display = arg('display', 'FULL');
if (display !== 'FULL' && display !== 'MINIMAL') throw new Error('--display must be FULL or MINIMAL');
/** Whom the GM may date at once (T7-17); absent = the default. */
const partners = arg('partners', '');
if (partners !== '' && partners !== 'ONE' && partners !== 'MANY') throw new Error('--partners must be ONE or MANY');
const workers = intArg('workers', defaultWorkers());
/**
 * The GM who chooses one main (ADR-029, T26-04): her confession accepted, every other declined
 * (empty: the choices by the seed, as before). The rest of the choices stay by the seed.
 */
const onlyPartner = arg('partner', '');
/** The intimate spots' invitations taken (ADR-018); `--venues 0` leaves them, for a comparison. */
const venuesOn = arg('venues', '1') !== '0';
/**
 * The share of the locked scenes the GM opens with answers (T15-03); the others become letters,
 * which this GM does not read (a player who does not study). 1: every one opened.
 */
const openRate = Number(arg('open', '1'));
if (!(openRate >= 0 && openRate <= 1)) throw new Error('--open must be 0–1');
/**
 * Messages while studying (T15-04): the answers the GM gives a day (every `every` a chance of a
 * message, at most `perSession`: one session a day), the share replied right. 0: no study.
 */
const answersPerDay = Number(arg('answers', '0'));
const rightRate = Number(arg('right', '0.8'));
/**
 * The learning models (ADR-021, ADR-026, T23-04, docs/05 §13): study days a week and the cards a
 * study takes (`limit`; none: every card of that day). A study day (T23-03) uses all of that day's
 * action slots (`studyDay`). The cards come from the learner of `pnpm learn-sim` (the built-in
 * words, FSRS, the pace): its graded right answers make topics (every `perTopic`, at most `cap`)
 * and fill the tailwind's stock; an action costs its topics (`relationship.json` topicCosts) —
 * without them today's short talk (T19-04), else a rest. A locked scene is opened on a study day,
 * else it becomes a letter (not read). Messages come every `every` answers.
 * Absent: the earlier runs (topics not counted; `--open`, `--answers` as given). Since T23-09 every
 * study day is at most the day's 100 (`pace.perDayMax`); `daily` studies 6 days a week (ADR-028).
 */
const LEARN_MODELS: Record<string, { readonly days: number; readonly limit?: number }> = { standard: { days: 2 }, daily: { days: 6 }, low: { days: 1, limit: 30 }, none: { days: 0 } };
const learnArg = arg('learn', '');
if (learnArg !== '' && !(learnArg in LEARN_MODELS)) throw new Error('--learn must be standard, daily, low or none');
const model = learnArg ? LEARN_MODELS[learnArg]! : null;
/** -1: no model; 0: the model without study; 1: a model that studies. */
const rightPerWeek = model === null ? -1 : model.days > 0 ? 1 : 0;
const studyWeekdays = model ? (STUDY_WEEKDAYS[model.days] ?? []) : [];
const out0 = arg('out', '');
const root = resolve(dirname(new URL(import.meta.url).pathname), '../../../..');
const out = out0 ? resolve(process.env['INIT_CWD'] ?? process.cwd(), out0) : join(root, 'reports');

const require = createRequire(import.meta.url);
const SQL = await initSqlJs({ locateFile: (f: string) => join(dirname(require.resolve('sql.js/dist/sql-wasm.wasm')), f) });
const file = new SQL.Database();
const db = sqlJsExecutor(() => file);
const c = content();
const pool = createMatchPool(join(root, 'content'), c, workers);
setMatchSimulator((setups: readonly MatchSetup[]) => pool.simulateMany(setups));
setAutopilot(true);
setKeepMains(true);
const job = async <T>(j: Parameters<typeof runJob>[0]) => ((await runJob(j, db)) as unknown as { data: T }).data;

await runJob({ kind: 'newGame', masterSeed: seed, difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
const settings = [
  ...(fanService >= 0 ? [{ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('fanService', ?)", params: [String(fanService)] }] : []),
  ...(romance >= 0 ? [{ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('romance', ?)", params: [String(romance)] }] : []),
  ...(partners ? [{ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('partners', ?)", params: [partners] }] : []),
  ...(display === 'MINIMAL' ? [{ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('display', 'MINIMAL')" }] : []),
];
// The GM who takes the invitations builds the whole recovery facility at once (the most it can do, ADR-018).
if (venuesOn) settings.push({ sql: "INSERT OR REPLACE INTO facilities (team_id, kind, level) SELECT team_id, 'RECOVERY', 4 FROM teams WHERE is_user = 1", params: [] });
if (settings.length) await db.execBatch(settings);
const s0 = parseSeed(seed);
const unit = (...p: (string | number)[]) => Number(hash64(s0, 'event-sim', ...p) % 1000000n) / 1000000;
const kindOf = new Map(c.events.map((e) => [e.id, e.kind]));
const triggerOf = new Map(c.events.map((e) => [e.id, e.trigger]));
// Romance (T7-17): the confessions (a choice starts dating), the lovers' events, the anniversaries.
const confessions = new Set(c.events.filter((e) => e.choices.some((x) => x.effects.some((f) => f.type === 'DATING'))).map((e) => e.id));
const loversOnly = new Set(c.events.filter((e) => Object.values(e.requires.relation).includes('DATING')).map((e) => e.id));
const anniversaries = new Set(c.events.filter((e) => e.when.anniversaryOf).map((e) => e.id));
const friendship = new Set(c.events.filter((e) => e.requires.dating === 'TAKEN').map((e) => e.id));
/** The first confession and the first day of dating, and who started dating when. */
const romanceLog = { firstConfession: '', firstDating: '', dating: new Map<string, string>(), living: new Map<string, string>(), invitations: [] as string[] };
/** The invitations to live together (ADR-029): a choice starts it. */
const invitations = new Set(c.events.filter((e) => e.choices.some((x) => x.effects.some((f) => f.type === 'LIVING_START'))).map((e) => e.id));

interface Year {
  year: number;
  events: number;
  byKind: Map<string, number>;
  byTrigger: Map<string, number>;
  seasonDays: number;
  seasonEvents: number;
  offDays: number;
  offEvents: number;
  newSeen: number;
  slotMs: number[];
  /** Knack levels the user's players got from the events (docs/02 §11.10). */
  knacks: number;
  /** Romance (T7-17): confessions heard, dating started, lovers' events, anniversaries, friendship versions. */
  confessions: number;
  /** Visits to the intimate spots (ADR-018). */
  venues: number;
  /** Locked scenes (T15-03): opened with answers, and left to become letters. */
  opened: number;
  left: number;
  /** Messages (T15-04): received, replied right, promises made and kept. */
  messages: number;
  messagesRight: number;
  promisesMade: number;
  promisesKept: number;
  /** The learning model (T15-10): topics got and used, and the actions given up for want of them. */
  topicsGot: number;
  topicsUsed: number;
  /** Short talks without topics in place of a rest (T19-04). */
  shortTalks: number;
  /** Weeks with a tailwind and the sum of their percents (T19-05). */
  tailwindWeeks: number;
  tailwindPct: number;
  /** Study days and their cards (the learning model, T23-04). */
  studyDays: number;
  studyCards: number;
  short: number;
  datingStarted: number;
  lovers: number;
  anniversaries: number;
  friendship: number;
  /** The club at the end of the year (T15-10): the regular season's record, and its top 24's OVR against the league's. */
  club: { wins: number; losses: number; ovr: number; league: number };
  /** Each main character's affinity level at the end of the year (her club or status when she left). */
  levels: Map<string, string>;
}
/** The main characters' levels now (the story progress table, T7-16). */
async function levels(): Promise<Map<string, string>> {
  const rows = await db.query(
    `SELECT c.content_key, t.is_user, t.abbr, p.status, COALESCE(r.level, 1) AS level FROM characters c JOIN players p ON p.player_id = c.player_id
       LEFT JOIN teams t ON t.team_id = p.team_id LEFT JOIN relationships r ON r.player_id = c.player_id WHERE c.role = 'MAIN'`,
  );
  return new Map(rows.map((r) => [String(r['content_key']), Number(r['is_user']) === 1 ? `Lv${Number(r['level'])}` : String(r['abbr'] ?? r['status'])]));
}
/** The club's strength now (T15-10): the year's regular-season record, its top 24's mean OVR and the league's. */
async function club(year: number): Promise<Year['club']> {
  const [r] = await db.query(
    `SELECT SUM(CASE WHEN (m.home_team_id = t.team_id AND m.home_score > m.away_score) OR (m.away_team_id = t.team_id AND m.away_score > m.home_score) THEN 1 ELSE 0 END) AS w,
            SUM(CASE WHEN (m.home_team_id = t.team_id AND m.home_score < m.away_score) OR (m.away_team_id = t.team_id AND m.away_score < m.home_score) THEN 1 ELSE 0 END) AS l
       FROM matches m JOIN seasons s ON s.season_id = m.season_id JOIN teams t ON t.is_user = 1 AND t.team_id IN (m.home_team_id, m.away_team_id)
      WHERE m.status = 'FINAL' AND m.kind = 'REGULAR' AND s.year = ?`,
    [year],
  );
  const tops = await db.query(
    `SELECT t.team_id, t.is_user, a.ovr FROM players p JOIN teams t ON t.team_id = p.team_id JOIN player_attributes a ON a.player_id = p.player_id
      WHERE p.status = 'ACTIVE' ORDER BY t.team_id, a.ovr DESC`,
  );
  const by = new Map<number, { user: boolean; ovr: number[] }>();
  for (const x of tops) {
    const k = Number(x['team_id']);
    const e = by.get(k) ?? { user: Number(x['is_user']) === 1, ovr: [] };
    if (e.ovr.length < 24) e.ovr.push(Number(x['ovr']));
    by.set(k, e);
  }
  const mean = (a: readonly number[]) => a.reduce((x, v) => x + v, 0) / Math.max(1, a.length);
  const teams = [...by.values()].map((e) => ({ user: e.user, m: mean(e.ovr) }));
  return { wins: Number(r?.['w'] ?? 0), losses: Number(r?.['l'] ?? 0), ovr: teams.find((e) => e.user)?.m ?? 0, league: mean(teams.map((e) => e.m)) };
}
const seen = new Set<string>();
/** The year each event was first seen (the story progress table, T7-16). */
const firstYear = new Map<string, number>();
const cast = new Map<string, number>();
const years: Year[] = [];
const year0 = (await job<StageData>({ kind: 'stage' })).calendar.year;
let y: Year | undefined;
const t0 = performance.now();

/** Plays an event to its end: a choice by the seed. */
async function play(e: EventView, date: string): Promise<ActionData> {
  const n = e.choices.length;
  let pick = n ? e.choices[Math.floor(unit('choice', e.id, date) * n)]! : undefined;
  if (onlyPartner && confessions.has(e.id)) {
    const def = c.events.find((x) => x.id === e.id)!;
    const yes = e.cast['A']?.key === onlyPartner;
    const want = def.choices.find((x) => (yes ? x.effects.some((f) => f.type === 'DATING') : x.decline));
    if (want) pick = e.choices.find((x) => x.id === want.id) ?? pick;
  }
  const r = await job<ActionData>({ kind: 'chooseEvent', ...(pick ? { choice: pick.id } : {}) });
  if (y)
    for (const l of r.outcome?.lines ?? []) {
      if (l.kind === 'KNACK') y.knacks += l.points;
      if (l.kind === 'DATING') {
        y.datingStarted++;
        if (!romanceLog.firstDating) romanceLog.firstDating = date;
        if (!romanceLog.dating.has(l.name)) romanceLog.dating.set(l.name, date);
      }
      if (l.kind === 'LIVING' && !romanceLog.living.has(l.name)) romanceLog.living.set(l.name, date);
    }
  return r;
}
function count(e: EventView, phase: string, date: string) {
  if (!y) return;
  y.events++;
  const k = kindOf.get(e.id) ?? '?';
  y.byKind.set(k, (y.byKind.get(k) ?? 0) + 1);
  const tr = triggerOf.get(e.id) ?? '?';
  y.byTrigger.set(tr, (y.byTrigger.get(tr) ?? 0) + 1);
  if (confessions.has(e.id)) {
    y.confessions++;
    if (!romanceLog.firstConfession) romanceLog.firstConfession = date;
  }
  if (invitations.has(e.id)) romanceLog.invitations.push(date);
  if (loversOnly.has(e.id)) y.lovers++;
  if (anniversaries.has(e.id)) y.anniversaries++;
  if (friendship.has(e.id)) y.friendship++;
  if (phase === 'REGULAR' || phase === 'PLAYOFF') y.seasonEvents++;
  else y.offEvents++;
  if (!seen.has(e.id)) {
    seen.add(e.id);
    firstYear.set(e.id, y.year);
    y.newSeen++;
  }
  for (const who of Object.values(e.cast)) cast.set(who.name, (cast.get(who.name) ?? 0) + 1);
}

/** `--perTopic N` / `--topicCap N` try another number of right answers a topic and another cap (tuning, T15-10, T23-09). */
const topicRule = { ...learningJson.topics, perTopic: intArg('perTopic', learningJson.topics.perTopic), cap: intArg('topicCap', learningJson.topics.cap) };
const costs = c.relationship.topicCosts;
/** The model's study so far: answers, the progress to the next topic, the topics held. */
const learn = { answers: 0, progress: 0, topics: 0, tailwind: 0 };
/** The learner of the model (T23-04): one round in the default years, 87.5% right, by the seed. */
const learner = model && model.days > 0 ? createLearner(builtinItems(), learningJson as unknown as LearnerConfig, { years: learningJson.pace.years.default, right: 0.875, seed: Number(seed), start: '2027-01-01' }) : null;
/**
 * The tailwind (T19-05, docs/02 §17.2): `--tailwind PCT` tries another largest percent (tuning).
 * With the learning model, each week's practice draws from the model's stock (the standard fills it).
 */
const twRule = { ...learningJson.tailwind, maxPct: Number(arg('tailwind', String(learningJson.tailwind.maxPct))) };
/** Pays an action's topics in the model (always yes without it); no: the GM rests. */
const pay = (action: keyof typeof costs): boolean => {
  if (rightPerWeek < 0) return true;
  if (learn.topics < costs[action]) return false;
  learn.topics -= costs[action];
  if (y) y.topicsUsed += costs[action];
  return true;
};
const watched = new Set<string>();
/** A study date of the model: its weekdays (Tue・Fri for two days, Wed for one, Mon to Sat for six). */
const studyDate = (date: string) => studyWeekdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay());
const studied = new Set<string>();
const decided = new Set<string>();
for (;;) {
  const s = await job<StageData>({ kind: 'stage' });
  const cal = s.calendar;
  // The week's tailwind (T19-05): drawn from the model's stock as the app does (none without the model).
  if (rightPerWeek > 0 && s.tailwind && !s.tailwind.charged) {
    const d = tailwindDraw(Math.floor(learn.tailwind), 'STANDARD', twRule);
    if (d.use > 0 && (await job<{ accepted: boolean }>({ kind: 'setTailwind', answers: d.use, pct: d.pct })).accepted) {
      learn.tailwind -= d.use;
      if (y) {
        y.tailwindWeeks++;
        y.tailwindPct += d.pct;
      }
    }
  }
  if (cal.year - year0 >= seasons) break;
  if (!y || y.year !== cal.year) {
    if (y) {
      y.levels = await levels();
      y.club = await club(y.year);
    }
    y = { year: cal.year, events: 0, byKind: new Map(), byTrigger: new Map(), seasonDays: 0, seasonEvents: 0, offDays: 0, offEvents: 0, newSeen: 0, slotMs: [], knacks: 0, confessions: 0, venues: 0, opened: 0, left: 0, messages: 0, messagesRight: 0, promisesMade: 0, promisesKept: 0, topicsGot: 0, topicsUsed: 0, short: 0, shortTalks: 0, tailwindWeeks: 0, tailwindPct: 0, studyDays: 0, studyCards: 0, club: { wins: 0, losses: 0, ovr: 0, league: 0 }, datingStarted: 0, lovers: 0, anniversaries: 0, friendship: 0, levels: new Map() };
    years.push(y);
    console.log(`year ${cal.year} (${((performance.now() - t0) / 1000).toFixed(0)}s)`);
  }
  if (cal.slot === 'DAY') {
    // The GM keeps the main characters, as a player would (T7-16): re-signs her when her contract
    // ends, and the cutdown keeps her (`setKeepMains`). Without it the autopilot lost them to the
    // expiry (O2) and the cutdown (O8), and their stories stopped for want of the GM, not of the events.
    await db.execBatch([
      {
        sql: `UPDATE contracts SET years = years + 1 WHERE status = 'ACTIVE'
               AND player_id IN (SELECT c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id
                                  WHERE c.role = 'MAIN' AND t.is_user = 1)
               AND (SELECT s.year FROM seasons s WHERE s.season_id = start_season_id) + years - 1 <= ?`,
        params: [cal.year],
      },
    ]);
    if (cal.phase === 'REGULAR' || cal.phase === 'PLAYOFF') y.seasonDays++;
    else y.offDays++;
  }
  {
    // A day's study (T15-04): a message every `every` answers by the chance, at most `perSession`.
    const m = learningJson.messages;
    let shown = 0;
    // One session a day, in the day or at night by the seed (the loop comes back to the slot after an event).
    const studySlot = unit('studySlot', cal.date) < 0.5 ? 'DAY' : 'NIGHT';
    const studies = model ? studyDate(cal.date) && !studied.has(cal.date) : cal.slot === studySlot && !studied.has(cal.date);
    if (studies) studied.add(cal.date);
    // The message chances of the session: every `every` answers of the day (no model), or of the
    // answers so far (the model: a week's few cards a day still reach a message now and then).
    const chances: number[] = [];
    if (studies && rightPerWeek < 0) for (let a = m.every; a <= answersPerDay; a += m.every) chances.push(a);
    if (studies && learner) {
      // The study day's session (T23-04): every card of the day (or the course's), from the learner.
      const r = learner.study(cal.date, model?.limit);
      const answers = r.reviews + r.fresh;
      const right = r.gradedRight;
      y.studyDays++;
      y.studyCards += answers;
      const before = learn.answers;
      learn.answers += answers;
      for (let a = Math.floor(before / m.every) + 1; a * m.every <= learn.answers; a++) chances.push(a * m.every);
      // The tailwind's stock (T19-05): the same graded right answers, up to its cap.
      learn.tailwind = Math.min(twRule.cap, learn.tailwind + right);
      // Topics: every `perTopic` graded right answers, at most `cap` (the progress stops at the cap).
      learn.progress += right;
      while (learn.progress >= topicRule.perTopic) {
        if (learn.topics >= topicRule.cap) {
          learn.progress = Math.min(learn.progress, topicRule.perTopic - 1e-9);
          break;
        }
        learn.topics++;
        learn.progress -= topicRule.perTopic;
        y.topicsGot++;
      }
    }
    for (const a of chances) {
      if (shown >= m.perSession) break;
      if (unit('message', cal.date, a) >= m.chance) continue;
      shown++;
      const v = await job<MessageView | null>({ kind: 'drawMessage', n: a });
      if (!v) continue;
      y.messages++;
      const [row] = await db.query('SELECT event_id FROM learning_messages WHERE message_id = ?', [v.id]);
      const e = c.events.find((x) => x.id === String(row?.['event_id']));
      // A message read counts as seen (the recollection lists it, docs/02 §10.12 の3).
      if (e && !seen.has(e.id)) {
        seen.add(e.id);
        firstYear.set(e.id, y.year);
        y.newSeen++;
      }
      const right = e?.message?.replies.findIndex((r) => r.right) ?? 0;
      const reply = unit('reply', cal.date, a) < rightRate ? right : (right + 1) % 3;
      const r = await job<MessageAnswer>({ kind: 'answerMessage', id: v.id, reply });
      if (r.right) y.messagesRight++;
      if (r.promise) y.promisesMade++;
    }
  }
  // The GM watches the club's games (the result is known that night: `when.result`, T6-19).
  if (cal.kind === 'GAME' && cal.slot === 'DAY' && !watched.has(cal.date)) {
    watched.add(cal.date);
    try {
      await job({ kind: 'matchStart' });
      await job({ kind: 'matchFinish' });
    } catch {
      // No game of the user's club to watch that day.
    }
  }
  // A scene of its own waits locked (T15-03): opened with the answers (the share `--open`), else left.
  const lockKey = s.lockedScene ? `${s.lockedScene.id}@${cal.date}/${cal.slot}` : '';
  if (!s.event && s.lockedScene && !decided.has(lockKey)) {
    decided.add(lockKey);
    // The model: opened on a day with study (three cards), else a letter.
    if (rightPerWeek >= 0 ? rightPerWeek > 0 : unit('open', cal.date, cal.slot) < openRate) {
      await job({ kind: 'openScene', id: s.lockedScene.id });
      y.opened++;
      continue;
    }
    y.left++;
  }
  if (s.event) {
    count(s.event, cal.phase, cal.date);
    await play(s.event, cal.date);
    continue;
  }
  const t = performance.now();
  if (learner && cal.actionSlot && studyDate(cal.date)) {
    // A study day (T23-03): the day's other slots go to French; the game is at the next day's first slot.
    await job<DayData>({ kind: 'studyDay' });
  } else if (cal.actionSlot && display === 'MINIMAL') {
    // Nobody on the stage: a session (15%, as in FULL) or a rest.
    if (unit('action', cal.date, cal.slot) < 0.15 && pay('COACHING')) {
      const r = await job<ActionData>({ kind: 'stageAction', action: 'COACHING' });
      if (r.event) {
        count(r.event, cal.phase, cal.date);
        await play(r.event, cal.date);
      }
    } else await job<DayData>({ kind: 'advanceDay', action: 'REST' });
  } else if (cal.actionSlot && s.promises?.some((x) => !x.hurt)) {
    // A promise (T15-04) is kept at the first action slot: the outing or the intimate spot with her (not while she is hurt).
    const p = s.promises.find((x) => !x.hurt)!;
    const r =
      p.kind === 'OUTING'
        ? await job<ActionData>({ kind: 'stageAction', action: 'OUTING', partner: p.with.playerId, spot: p.target, promise: p.id })
        : await job<ActionData>({ kind: 'visitVenue', venue: p.target, partner: p.with.playerId, promise: p.id });
    y.promisesKept++;
    if (p.kind === 'VENUE') y.venues++;
    if (r.event) {
      count(r.event, cal.phase, cal.date);
      await play(r.event, cal.date);
    } else if (p.kind === 'VENUE') {
      const choices = (await job<StageData>({ kind: 'stage' })).venueScene?.choices ?? [];
      const choice = choices[Math.floor(unit('venueChoice', cal.date, cal.slot) * choices.length)]?.id;
      await job<ActionData>({ kind: 'chooseVenue', ...(choice ? { choice } : {}) });
    }
  } else if (cal.actionSlot && s.character) {
    const u = unit('action', cal.date, cal.slot);
    // An invitation to an intimate spot (ADR-018) is taken in place of a session or a rest.
    const invites = [...(s.venues?.facility ?? []), ...(s.venues?.outside ?? [])].flatMap((v) => (v.locked ? [] : v.present.filter((p) => p.invites).map((p) => ({ venue: v.id, partner: p.playerId }))));
    // What the GM would do; without its topics (the model), a rest.
    const want = venuesOn && u >= 0.7 && invites.length ? 'VENUE' : u < 0.7 && s.outing?.partners.some((p) => !p.away) && u >= 0.55 ? 'OUTING' : u < 0.85 ? (u < 0.55 ? 'TALK' : 'COACHING') : 'REST';
    if (want !== 'REST' && !pay(want)) {
      // Without its topics: today's short talk (T19-04, docs/02 §17.2) when it is left, else a rest.
      if ((s.shortTalk?.left ?? 0) > 0 && s.character) {
        const r = await job<ActionData>({ kind: 'stageAction', action: 'TALK', short: true });
        y.shortTalks++;
        if (r.event) {
          count(r.event, cal.phase, cal.date);
          await play(r.event, cal.date);
        }
      } else {
        y.short++;
        await job<DayData>({ kind: 'advanceDay', action: 'REST' });
      }
    } else if (want === 'VENUE') {
      const pick = invites[Math.floor(unit('venue', cal.date, cal.slot) * invites.length)]!;
      const r = await job<ActionData>({ kind: 'visitVenue', ...pick });
      y.venues++;
      if (r.event) {
        count(r.event, cal.phase, cal.date);
        await play(r.event, cal.date);
      } else {
        // The scene's choice (T13-02) by the seed.
        const choices = (await job<StageData>({ kind: 'stage' })).venueScene?.choices ?? [];
        const choice = choices[Math.floor(unit('venueChoice', cal.date, cal.slot) * choices.length)]?.id;
        await job<ActionData>({ kind: 'chooseVenue', ...(choice ? { choice } : {}) });
      }
    } else if (want === 'OUTING') {
      // An outing: one of the main characters (else the first five offered), a spot by the seed.
      // A hurt player cannot go out (T12-17: her card is dark), so she is not asked.
      const able = s.outing!.partners.filter((p) => !p.away);
      const mains = able.filter((p) => p.unique);
      const partners = mains.length ? mains : able.slice(0, 5);
      const who = partners[Math.floor(unit('partner', cal.date) * partners.length)]!;
      const partner = who.playerId;
      // The GM learns her tastes (docs/02 §11.9): 70% a spot she likes, else any spot.
      const personality = c.characters.find((x) => x.nicknameJa === who.name)?.personality;
      const tastes = personality ? (c.dates.tastes[personality] ?? {}) : {};
      const tags = new Map(c.dates.spots.map((x) => [x.id, x.tags]));
      const liked = s.outing!.spots.filter((x) => (tags.get(x.id) ?? []).reduce((a, t) => a + (tastes[t] ?? 0), 0) > 0);
      const from = liked.length && unit('liked', cal.date) < 0.7 ? liked : s.outing!.spots;
      const spot = from[Math.floor(unit('spot', cal.date) * from.length)]!.id;
      const r = await job<ActionData>({ kind: 'stageAction', action: 'OUTING', partner, spot });
      if (r.event) {
        count(r.event, cal.phase, cal.date);
        await play(r.event, cal.date);
      }
    } else if (want === 'TALK' || want === 'COACHING') {
      const r = await job<ActionData>({ kind: 'stageAction', action: want });
      if (r.event) {
        count(r.event, cal.phase, cal.date);
        await play(r.event, cal.date);
      }
    } else await job<DayData>({ kind: 'advanceDay', action: 'REST' });
  } else {
    const d = await job<DayData>({ kind: 'advanceDay' });
    if (!d.turn) y.slotMs.push(performance.now() - t);
  }
}
if (y) {
  y.levels = await levels();
  y.club = await club(y.year);
}
await pool.close();

const total = c.events.length;
const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(0) : '0');
const kinds = [...new Set(c.events.map((e) => e.kind))].sort();
let cumulative = 0;
const rows = years.map((x) => {
  cumulative += x.newSeen;
  const ms = [...x.slotMs].sort((a, b) => a - b);
  return [
    String(x.year),
    String(x.events),
    (x.seasonEvents / Math.max(1, x.seasonDays)).toFixed(2),
    (x.offEvents / Math.max(1, x.offDays)).toFixed(2),
    `${pct(cumulative, total)}%`,
    `${pct(total - cumulative, total)}%`,
    ...kinds.map((k) => String(x.byKind.get(k) ?? 0)),
    ms.length ? ms[Math.floor(ms.length * 0.95)]!.toFixed(0) : '',
  ];
});
// The knack rate the AI clubs should match (T6-20): the user's knack levels a year over the
// user's player-weeks an AI player could get one in (a game with at least minSnapShare).
const minShare = c.abilityGrowth.epiphany.minSnapShare;
const weeksRows = await db.query(
  `SELECT s.year, COUNT(*) AS n FROM (
      SELECT m.season_id, x.player_id,
             MAX(CASE WHEN mx.off > 0 THEN 1.0 * x.snaps_off / mx.off ELSE 0 END, CASE WHEN mx.def > 0 THEN 1.0 * x.snaps_def / mx.def ELSE 0 END) AS share
        FROM match_player_stats x JOIN matches m ON m.match_id = x.match_id JOIN teams t ON t.team_id = x.team_id AND t.is_user = 1
        JOIN (SELECT match_id, team_id, MAX(snaps_off) AS off, MAX(snaps_def) AS def FROM match_player_stats GROUP BY match_id, team_id) mx
          ON mx.match_id = x.match_id AND mx.team_id = x.team_id
       WHERE m.status = 'FINAL' AND m.kind IN ('REGULAR', 'PLAYOFF')) q JOIN seasons s ON s.season_id = q.season_id
    WHERE q.share >= ? GROUP BY s.year`,
  [minShare],
);
const weeks = new Map(weeksRows.map((r) => [Number(r['year']), Number(r['n'])]));
const knackRows = years.map((x) => {
  const w = weeks.get(x.year) ?? 0;
  return [String(x.year), String(x.knacks), String(w), w ? (x.knacks / w).toFixed(4) : ''];
});
const castRows = [...cast].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 20).map(([n, k]) => [n, String(k)]);
// Each main character's story chapters seen by the end of each year (T7-16: not buried among fifteen).
const mains = c.characters.filter((x) => x.role === 'MAIN').map((x) => x.id).sort();
const chapters = (id: string) => c.events.filter((e) => e.kind === 'STORY' && e.id.startsWith(`${id}_story_`)).map((e) => e.id);
const storyRows = mains.map((id) => {
  const all = chapters(id);
  return [id, ...years.map((x) => `${all.filter((e) => (firstYear.get(e) ?? Infinity) <= x.year).length}/${all.length} ${x.levels.get(id) ?? ''}`)];
});
const never = c.events.filter((e) => !seen.has(e.id)).map((e) => e.id);
const romanceRows = years.map((x) => [String(x.year), String(x.confessions), String(x.datingStarted), String(x.lovers), String(x.anniversaries), String(x.friendship), String(x.venues)]);
const topicRows = years.map((x) => [String(x.year), String(x.topicsGot), String(x.topicsUsed), String(x.shortTalks), String(x.short), String(x.tailwindWeeks), x.tailwindWeeks ? (x.tailwindPct / x.tailwindWeeks).toFixed(1) : '0', String(x.studyDays), x.studyDays ? (x.studyCards / x.studyDays).toFixed(0) : '0']);
const clubRows = years.map((x) => [String(x.year), `${x.club.wins}-${x.club.losses}`, x.club.ovr.toFixed(1), x.club.league.toFixed(1), (x.club.ovr - x.club.league).toFixed(1), String(x.knacks)]);
const lockedRows = years.map((x) => [String(x.year), String(x.opened), String(x.left)]);
const messageRows = years.map((x) => [String(x.year), String(x.messages), String(x.messagesRight), String(x.promisesMade), String(x.promisesKept)]);
const datingRows = [...romanceLog.dating].sort((a, b) => (a[1] < b[1] ? -1 : 1)).map(([n, d]) => [n, d]);
const text = [
  '# Events (pnpm event-sim)',
  '',
  `${seasons} years, seed ${seed}, ${total} events in the content, settings fanService ${fanService >= 0 ? fanService : 'default'} / romance ${romance >= 0 ? romance : 'default'} / display ${display}, ${((performance.now() - t0) / 1000).toFixed(0)}s.`,
  'The GM talks to the one on the stage (55% of the action slots), takes someone out (15%), holds a session (15%) or rests; the choices by the seed.',
  '',
  '## By year',
  '',
  mdTable(['year', 'events', '/day in season', '/day off-season', 'seen (cumulative)', 'not seen', ...kinds, 'p95 ms a slot'], rows),
  '',
  '## Learning model (T15-10, T23-04, T23-09)',
  '',
  rightPerWeek < 0
    ? 'No model (`--learn`): actions need no topics.'
    : `\`--learn ${learnArg}\`: ${model?.days ?? 0} study day(s) a week, ${model?.limit ? `the ${model.limit}-card course` : `the day's cards up to ${learningJson.pace.perDayMax}`} (the learner of \`pnpm learn-sim\`, 87.5% right; a study day uses the day's action slots); a topic every ${topicRule.perTopic}, at most ${topicRule.cap}; costs talk ${costs.TALK} / session ${costs.COACHING} / outing ${costs.OUTING} / intimate spot ${costs.VENUE}. Short talks: actions the GM wanted without their topics, taken as today's short talk (T19-04); rests: the rest given up for want of topics.`,
  '',
  rightPerWeek < 0 ? '' : mdTable(['year', 'topics got', 'topics used', 'short talks', 'short (rests)', 'tailwind weeks', 'tailwind % (mean)', 'study days', 'cards / study day'], topicRows),
  '',
  '## The club (T15-10)',
  '',
  "The regular season's record, the top 24's mean OVR at the end of the year against the league's, and the knack levels from the events (the autopilot runs the club; learning points are not spent).",
  '',
  mdTable(['year', 'record', 'top 24 OVR', 'league', 'gap', 'knack levels'], clubRows),
  '',
  '## Locked scenes (T15-03)',
  '',
  `The scenes that begin on their own wait locked; the GM opens ${Math.round(openRate * 100)}% of them with the answers (\`--open\`), the others become letters he does not read.`,
  '',
  mdTable(['year', 'opened', 'left (letters)'], lockedRows),
  '',
  '## Messages and promises (T15-04)',
  '',
  `The GM answers ${answersPerDay} cards a day (\`--answers\`) and replies right to ${Math.round(rightRate * 100)}% of the messages (\`--right\`); a promise is kept at the next action slot.`,
  '',
  mdTable(['year', 'messages', 'replied right', 'promises made', 'promises kept'], messageRows),
  '',
  '## Knacks (docs/02 §11.10)',
  '',
  `The user's knack levels from the events, over the player-weeks with a snap share of ${minShare} or more: the rate an AI club's player gets one (\`ability_growth.json\` knack.aiPerWeek, now ${c.abilityGrowth.knack.aiPerWeek}).`,
  '',
  mdTable(['year', 'knack levels', 'player-weeks', 'per player-week'], knackRows),
  '',
  '## Story chapters seen by the end of the year (main characters; her affinity level then, or her club / status when she left)',
  '',
  mdTable(['who', ...years.map((x) => String(x.year))], storyRows),
  '',
  '## Romance (T7-17)',
  '',
  `Settings partners ${partners || 'default'}${onlyPartner ? `, only ${onlyPartner} accepted` : ''}. First confession: ${romanceLog.firstConfession || '(none)'}; first day of dating: ${romanceLog.firstDating || '(none)'} (the choices by the seed: about half the confessions are accepted).`,
  '',
  mdTable(['year', 'confessions', 'dating started', "lovers' events", 'anniversaries', 'friendship versions', 'intimate spots'], romanceRows),
  '',
  datingRows.length ? mdTable(['dating', 'since'], datingRows) : '(nobody dating)',
  '',
  `Living together (ADR-029): invitations ${romanceLog.invitations.join(', ') || '(none)'}; ${[...romanceLog.living].map(([n, d]) => `${n} since ${d} (${Math.round((Date.parse(d) - Date.parse(romanceLog.dating.get(n) ?? d)) / 86400000)} days after dating)`).join(', ') || 'nobody living together'}.`,
  '',
  '## Who is cast (top 20)',
  '',
  mdTable(['who', 'times'], castRows),
  '',
  `## Not seen in ${seasons} years (${never.length})`,
  '',
  never.length ? never.join(', ') : '(none)',
  '',
].join('\n');
const json = {
  years: years.map(({ slotMs: _ms, levels: _lv, ...x }) => ({ ...x, byKind: Object.fromEntries(x.byKind), byTrigger: Object.fromEntries(x.byTrigger) })),
  stories: Object.fromEntries(storyRows.map(([id, ...r]) => [id, r])),
  learn: learnArg || null,
  romance: { firstConfession: romanceLog.firstConfession, firstDating: romanceLog.firstDating, dating: Object.fromEntries(romanceLog.dating), living: Object.fromEntries(romanceLog.living), invitations: romanceLog.invitations },
  never,
};
writeReports(out, { 'event-sim.md': text, 'event-sim.json': `${JSON.stringify(json, null, 2)}\n` });
console.log(text);
