/**
 * Type-checks every tsconfig*.json under packages/ and apps/ (tsc --noEmit is set in the base config).
 * Usage: pnpm typecheck
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const localTsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const [cmd, prefix] = existsSync(localTsc) ? [process.execPath, [localTsc]] : ['tsc', []];

const configs: string[] = [];
for (const group of ['packages', 'apps']) {
  const dir = join(root, group);
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir).sort()) {
    const pkg = join(dir, name);
    if (!existsSync(pkg)) continue;
    for (const file of readdirSync(pkg).sort()) {
      if (/^tsconfig(\.[\w-]+)?\.json$/.test(file)) configs.push(join(pkg, file));
    }
  }
}

configs.push(join(root, 'tools', 'tsconfig.json'));

let failed = 0;
for (const config of configs) {
  const rel = config.slice(root.length);
  const res = spawnSync(cmd, [...prefix, '-p', config], { stdio: 'inherit' });
  if (res.status !== 0) {
    failed++;
    console.error(`✗ ${rel}`);
  } else {
    console.log(`✓ ${rel}`);
  }
}
process.exit(failed === 0 ? 0 : 1);
