/**
 * Which ability activations are worth telling (docs/03 §13.1, §13.3; T3-09b). Every activation
 * stays in `PlayRecord.abilities` (analysis, the 「なぜ？」 panel), but the commentary names at most
 * two, and only an Elite or Legendary one makes a key play:
 * - only the play's principals (passer, target, carrier, first tackler, pressurer, coverage
 *   defender, interceptor, fumble forcer, kicker, returner) — not every lineman whose passive fired;
 * - not the start-of-game hook (the whole lineup fires it on the opening kickoff);
 * - one line per player and ability, rarest first (Legendary, Elite, negative, Rare, Uncommon).
 * @see docs/03_football_engine.md §13.1
 */
import type { AbilityTrigger } from '../abilities/index.ts';
import type { PlayerId } from '../team/types.ts';
import type { PlayPlayers } from './types.ts';

/** Most ability lines in one play's commentary. */
export const MAX_ABILITY_LINES = 2;

const RANK: Readonly<Record<string, number>> = {
  LEGENDARY: 5,
  ELITE: 4,
  NEGATIVE: 3,
  RARE: 2,
  UNCOMMON: 1,
};
/** Rarities whose activation makes a key play. */
const KEY_RARITIES = new Set(['LEGENDARY', 'ELITE']);

/** The players a play is about. */
export function principals(who: PlayPlayers): Set<PlayerId> {
  return new Set(
    [
      who.passer,
      who.target,
      who.carrier,
      who.tacklers[0],
      who.pressurer,
      who.defender,
      who.interceptor,
      who.forcedFumble,
      who.kicker,
      who.returner,
    ].filter((x): x is PlayerId => x !== undefined),
  );
}

/** The activations to tell, rarest first, at most `MAX_ABILITY_LINES`. */
export function notableAbilities(
  abilities: readonly AbilityTrigger[],
  who: PlayPlayers,
  rarityOf: (abilityId: string) => string | undefined,
): AbilityTrigger[] {
  const main = principals(who);
  const seen = new Set<string>();
  const kept: { a: AbilityTrigger; rank: number; i: number }[] = [];
  abilities.forEach((a, i) => {
    const k = `${a.playerId}\u0000${a.abilityId}`;
    if (seen.has(k) || a.hook === 'GAME_START' || !main.has(a.playerId)) return;
    seen.add(k);
    kept.push({ a, rank: RANK[rarityOf(a.abilityId) ?? ''] ?? 0, i });
  });
  return kept
    .sort((x, y) => y.rank - x.rank || x.i - y.i)
    .slice(0, MAX_ABILITY_LINES)
    .map((x) => x.a);
}

/** An Elite or Legendary activation by a principal makes a key play. */
export function keyAbility(
  abilities: readonly AbilityTrigger[],
  who: PlayPlayers,
  rarityOf: (abilityId: string) => string | undefined,
): boolean {
  return notableAbilities(abilities, who, rarityOf).some((a) =>
    KEY_RARITIES.has(rarityOf(a.abilityId) ?? ''),
  );
}
