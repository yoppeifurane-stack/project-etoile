/**
 * Yards after the catch and the tackle chain: each tackler in turn tries to bring the carrier
 * down; a miss adds yards; beating them all is a breakaway. Fumbles on contact and the rally
 * bonus come with the run game (T1-13); contacts are recorded for them and for injuries.
 * @see docs/03_football_engine.md §6.9
 */
import type { Route } from '@etoile/content';
import {
  addAbilityLogits,
  hasEvent,
  rerollMode,
  rollCheck,
  yardsBonus,
} from '../../abilities/apply.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import type { PlayerId, PlayerSnapshot, Slot } from '../../team/types.ts';
import type { ResolveContext } from './man.ts';
import { effOf } from './rush.ts';
import { fumbleCheck, type FumbleResult } from '../run/fumble.ts';

export interface Tackler {
  readonly player: PlayerSnapshot;
  readonly slot: Slot;
}

export interface YacInput extends ResolveContext {
  readonly carrier: PlayerSnapshot;
  readonly carrierSlot: Slot;
  readonly sepCatch: number;
  readonly q: number;
  readonly route: Route;
  /** Level 1, 2, 3 (docs/03 §6.9). */
  readonly tacklers: readonly Tackler[];
  /** Mean yards before the first tackler, instead of the separation formula (screens, §6.10.2). */
  readonly initialMean?: number;
  /** Caught short of the marker on a stick down: + stick.tackleShort per tackle (T1-24b, §6.5.6). */
  readonly stickShort?: boolean;
  readonly flog?: FactorLog;
}

export interface YacResult {
  /** Yards after the catch (not rounded). */
  readonly yards: number;
  /** Who made the tackle (null on a breakaway). */
  readonly tacklerId: PlayerId | null;
  readonly missed: number;
  readonly breakaway: boolean;
  /** Every tackle attempt, in order (for injuries later). */
  readonly contacts: readonly PlayerId[];
  /** A fumble on one of the contacts ends the run there (docs/03 §7.7, T1-13). */
  readonly fumble?: FumbleResult;
}

/**
 * The run after the catch. Random draws: initial yards, then per tackler the tackle check, the
 * fumble check (§7.7) and either the fall-forward or the gain after the miss; finally the
 * breakaway. @see §6.9
 */
export function yacChain(input: YacInput): YacResult {
  const { rng, balance } = input;
  const Y = balance.yac;
  const T = balance.tackle;
  const c = effOf(input, input.carrier, input.carrierSlot, true);
  // The run after the catch before anyone arrives, scaled by yac.baseScale (T1-10c).
  const mean =
    input.initialMean ??
    Y.baseScale *
      (input.route.yacBase +
        Y.sepK * Math.max(0, input.sepCatch - Y.sepFloor) +
        (input.q >= balance.catch.perfectQ ? Y.perfectBonus : 0));
  // ADD_YARDS YAC_BASE (WR_YAC, T2-10d): the carrier's own base, scaled like the route's.
  const bonus = Y.baseScale * yardsBonus(input.mods, 'YAC_BASE', input.carrier.id);
  let yards = Math.max(0, rng.normal(mean + bonus, Y.sd));
  const contacts: PlayerId[] = [];
  let missed = 0;

  for (const tk of input.tacklers) {
    const d = effOf(input, tk.player, tk.slot, false);
    const truck = c('BTK') >= c('ELU');
    const offR = truck ? 0.6 * c('BTK') + 0.4 * c('STR') : 0.6 * c('ELU') + 0.4 * c('AGI');
    const defR = 0.7 * d('TAK') + 0.3 * (truck ? d('STR') : d('AGI'));
    let p = Prob.logit('tackle', T.base).add('tackle.matchup', T.k * (defR - offR));
    if (input.stickShort) p = p.add('tackle.stick', balance.stick.tackleShort);
    const pair = [input.carrier.id, tk.player.id];
    p = addAbilityLogits(p, input.mods, 'tackle', balance, pair);
    if (input.flog) p.record(input.flog);
    contacts.push(tk.player.id);
    const tackled = rollCheck(rng, p.value, rerollMode(input.mods, 'tackle', pair));
    const fumble = fumbleCheck({
      ...input,
      carrier: input.carrier,
      carrierSlot: input.carrierSlot,
      tackler: tk.player,
      tacklerSlot: tk.slot,
      gang: false,
    });
    if (fumble)
      return { yards, tacklerId: tk.player.id, missed, breakaway: false, contacts, fumble };
    if (tackled) {
      yards += Math.max(0, rng.normal(T.fallBase + T.fallK * (c('STR') - d('STR')), T.fallSd));
      return { yards, tacklerId: tk.player.id, missed, breakaway: false, contacts };
    }
    yards += rng.normal(T.missGain, T.missSd);
    missed++;
    // TRIGGER_EVENT BREAKAWAY (T2-04): beating a tackle, the carrier is gone.
    if (hasEvent(input.mods, input.carrier.id, 'BREAKAWAY')) break;
  }
  yards += rng.exponential(
    T.breakawayMean +
      T.breakawaySpdK * (c('SPD') - 70) +
      yardsBonus(input.mods, 'BREAKAWAY', input.carrier.id),
  );
  return { yards, tacklerId: null, missed, breakaway: true, contacts };
}
