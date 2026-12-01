/**
 * @etoile/engine — PROJECT ÉTOILE football simulation engine.
 * Pure and deterministic: no DOM, no Node APIs, no Math.random, no Date.
 *
 * @see docs/03_football_engine.md
 */
export * from './rng/index.ts';
export * from './state/index.ts';
export * from './match/index.ts';
export * from './team/index.ts';
export * from './effective/index.ts';
export * from './prob/index.ts';
export * from './abilities/index.ts';
export * from './resolve/index.ts';
export * from './analysis/index.ts';
export * from './situation/index.ts';
export * from './coach/index.ts';

export { ENGINE_VERSION } from './version.ts';
