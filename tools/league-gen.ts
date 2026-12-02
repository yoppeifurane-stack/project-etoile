/**
 * Writes the 24 generated clubs into content/league.json (ADR-004, T2-18), keeping the main clubs.
 * Run once; the result is committed so names and history stay put. `--check` only compares.
 * @see docs/adr/ADR-004-32-team-league.md, tools/lib/league-gen.ts
 * Usage: pnpm league-gen [--check]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LeagueSchema } from '../packages/content/src/index.ts';
import { generateClubs } from './lib/league-gen.ts';

const file = join(new URL('..', import.meta.url).pathname, 'content', 'league.json');
const raw = JSON.parse(readFileSync(file, 'utf8')) as { teams: { main: boolean }[] };
const main = raw.teams.filter((t) => t.main);
const generated = generateClubs({ ...raw, teams: main } as unknown as Parameters<
  typeof generateClubs
>[0]);
const next = { ...raw, teams: [...main, ...generated] };
if (process.argv.includes('--check')) {
  const same = JSON.stringify(raw.teams) === JSON.stringify(next.teams);
  console.log(
    same
      ? '✓ content/league.json matches the generator'
      : '✗ content/league.json differs from the generator (run pnpm league-gen)',
  );
  process.exit(same ? 0 : 1);
}
LeagueSchema.parse(next);
writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
console.log(`wrote ${generated.length} generated clubs to content/league.json`);
for (const t of generated)
  console.log(
    `  ${t.division.padEnd(6)} ${t.id} ${t.name.padEnd(28)} ${t.personality.padEnd(10)} ${t.roster.level}  ${t.colors.primary} ${t.colors.secondary}`,
  );
