/**
 * What happens at the catch point: interception, incompletion, pass breakup, catch or drop.
 * @see docs/03_football_engine.md §6.8.4
 */
import { addAbilityLogits, rerollMode, rollCheck } from '../../abilities/apply.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import { clamp, logit } from '../../rng/dmath.ts';
import type { PlayerSnapshot, Slot } from '../../team/types.ts';
import type { ResolveContext } from './man.ts';
import { effOf } from './rush.ts';

export type CatchResult = 'COMPLETE' | 'INCOMPLETE' | 'DROP' | 'PASS_DEFENSED' | 'INT';

export interface CatchInput extends ResolveContext {
  /** Ball quality (§6.8.3). */
  readonly q: number;
  readonly sepCatch: number;
  readonly receiver: PlayerSnapshot;
  readonly receiverSlot: Slot;
  /** Man: the covering defender; zone: the defender with the most of the load; null: nobody. */
  readonly defender: PlayerSnapshot | null;
  readonly defenderSlot: Slot | null;
  readonly flog?: FactorLog;
}

/** A plain probability as a recorded Prob (0 and 1 are kept just inside). */
function chance(check: string, factor: string, p: number, input: CatchInput): Prob {
  let prob = Prob.logit(check, 0).add(factor, logit(clamp(p, 1e-4, 1 - 1e-4)));
  prob = addAbilityLogits(prob, input.mods, check, input.balance);
  if (input.flog) prob.record(input.flog);
  return prob;
}

/**
 * The catch decision tree. Random draws in order of the branches taken.
 * Checks: `interception` (wild throw / after a breakup), `passDefense`, `catch`. @see §6.8.4
 */
export function resolveCatch(input: CatchInput): CatchResult {
  const { q, sepCatch, rng, balance } = input;
  const C = balance.catch;
  const P = balance.pd;
  const w = effOf(input, input.receiver, input.receiverSlot, true);
  const d =
    input.defender && input.defenderSlot
      ? effOf(input, input.defender, input.defenderSlot, false)
      : null;

  if (q < C.wildQ) {
    if (!d) return 'INCOMPLETE';
    const p = C.wildIntBase + C.wildIntK * Math.max(0, C.wildSepRef - sepCatch);
    return rng.next() < chance('interception', 'interception.chance', p, input).value
      ? 'INT'
      : 'INCOMPLETE';
  }

  if (d && sepCatch < P.sepRef) {
    let pd = Prob.logit('passDefense', P.base)
      .add('passDefense.separation', P.k_sep * (P.sepRef - sepCatch))
      .add('passDefense.ballSkills', P.k_bsk * (d('BSK') - w('CTH')))
      .add('passDefense.ballQuality', -P.k_q * (q - C.qCenter));
    pd = addAbilityLogits(pd, input.mods, 'passDefense', balance);
    if (input.flog) pd.record(input.flog);
    if (rng.next() < pd.value) {
      const p =
        P.intBase + P.intK * (d('BSK') - P.intBskCenter) + P.intQK * Math.max(0, P.intQRef - q);
      return rng.next() < chance('interception', 'interception.chance', p, input).value
        ? 'INT'
        : 'PASS_DEFENSED';
    }
  }

  let c = Prob.logit('catch', C.base)
    .add('catch.receiver', C.k_cth * (w('CTH') - 70))
    .add('catch.ballQuality', C.k_q * (q - C.qCenter));
  if (sepCatch < C.contestSep)
    c = c.add('catch.contested', -C.contestPen + C.k_cit * (w('CIT') - 70));
  c = addAbilityLogits(c, input.mods, 'catch', balance);
  if (input.flog) c.record(input.flog);
  // REROLL on the catch (T2-04): a second draw only when one is active.
  if (rollCheck(rng, c.value, rerollMode(input.mods, 'catch'))) return 'COMPLETE';
  return q >= C.dropQ ? 'DROP' : 'INCOMPLETE';
}
