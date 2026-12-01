/**
 * The match calls the ability hooks at the breaks and at every play (docs/03 §5.1, §5.4).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BalanceSchema, CommentarySchema, RuleSetSchema } from '@etoile/content';
import {
  NO_ABILITIES,
  createMatch,
  simulateMatch,
  standardTeam,
  type HookContext,
  type HookId,
  type MatchSetup,
  type ModifierProvider,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${file}`, import.meta.url), 'utf8'));
const base = {
  rules: RuleSetSchema.parse(read('rules.json')),
  balance: BalanceSchema.parse(read('balance.json')),
  commentary: CommentarySchema.parse(read('commentary.ja.json')),
  options: { playoff: false },
  content: content().pack,
  home: standardTeam('HOME'),
  away: standardTeam('AWAY'),
};
const setup = (seed: bigint, abilities?: ModifierProvider): MatchSetup => ({
  ...base,
  seed,
  ...(abilities ? { abilities } : {}),
});

/** Records every call; returns nothing. */
function spy(): { provider: ModifierProvider; calls: HookContext[] } {
  const calls: HookContext[] = [];
  return { provider: { collect: (ctx) => (calls.push(ctx), []) }, calls };
}

const count = (calls: HookContext[], hook: HookId) => calls.filter((c) => c.hook === hook).length;

describe('hooks in the match flow', () => {
  it('without abilities the match is exactly the same as with the empty provider', () => {
    for (const seed of [1n, 2n, 3n]) {
      assert.deepEqual(simulateMatch(setup(seed)), simulateMatch(setup(seed, NO_ABILITIES)));
      assert.deepEqual(simulateMatch(setup(seed)), simulateMatch(setup(seed, spy().provider)));
    }
  });

  it('calls GAME_START once, HALF_START for the second half, DRIVE_START per drive, PLAY_START per play', () => {
    const { provider, calls } = spy();
    const result = simulateMatch(setup(11n, provider));
    assert.equal(count(calls, 'GAME_START'), 1);
    assert.equal(calls[0]!.hook, 'GAME_START');
    assert.equal(count(calls, 'HALF_START'), result.overtime ? 2 : 1);
    assert.equal(count(calls, 'PLAY_START'), result.plays.length);
    const drives = new Set(
      calls.filter((c) => c.hook === 'DRIVE_START').map((c) => c.state.driveNo),
    );
    assert.equal(drives.size, count(calls, 'DRIVE_START'), 'one call per drive');
    assert.ok(drives.size > 10);
    for (const c of calls.filter((x) => x.hook === 'DRIVE_START'))
      assert.equal(c.state.phase, 'SCRIMMAGE');
    const half = calls.find((c) => c.hook === 'HALF_START')!;
    assert.equal(half.state.period, 3);
  });

  it('records triggered abilities on the play and in the match result', () => {
    const provider: ModifierProvider = {
      collect: (ctx) =>
        ctx.hook === 'PLAY_START' && ctx.state.phase === 'SCRIMMAGE'
          ? [
              {
                playerId: `${ctx.state.possession}-QB1`,
                abilityId: 'TEST_ALWAYS',
                hook: 'PLAY_START',
                modifier: { op: 'GRANT_OPTION', option: 'NOTHING' },
              },
            ]
          : [],
    };
    const plain = simulateMatch(setup(4n));
    const withAbility = simulateMatch(setup(4n, provider));
    // Nothing applies GRANT_OPTION yet, so the football is the same …
    // (an ability activation makes a key play: docs/03 §13.1, T1-21)
    assert.deepEqual(
      withAbility.plays.map(({ abilities: _a, text: _t, isKeyPlay: _k, ...p }) => p),
      plain.plays.map(({ abilities: _a, text: _t, isKeyPlay: _k, ...p }) => p),
    );
    assert.ok(withAbility.plays.filter((p) => p.abilities.length > 0).every((p) => p.isKeyPlay));
    // … but the triggers are recorded.
    const snap = withAbility.plays.filter((p) => p.kind === 'RUN' || p.kind === 'PASS');
    assert.ok(
      snap.every((p) => p.abilities.length === 1 && p.abilities[0]!.abilityId === 'TEST_ALWAYS'),
    );
    assert.equal(
      withAbility.abilityTriggers.length,
      withAbility.plays.filter((p) => p.abilities.length > 0).length,
    );
    assert.ok(withAbility.abilityTriggers.every((t) => t.playNo > 0 && t.hook === 'PLAY_START'));
    assert.deepEqual(plain.abilityTriggers, []);
  });

  it('the hooks are called with the state of the coming play', () => {
    const { provider, calls } = spy();
    const sim = createMatch(setup(21n, provider));
    const first = sim.step()!;
    const playStart = calls.find((c) => c.hook === 'PLAY_START')!;
    assert.equal(playStart.state.playNo + 1, first.no);
  });
});
