/**
 * `pnpm learn-sim` (T23-04, docs/05 §8, §14 KPI10・KPI11): a learner of the built-in words in the
 * four default forms, stepped day by day on the learning calendar for `--years` (4), studying on
 * 1, 2 or 3 days a week every card of that day, about `--right` (0.875) right. Per year: the words
 * met, the cards a game day on average, and per session the reviews and new cards, the points, the
 * topics and the tailwind's answers. Deterministic for `--seed`. Written under `reports/` (or `--out`).
 *
 *   pnpm learn-sim [--years 4] [--pace 4] [--seed 1] [--right 0.875] [--days 1,2,3] [--out reports]
 * @see docs/02_gdd.md §10.14
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addDays, type VocabItem } from '../packages/learning/src/index.ts';
import { arg } from './lib/cli.ts';
import { createLearner, type LearnerConfig, type SessionResult } from './lib/learner.ts';
import { mdTable, writeReports } from './lib/report.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8')) as unknown;

/** The built-in decks (the app's `setup.ts`): Core A1–C1 and Paris. */
export function builtinItems(): VocabItem[] {
  return ['core_a1', 'core_a2', 'core_b1', 'core_b2', 'core_c1', 'paris'].flatMap((d) => (json(`content/vocab/${d}.json`) as { items: VocabItem[] }).items);
}

/** The study days of a week (0 Sunday … 6 Saturday) for 1, 2 or 3 days. */
export const STUDY_WEEKDAYS: Readonly<Record<number, readonly number[]>> = { 1: [3], 2: [2, 5], 3: [1, 3, 5] };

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
}

/**
 * Runs one learner: `days` a week for `years` from `start`; the sessions and the rows a year.
 * @see docs/05_balance.md §14
 */
export function runLearner(items: readonly VocabItem[], cfg: LearnerConfig, o: { readonly days: number; readonly years: number; readonly pace: number; readonly right: number; readonly seed: number; readonly start: string }) {
  const learner = createLearner(items, cfg, { years: o.pace, right: o.right, seed: o.seed, start: o.start });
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
  const daysList = arg('days', '1,2,3').split(',').map(Number);
  const items = builtinItems();
  const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
  const parts: string[] = [
    `# learn-sim`,
    '',
    `${items.length} built-in words, forms RECOG・RECALL・LISTEN・CONTEXT, one round in ${pace} years, ${Math.round(right * 100)}% right, seed ${seed}, from ${start}. A session takes every card of that day. Topics: one every ${lj.topics.perTopic} graded right answers (the cap ${lj.topics.cap} left out here); the tailwind's answers are the same graded right answers (stock up to ${lj.tailwind.cap}, ${lj.tailwind.perWeek} a week drawn).`,
  ];
  const summary: string[][] = [];
  for (const days of daysList) {
    const t0 = performance.now();
    const { rows, done, total } = runLearner(items, lj, { days, years, pace, right, seed, start });
    const per = (x: YearRow, v: number) => (x.sessions ? v / x.sessions : 0);
    parts.push(
      '',
      `## ${days} day(s) a week`,
      '',
      `All ${total} words met: ${done ?? `not within ${years} years`}.`,
      '',
      mdTable(
        ['year', 'sessions', 'new words', 'met', 'cards / game day', 'reviews / session', 'new cards / session', 'cards / session (max)', 'points / session', 'topics / session', 'tailwind answers / session'],
        rows.map((x) => [
          String(x.year), String(x.sessions), String(x.newWords), String(x.met), r1(x.cards / 365), r1(per(x, x.reviews)), r1(per(x, x.fresh)), `${r1(per(x, x.cards))} (${x.maxSession})`,
          r1(per(x, x.points)), r1(per(x, x.gradedRight) / lj.topics.perTopic), r1(per(x, x.gradedRight)),
        ]),
      ),
    );
    const all = rows.reduce((a, x) => ({ s: a.s + x.sessions, c: a.c + x.cards }), { s: 0, c: 0 });
    summary.push([String(days), done ?? '—', r1(all.c / (365 * rows.length)), r1(all.c / Math.max(1, all.s))]);
    console.log(`${days} day(s) a week: done ${done ?? '—'}, ${r1(all.c / (365 * rows.length))} cards a game day, ${r1(all.c / Math.max(1, all.s))} a session (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
  }
  parts.splice(3, 0, '', mdTable(['days a week', 'all words met', 'cards / game day', 'cards / session'], summary));
  const out = arg('out', 'reports');
  writeReports(resolve(root, out), { 'learn-sim.md': parts.join('\n') + '\n' });
  console.log(`→ ${join(out, 'learn-sim.md')}`);
}
