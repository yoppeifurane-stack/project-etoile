/**
 * Play-action: linebackers and safeties who do not rush may bite on the run fake. A bitten zone
 * defender loses his responsibility behind him; a bitten man defender gives up separation
 * (applied in resolveCoverage). The better the run game this match, the more they bite.
 * @see docs/03_football_engine.md §6.10.1
 */
import type { BalanceConfig, DefCall, DefSlot } from '@etoile/content';
import { addAbilityLogits } from '../../abilities/apply.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import type { DownDistance } from '../../situation/down-distance.ts';
import type { Lineup } from '../../team/lineup.ts';
import { SLOT_POSITION, type PlayerSnapshot, type Slot } from '../../team/types.ts';
import type { ResolveContext } from './man.ts';
import { effOf } from './rush.ts';

/** A run play as the run setup sees it. */
export interface RunForSetup {
  readonly down: number;
  /** Yards to go. */
  readonly distance: number;
  /** Net yards. */
  readonly yards: number;
  readonly firstDown: boolean;
}

/**
 * A successful run: 40% of the distance on 1st down, 60% on 2nd, the line to gain on 3rd and
 * 4th (a touchdown is a first down). @see docs/03 §6.10.1
 */
export function isRunSuccess(r: RunForSetup): boolean {
  if (r.firstDown) return true;
  if (r.down === 1) return r.yards >= 0.4 * r.distance;
  if (r.down === 2) return r.yards >= 0.6 * r.distance;
  return false;
}

/**
 * This match's run success rate for the offense, with `pa.runSetupPrior` pseudo-runs at
 * `pa.runSetupCenter` so that one or two runs do not swing the bite. @see docs/03 §6.10.1
 */
export function runSetupRate(runs: readonly RunForSetup[], balance: BalanceConfig): number {
  const P = balance.pa;
  const wins = runs.filter(isRunSuccess).length;
  return (wins + P.runSetupPrior * P.runSetupCenter) / (runs.length + P.runSetupPrior);
}

const BITERS: ReadonlySet<string> = new Set(['OLB', 'ILB', 'S']);
const SLOT_ORDER = Object.keys(SLOT_POSITION) as Slot[];

export interface BiteInput extends ResolveContext {
  readonly qb: PlayerSnapshot;
  readonly defense: Lineup;
  readonly call: DefCall;
  readonly downDistance: DownDistance;
  /** Run success rate (runSetupRate). */
  readonly runSetup: number;
  readonly flog?: FactorLog;
}

/**
 * Who bites on the fake: every linebacker and safety who does not rush, in slot order, with
 * biteBase + k_fake (PAC − PRC) + k_runSetup (setup − center) + (1_10 / 2_SHORT ? good : bad),
 * plus ADD_LOGIT abilities on `playActionBite`. One draw per defender. @see docs/03 §6.10.1
 */
export function playActionBites(input: BiteInput): DefSlot[] {
  const { balance, rng, call } = input;
  const P = balance.pa;
  const pac = effOf(input, input.qb, 'QB', true)('PAC');
  const good = input.downDistance === '1_10' || input.downDistance === '2_SHORT';
  const out: DefSlot[] = [];
  for (const slot of SLOT_ORDER as DefSlot[]) {
    const d = input.defense[slot];
    if (!d || !BITERS.has(d.position) || call.assignments[slot]?.role === 'RUSH') continue;
    const prc = effOf(input, d, slot, false)('PRC');
    let p = Prob.logit('playActionBite', P.biteBase)
      .add('playActionBite.fake', P.k_fake * (pac - prc))
      .add('playActionBite.runSetup', P.k_runSetup * (input.runSetup - P.runSetupCenter))
      .add('playActionBite.situation', good ? P.goodSituation : P.badSituation);
    p = addAbilityLogits(p, input.mods, 'playActionBite', balance);
    if (input.flog) p.record(input.flog);
    if (rng.next() < p.value) out.push(slot);
  }
  return out;
}
