import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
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
