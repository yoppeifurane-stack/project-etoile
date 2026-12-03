/** Which ability activations the commentary tells and which make a key play (docs/03 §13.1; T3-09b). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { keyAbility, notableAbilities, type AbilityTrigger } from '../../src/index.ts';

const fire = (playerId: string, abilityId: string, hook = 'PASS_RUSH'): AbilityTrigger =>
  ({ playerId, abilityId, hook }) as AbilityTrigger;
const rarity: Record<string, string> = {
  L: 'LEGENDARY',
  E: 'ELITE',
  R: 'RARE',
  U: 'UNCOMMON',
  N: 'NEGATIVE',
};
const rarityOf = (id: string) => rarity[id];
const who = { passer: 'QB', target: 'WR', tacklers: ['LB'], pressurer: 'DE' };

describe('notable abilities (T3-09b)', () => {
  it('principals only, once each, not the game start, rarest first, two at most', () => {
    const got = notableAbilities(
      [
        fire('OL', 'E'), // a lineman whose passive fired: not told
        fire('QB', 'U'),
        fire('QB', 'U'),
        fire('WR', 'R'),
        fire('DE', 'L', 'GAME_START'),
        fire('LB', 'N'),
      ],
      who,
      rarityOf,
    );
    assert.deepEqual(
      got.map((a) => `${a.playerId}:${a.abilityId}`),
      ['LB:N', 'WR:R'],
    );
  });

  it('only an Elite or Legendary activation by a principal makes a key play', () => {
    assert.equal(keyAbility([fire('OL', 'L')], who, rarityOf), false);
    assert.equal(keyAbility([fire('WR', 'R'), fire('QB', 'U')], who, rarityOf), false);
    assert.equal(keyAbility([fire('DE', 'E')], who, rarityOf), true);
    assert.equal(keyAbility([fire('QB', 'L', 'GAME_START')], who, rarityOf), false);
  });
});
