// Prints the golden digest. Run with different engines: `node` (V8) and `bun` (JavaScriptCore).
import { rngGoldenDigest } from './rng-golden.ts';
console.log(rngGoldenDigest());
