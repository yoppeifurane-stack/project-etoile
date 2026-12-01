/**
 * The golden matches (docs/03 §14.3): 20 fixed matches whose checksums are pinned in
 * matches.json. Any change to the simulation changes some of them; update the pins only on
 * purpose, with ENGINE_VERSION raised (`pnpm golden:update`).
 * Uses node:fs only to read content, so it also runs under Bun (JavaScriptCore).
 */
import { readFileSync } from 'node:fs';
import { CommentarySchema } from '../../../content/src/index.ts';
import { createRng, simulateMatch, standardTeam, type TeamSnapshot } from '../../src/index.ts';
import { ATTR_CODES } from '../../src/team/attrs.ts';
import { hash64, formatSeed } from '../../src/rng/seed.ts';
import { content } from '../support/content.ts';

/** A standard team whose ratings are spread 40–99 from a seed (still deterministic). */
export function spreadTeam(teamId: string, seed: bigint): TeamSnapshot {
  const base = standardTeam(teamId);
  const rng = createRng(seed, `roster-${teamId}`);
  return {
    ...base,
    players: base.players.map((p) => ({
      ...p,
      attrs: Object.fromEntries(ATTR_CODES.map((c) => [c, rng.int(40, 99)])) as typeof p.attrs,
    })),
  };
}

export interface GoldenCase {
  readonly name: string;
  readonly seed: bigint;
  readonly home: TeamSnapshot;
  readonly away: TeamSnapshot;
  readonly options: {
    playoff: boolean;
    neutralSite?: boolean;
    penaltyRate?: number;
    injuryRate?: number;
  };
}

/** The 20 golden cases. */
export function goldenCases(): GoldenCase[] {
  const std = (s: string) => standardTeam(s);
  const cases: GoldenCase[] = [];
  for (let i = 0; i < 8; i++)
    cases.push({
      name: `standard-${i}`,
      seed: 1000n + BigInt(i),
      home: std('HOME'),
      away: std('AWAY'),
      options: { playoff: false },
    });
  cases.push({
    name: 'neutral-0',
    seed: 2000n,
    home: std('HOME'),
    away: std('AWAY'),
    options: { playoff: false, neutralSite: true },
  });
  cases.push({
    name: 'neutral-1',
    seed: 2001n,
    home: std('HOME'),
    away: std('AWAY'),
    options: { playoff: false, neutralSite: true },
  });
  cases.push({
    name: 'playoff-0',
    seed: 3000n,
    home: std('HOME'),
    away: std('AWAY'),
    options: { playoff: true },
  });
  cases.push({
    name: 'playoff-1',
    seed: 3001n,
    home: std('HOME'),
    away: std('AWAY'),
    options: { playoff: true },
  });
  cases.push({
    name: 'no-penalties',
    seed: 4000n,
    home: std('HOME'),
    away: std('AWAY'),
    options: { playoff: false, penaltyRate: 0 },
  });
  cases.push({
    name: 'many-penalties',
    seed: 4001n,
    home: std('HOME'),
    away: std('AWAY'),
    options: { playoff: false, penaltyRate: 2 },
  });
  cases.push({
    name: 'no-injuries',
    seed: 4002n,
    home: std('HOME'),
    away: std('AWAY'),
    options: { playoff: false, injuryRate: 0 },
  });
  cases.push({
    name: 'many-injuries',
    seed: 4003n,
    home: std('HOME'),
    away: std('AWAY'),
    options: { playoff: false, injuryRate: 3 },
  });
  for (let i = 0; i < 4; i++)
    cases.push({
      name: `spread-${i}`,
      seed: 5000n + BigInt(i),
      home: spreadTeam('HOME', 50n + BigInt(i)),
      away: spreadTeam('AWAY', 60n + BigInt(i)),
      options: { playoff: false },
    });
  return cases;
}

/** Each case's checksum, by name. */
export function goldenChecksums(): Record<string, string> {
  const c = content();
  const commentary = CommentarySchema.parse(
    JSON.parse(
      readFileSync(new URL('../../../../content/commentary.ja.json', import.meta.url), 'utf8'),
    ),
  );
  const out: Record<string, string> = {};
  for (const g of goldenCases()) {
    const r = simulateMatch({
      seed: g.seed,
      rules: c.rules,
      balance: c.balance,
      commentary,
      content: c.pack,
      epTable: c.epTable,
      home: g.home,
      away: g.away,
      options: g.options,
    });
    out[g.name] = r.checksum;
  }
  return out;
}

/** One digest over all golden checksums (for the cross-engine check). */
export function matchGoldenDigest(): string {
  const sums = goldenChecksums();
  return formatSeed(
    hash64(
      'golden-matches',
      ...Object.keys(sums)
        .sort()
        .map((k) => `${k}:${sums[k]}`),
    ),
  );
}
