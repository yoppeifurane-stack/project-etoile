/**
 * `pnpm learn-sim` (T23-04, T23-09, docs/05 §8, §14 KPI10〜KPI12): a learner of the built-in words
 * in the default forms, stepped day by day on the learning calendar for `--years` (4), studying on
 * 1〜7 days a week every card of that day up to the day's limit (`--perDayMax`, the content's 100;
 * 0 for none), about `--right` (0.875) right. Per year: the words met, the cards a game day on
 * average, and per session the reviews and new cards (average and most), the due cards left for
 * the next study day (average and most), the points, the topics and the tailwind's answers; the
 * day every word was met and the retention assumed. `--forms`, `--maxInterval` and `--retention`
 * try other numbers than the content's (T23-09's candidates). Deterministic for `--seed`. Written
 * under `reports/` (or `--out`).
 *
 *   pnpm learn-sim [--years 4] [--pace 4] [--seed 1] [--right 0.875] [--days 6,2] [--perDayMax 100]
 *                  [--forms RECOG,LISTEN] [--maxInterval 365] [--retention 0.9] [--out reports]
 * @see docs/02_gdd.md §10.14
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODES, addDays, type Mode, type VocabItem } from '../packages/learning/src/index.ts';
import { arg } from './lib/cli.ts';
import { createLearner, type LearnerConfig, type SessionResult } from './lib/learner.ts';
import { mdTable, writeReports } from './lib/report.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8')) as unknown;

/** The built-in decks (the app's `setup.ts`): Core A1–C1 and Paris. */
export function builtinItems(): VocabItem[] {
  return ['core_a1', 'core_a2', 'core_b1', 'core_b2', 'core_c1', 'paris'].flatMap((d) => (json(`content/vocab/${d}.json`) as { items: VocabItem[] }).items);
}

/** The study days of a week (0 Sunday … 6 Saturday) for 1 to 7 days (6: Monday to Saturday, T23-09). */
export const STUDY_WEEKDAYS: Readonly<Record<number, readonly number[]>> = {
  1: [3],
  2: [2, 5],
  3: [1, 3, 5],
  4: [1, 2, 4, 5],
  5: [1, 2, 3, 4, 5],
  6: [1, 2, 3, 4, 5, 6],
  7: [0, 1, 2, 3, 4, 5, 6],
};

export interface YearRow {
  readonly year: number;
  readonly sessions: number;
  readonly newWords: number;
  readonly met: number;
  readonly cards: number;
  readonly reviews: number;
  readonly fresh: number;
  readonly points: number;
  readonly gradedRight: number;
  readonly maxSession: number;
  /** The due cards left for the next study day: the sum over the sessions, and the most. */
  readonly backlog: number;
  readonly maxBacklog: number;
}

/**
 * Runs one learner: `days` a week for `years` from `start`; the sessions and the rows a year.
 * @see docs/05_balance.md §14
 */
export function runLearner(
  items: readonly VocabItem[],
  cfg: LearnerConfig,
  o: { readonly days: number; readonly years: number; readonly pace: number; readonly right: number; readonly seed: number; readonly start: string; readonly forms?: readonly Mode[]; readonly perDayMax?: number },
) {
  const learner = createLearner(items, cfg, { years: o.pace, right: o.right, seed: o.seed, start: o.start, ...(o.forms ? { forms: o.forms } : {}), ...(o.perDayMax !== undefined ? { perDayMax: o.perDayMax } : {}) });
  const weekdays = STUDY_WEEKDAYS[o.days] ?? [];
  const sessions: SessionResult[][] = [];
  let done: string | null = null;
  for (let y = 0; y < o.years; y++) {
    const mine: SessionResult[] = [];
    for (let d = 0; d < 365; d++) {
      const date = addDays(o.start, y * 365 + d);
      if (!weekdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay())) continue;
      mine.push(learner.study(date));
      if (done === null && learner.met >= learner.total) done = date;
    }
    sessions.push(mine);
  }
  let met = 0;
  const rows: YearRow[] = sessions.map((s, i) => {
    const sum = (f: (x: SessionResult) => number) => s.reduce((a, x) => a + f(x), 0);
    met += sum((x) => x.newWords);
    return {
      year: i + 1,
      sessions: s.length,
      newWords: sum((x) => x.newWords),
      met,
      cards: sum((x) => x.reviews + x.fresh),
      reviews: sum((x) => x.reviews),
      fresh: sum((x) => x.fresh),
      points: sum((x) => x.points),
      gradedRight: sum((x) => x.gradedRight),
      maxSession: Math.max(0, ...s.map((x) => x.reviews + x.fresh)),
      backlog: sum((x) => x.backlog),
      maxBacklog: Math.max(0, ...s.map((x) => x.backlog)),
    };
  });
  return { rows, done, total: learner.total };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lj = json('content/learning.json') as LearnerConfig & { topics: { perTopic: number; cap: number }; tailwind: { perWeek: number; cap: number } };
  const years = Number(arg('years', '4'));
  const pace = Number(arg('pace', '4'));
  const seed = Number(arg('seed', '1'));
  const right = Number(arg('right', '0.875'));
  const start = arg('start', '2027-03-01');
  const daysList = arg('days', '6,2').split(',').map(Number);
  const perDayMax = Number(arg('perDayMax', String(lj.pace.perDayMax)));
  const formsArg = arg('forms', '');
  const forms = formsArg ? (formsArg.split(',').filter((m) => (MODES as readonly string[]).includes(m)) as Mode[]) : undefined;
  const srs = { ...lj.srs, maxIntervalDays: Number(arg('maxInterval', String(lj.srs.maxIntervalDays))), retention: Number(arg('retention', String(lj.srs.retention))) };
  const cfg: LearnerConfig = { ...lj, srs };
  const items = builtinItems();
  const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
  const formsShown = (forms ?? lj.forms.default).join('・');
  const parts: string[] = [
    `# learn-sim`,
    '',
    `${items.length} built-in words, forms ${formsShown}, one round in ${pace} years, ${Math.round(right * 100)}% right, seed ${seed}, from ${start}. A session takes the cards of that day, at most ${perDayMax > 0 ? perDayMax : 'any number'} (T23-09); the due cards over that wait for the next study day ("left"). Retention assumed ${srs.retention}, the longest interval ${srs.maxIntervalDays} days. Topics: one every ${lj.topics.perTopic} graded right answers (the cap ${lj.topics.cap} left out here); the tailwind's answers are the same graded right answers (stock up to ${lj.tailwind.cap}, ${lj.tailwind.perWeek} a week drawn).`,
  ];
  const summary: string[][] = [];
  for (const days of daysList) {
    const t0 = performance.now();
    const { rows, done, total } = runLearner(items, cfg, { days, years, pace, right, seed, start, ...(forms ? { forms } : {}), perDayMax });
    const per = (x: YearRow, v: number) => (x.sessions ? v / x.sessions : 0);
    parts.push(
      '',
      `## ${days} day(s) a week`,
      '',
      `All ${total} words met: ${done ?? `not within ${years} years`}.`,
      '',
      mdTable(
        ['year', 'sessions', 'new words', 'met', 'cards / game day', 'reviews / session', 'new cards / session', 'cards / session (max)', 'left / session (max)', 'points / session', 'topics / session', 'tailwind answers / session'],
        rows.map((x) => [
          String(x.year), String(x.sessions), String(x.newWords), String(x.met), r1(x.cards / 365), r1(per(x, x.reviews)), r1(per(x, x.fresh)), `${r1(per(x, x.cards))} (${x.maxSession})`,
          `${r1(per(x, x.backlog))} (${x.maxBacklog})`, r1(per(x, x.points)), r1(per(x, x.gradedRight) / lj.topics.perTopic), r1(per(x, x.gradedRight)),
        ]),
      ),
    );
    const all = rows.reduce((a, x) => ({ s: a.s + x.sessions, c: a.c + x.cards }), { s: 0, c: 0 });
    const last = rows[rows.length - 1];
    const lastLeft = last ? `${r1(per(last, last.backlog))} (${last.maxBacklog})` : '—';
    summary.push([String(days), done ?? '—', r1(all.c / (365 * rows.length)), r1(all.c / Math.max(1, all.s)), String(Math.max(0, ...rows.map((x) => x.maxSession))), lastLeft]);
    console.log(
      `${days} day(s) a week: done ${done ?? '—'}, ${r1(all.c / (365 * rows.length))} cards a game day, ${r1(all.c / Math.max(1, all.s))} a session (max ${Math.max(0, ...rows.map((x) => x.maxSession))}), year ${rows.length} left ${lastLeft} (${((performance.now() - t0) / 1000).toFixed(1)}s)`,
    );
  }
  parts.splice(3, 0, '', mdTable(['days a week', 'all words met', 'cards / game day', 'cards / session', 'most in a session', `left in year ${years} (max)`], summary));
  const out = arg('out', 'reports');
  writeReports(resolve(root, out), { 'learn-sim.md': parts.join('\n') + '\n' });
  console.log(`→ ${join(out, 'learn-sim.md')}`);
}
