import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENGINE_VERSION } from '../../src/index.ts';
import { goldenChecksums } from './match-golden.ts';
import { rngGoldenDigest } from './rng-golden.ts';

/**
 * If this fails, the random sequence or dmath results changed. That changes every simulated
 * match. Only update the pinned value intentionally, together with ENGINE_VERSION.
 * Cross-engine check: `pnpm check:golden-jsc`.
 */
const PINNED_DIGEST = '76b90bf3aae72dad';

describe('golden digest', () => {
  it('rng and dmath produce the pinned bit-exact results', () => {
    assert.equal(rngGoldenDigest(), PINNED_DIGEST);
  });
});

/**
 * The 20 golden matches (docs/03 §14.3). If a checksum changed on purpose: raise
 * ENGINE_VERSION (packages/engine/src/version.ts), run `pnpm golden:update`, and write the
 * reason in the commit message. If not on purpose, the change broke determinism.
 */
describe('golden matches', () => {
  const pinned = JSON.parse(readFileSync(new URL('./matches.json', import.meta.url), 'utf8')) as {
    engineVersion: string;
    checksums: Record<string, string>;
  };

  it('are pinned for this engine version', () => {
    assert.equal(
      pinned.engineVersion,
      ENGINE_VERSION,
      'run pnpm golden:update after raising the version',
    );
    assert.equal(Object.keys(pinned.checksums).length, 20);
  });

  it('reproduce their pinned checksums', () => {
    const now = goldenChecksums();
    for (const [name, sum] of Object.entries(pinned.checksums))
      assert.equal(now[name], sum, `${name}: the simulation changed (see the comment above)`);
  });
});
