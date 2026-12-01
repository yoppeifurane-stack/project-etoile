// Prints the golden digests. Run with different engines: `node` (V8) and `bun` (JavaScriptCore).
import { matchGoldenDigest } from './match-golden.ts';
import { rngGoldenDigest } from './rng-golden.ts';
console.log(`rng ${rngGoldenDigest()}`);
console.log(`matches ${matchGoldenDigest()}`);
