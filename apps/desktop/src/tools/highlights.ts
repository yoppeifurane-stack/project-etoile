/**
 * `pnpm highlights` (T20-02, docs/05 §14 KPI7): plays the user's games of a season the way the
 * viewer does (the same worker code over sql.js) and counts the highlights a game (core
 * `highlightOf`, `content/match_highlights.json`): the mean, the range and the share of each reason.
 * Target: 8–15 a game.
 *   pnpm highlights [--seeds 2] [--games 17] [--out reports]
 * @see docs/05_balance.md §14
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { arg, intArg } from '../../../../tools/lib/cli.ts';
import { mdTable, writeReports } from '../../../../tools/lib/report.ts';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from '../worker/jobs.ts';
import type { MatchFinishData, MatchStartData, PlayView } from '../ipc/protocol.ts';

const seeds = intArg('seeds', 2);
const games = intArg('games', 17);
const out = arg('out', 'reports');
const require = createRequire(import.meta.url);
const SQL = await initSqlJs({ locateFile: (f: string) => join(dirname(require.resolve('sql.js/dist/sql-wasm.wasm')), f) });

const per: number[] = [];
const keys: number[] = [];
const reasons = new Map<string, number>();
for (let s = 0; s < seeds; s++) {
  const db = browserSaveStore(SQL).executor;
  await runJob({ kind: 'newGame', masterSeed: String(20270301 + s), difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z' }, db);
  for (let g = 0; g < games; g++) {
    let start: MatchStartData;
    try {
      start = ((await runJob({ kind: 'matchStart' }, db)) as { data: MatchStartData }).data;
    } catch {
      break;
    }
    const end = ((await runJob({ kind: 'matchFinish' }, db)) as { data: MatchFinishData }).data;
    const plays: PlayView[] = [...start.plays, ...end.plays];
    const hs = plays.filter((p) => p.highlight);
    per.push(hs.length);
    keys.push(plays.filter((p) => p.key).length);
    for (const p of hs) reasons.set(p.highlight!, (reasons.get(p.highlight!) ?? 0) + 1);
  }
}
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const total = per.reduce((a, b) => a + b, 0);
const sorted = [...per].sort((a, b) => a - b);
const lines = [
  `# Highlights a game (T20-02, KPI7: 8–15)`,
  '',
  `${per.length} games (${seeds} seeds). Mean ${mean(per).toFixed(1)}, median ${sorted[Math.floor(sorted.length / 2)] ?? 0}, range ${sorted[0] ?? 0}–${sorted.at(-1) ?? 0}; the engine's key plays ${mean(keys).toFixed(1)} a game.`,
  '',
  mdTable(['reason', 'a game', 'share'], [...reasons].sort(([a], [b]) => (a < b ? -1 : 1)).map(([r, n]) => [r, (n / per.length).toFixed(1), `${Math.round((100 * n) / Math.max(1, total))}%`])),
  '',
];
console.log(lines.join('\n'));
writeReports(out, { 'highlights.md': lines.join('\n') });
