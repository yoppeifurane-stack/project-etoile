/**
 * Fumbles on contact (runs and yards after the catch) and what follows: who recovers, and the
 * defense's return.
 * @see docs/03_football_engine.md §7.7
 */
import { addAbilityLogits, rerollMode, rollCheck } from '../../abilities/apply.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import type { PlayerId, PlayerSnapshot, Slot } from '../../team/types.ts';
import type { ResolveContext } from '../pass/man.ts';
import { effOf } from '../pass/rush.ts';

export interface FumbleResult {
  /** The tackler at the fumble. */
  readonly tackler: PlayerId;
  readonly defenseRecovers: boolean;
  /** Defense return in yards (0 when the offense recovers). */
  readonly returnYards: number;
  /** The defense returned it for a touchdown. */
  readonly touchdown: boolean;
}

export interface FumbleInput extends ResolveContext {
  readonly carrier: PlayerSnapshot;
  readonly carrierSlot: Slot;
  readonly tackler: PlayerSnapshot;
  readonly tacklerSlot: Slot;
  /** A second tackler rallied (gang tackle). */
  readonly gang: boolean;
  readonly flog?: FactorLog;
}

/**
 * One contact: fumble = base − k_car (CAR − 70) + k_hit (HIT − 70) + gang, plus FUMBLE abilities
 * (ADD_LOGIT on `fumble`). On a fumble: recovery (defense `fumble.defenseRecovery`), then for the
 * defense a touchdown (`returnTd`) or a return ~ Exp(returnMean). Draws in that order.
 * @see docs/03 §7.7
 */
export function fumbleCheck(input: FumbleInput): FumbleResult | null {
  const { balance, rng } = input;
  const F = balance.fumble;
  const c = effOf(input, input.carrier, input.carrierSlot, true);
  const d = effOf(input, input.tackler, input.tacklerSlot, false);
  let p = Prob.logit('fumble', F.base)
    .add('fumble.carry', -F.k_car * (c('CAR') - 70))
    .add('fumble.hit', F.k_hit * (d('HIT') - 70));
  if (input.gang) p = p.add('fumble.gang', F.gang);
  const pair = [input.carrier.id, input.tackler.id];
  p = addAbilityLogits(p, input.mods, 'fumble', balance, pair);
  if (input.flog) p.record(input.flog);
  if (!rollCheck(rng, p.value, rerollMode(input.mods, 'fumble', pair))) return null;
  const defenseRecovers = rng.next() < F.defenseRecovery;
  if (!defenseRecovers)
    return { tackler: input.tackler.id, defenseRecovers, returnYards: 0, touchdown: false };
  const touchdown = rng.next() < F.returnTd;
  return {
    tackler: input.tackler.id,
    defenseRecovers,
    returnYards: touchdown ? 0 : rng.exponential(F.returnMean),
    touchdown,
  };
}
