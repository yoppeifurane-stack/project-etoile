/**
 * Run blocking: the box count and the numbers, who blocks whom (defensive linemen first, then
 * the defenders closest to the point of attack), zone double teams and climbs, pulling linemen
 * and lead blockers, and every block battle. Yards (lanes, the runner, contact) are T1-13.
 * @see docs/03_football_engine.md §7.2, §7.3
 */
import type {
  Alignment,
  Coverage,
  DefCall,
  DefSlot,
  Front,
  GapRef,
  OffPlay,
  OffSlot,
  RunConcept,
} from '@etoile/content';
import { addAbilityLogits } from '../../abilities/apply.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import type { Lineup } from '../../team/lineup.ts';
import { SLOT_POSITION, type Slot } from '../../team/types.ts';
import type { ResolveContext } from '../pass/man.ts';
import { effOf } from '../pass/rush.ts';

export type Side = 'L' | 'R';

const GAP_INDEX = { A: 1, B: 2, C: 3, EDGE: 4 } as const;
const SLOT_ORDER = Object.keys(SLOT_POSITION) as Slot[];
/** Linemen between the gaps: A is next to the center, B next to the guard, C next to the tackle. */
const OL_POS: Readonly<Partial<Record<OffSlot, number>>> = {
  LT: -2.5,
  LG: -1.5,
  C: 0,
  RG: 1.5,
  RT: 2.5,
};
const TE_SLOTS: readonly OffSlot[] = ['Y', 'Y2', 'Y3'];

/**
 * The strong side: the side with more inline tight ends; a tie (or none) is the right.
 * @see docs/03 §4.3
 */
export function strongSide(alignment: Readonly<Partial<Record<OffSlot, Alignment>>>): Side {
  const all = Object.values(alignment);
  const left = all.filter((a) => a === 'INLINE_L').length;
  const right = all.filter((a) => a === 'INLINE_R').length;
  return left > right ? 'L' : 'R';
}

/** A gap as a position from the left: L-EDGE −4 … L-A −1 | R-A +1 … R-EDGE +4. @see §4.3 */
export function gapPosition(ref: GapRef, strong: Side): number {
  const toRight = (ref.side === 'STRONG') === (strong === 'R');
  return (toRight ? 1 : -1) * GAP_INDEX[ref.gap];
}

export interface BoxDefender {
  readonly slot: DefSlot;
  /** Gap position (−4 … +4). */
  readonly pos: number;
  /** 1: defensive lineman; 2: everybody else in the box. */
  readonly level: 1 | 2;
}

export type RunBlockKind = 'BASE' | 'DOUBLE' | 'CLIMB' | 'LEAD';

export interface RunBlock {
  readonly kind: RunBlockKind;
  /** The blocker (two for a double team, the first one rated). */
  readonly blockers: readonly OffSlot[];
  readonly defender: DefSlot;
  /** The defender's gap position. */
  readonly pos: number;
  readonly won: boolean;
}

export interface Climb {
  readonly blocker: OffSlot;
  readonly target: DefSlot;
  readonly success: boolean;
}

export interface RunBlocking {
  readonly strong: Side;
  /** Point of attack: the mean position of the concept's target gaps. */
  readonly poa: number;
  readonly blockers: readonly OffSlot[];
  readonly box: readonly BoxDefender[];
  /** Blockers − box (positive: the offense has the numbers). */
  readonly numbers: number;
  /** In assignment order; the battles were drawn in this order. */
  readonly blocks: readonly RunBlock[];
  readonly climbs: readonly Climb[];
  /** Box defenders nobody blocks (U). */
  readonly unblocked: readonly BoxDefender[];
}

export interface RunBlockInput extends ResolveContext {
  readonly offense: Lineup;
  readonly defense: Lineup;
  readonly alignment: Readonly<Partial<Record<OffSlot, Alignment>>>;
  readonly play: OffPlay;
  readonly call: DefCall;
  readonly front: Front;
  readonly coverage: Coverage;
  readonly concept: RunConcept;
  /**
   * How much the defense expects a pass, 0–1 (docs/03 §11.4, T1-18; default 0). Draws add
   * `runBlock.drawMax ×` this to blocks on defensive linemen.
   */
  readonly passExpectation?: number;
  readonly flog?: FactorLog;
}

/**
 * The box: inBox slots of the front, the strong safety in a single-high or zero shell, and
 * rushers from outside the box. Defenders without a fit take the open gaps, strong side first,
 * outside in (else the strong EDGE). In slot order. @see docs/03 §3.5, §7.2
 */
export function runBox(input: {
  readonly defense: Lineup;
  readonly call: DefCall;
  readonly front: Front;
  readonly coverage: Coverage;
  readonly strong: Side;
}): BoxDefender[] {
  const { defense, call, front, coverage, strong } = input;
  const bySlot = new Map(front.slots.map((s) => [s.slot, s]));
  const inBox = new Set<DefSlot>(front.slots.filter((s) => s.inBox).map((s) => s.slot));
  if ((coverage.shell === 'SINGLE_HIGH' || coverage.shell === 'ZERO') && defense.SS)
    inBox.add('SS');
  for (const [slot, a] of Object.entries(call.assignments) as [DefSlot, { role: string }][])
    if (a.role === 'RUSH' && defense[slot]) inBox.add(slot);

  const slots = (SLOT_ORDER as DefSlot[]).filter((s) => inBox.has(s));
  const fitted = new Set(
    slots.flatMap((s) => {
      const fit = bySlot.get(s)?.inBox ? bySlot.get(s)?.fit : undefined;
      return fit ? [gapPosition(fit, strong)] : [];
    }),
  );
  const toStrong = strong === 'R' ? 1 : -1;
  const open = [4, 3, 2, 1, -4, -3, -2, -1].map((g) => g * toStrong).filter((g) => !fitted.has(g));
  return slots.map((slot) => {
    const f = bySlot.get(slot);
    const level: 1 | 2 = f?.position === 'DE' || f?.position === 'DT' ? 1 : 2;
    const fit = f?.inBox ? f.fit : undefined;
    const pos = fit ? gapPosition(fit, strong) : (open.shift() ?? 4 * toStrong);
    return { slot, pos, level };
  });
}

interface Blocker {
  readonly slot: OffSlot;
  readonly pos: number;
}

/**
 * Who blocks whom, then every block battle. Random draws: the climb checks (in double-team
 * order), then one battle per block in assignment order. @see docs/03 §7.2, §7.3
 */
export function runBlocking(input: RunBlockInput): RunBlocking {
  const { offense, defense, alignment, play, concept, balance, rng } = input;
  const R = balance.runBlock;
  const strong = strongSide(alignment);
  const poa =
    concept.targetGaps.reduce((t, g) => t + gapPosition(g, strong), 0) / concept.targetGaps.length;
  const carrier = play.run?.carrier;

  // Blockers: five linemen, inline tight ends (stacked outward), a fullback who does not carry.
  const line: Blocker[] = [];
  for (const [slot, pos] of Object.entries(OL_POS) as [OffSlot, number][])
    if (offense[slot]) line.push({ slot, pos });
  const stack = { L: -3.5, R: 3.5 };
  for (const te of TE_SLOTS) {
    const a = alignment[te];
    if (!offense[te] || te === carrier || (a !== 'INLINE_L' && a !== 'INLINE_R')) continue;
    const side = a === 'INLINE_L' ? 'L' : 'R';
    line.push({ slot: te, pos: stack[side] });
    stack[side] += side === 'L' ? -1 : 1;
  }
  line.sort((a, b) => a.pos - b.pos);
  const leads: Blocker[] = offense.FB && carrier !== 'FB' ? [{ slot: 'FB', pos: poa }] : [];
  const blockerSlots = [...line, ...leads].map((b) => b.slot);
  // Pullers join the lead blockers in step 2 (ahead of the fullback).

  const box = runBox({ ...input, strong });
  const numbers = blockerSlots.length - box.length;
  if (concept.scheme === 'PUSH')
    return {
      strong,
      poa,
      blockers: blockerSlots,
      box,
      numbers,
      blocks: [],
      climbs: [],
      unblocked: [],
    };

  // 1) Defensive linemen first, left to right, each to the nearest free line blocker.
  const free = new Set(line.map((b) => b.slot));
  const assigned = new Map<DefSlot, { kind: RunBlockKind; blockers: OffSlot[] }>();
  const nearestFree = (pos: number, pool: readonly Blocker[]) => {
    let best: Blocker | undefined;
    // Ties go to the blocker nearer the center (a tackle before a tight end).
    for (const b of pool) {
      if (!free.has(b.slot)) continue;
      const d = Math.abs(b.pos - pos) - (best ? Math.abs(best.pos - pos) : Infinity);
      if (d < 0 || (d === 0 && Math.abs(b.pos) < Math.abs(best!.pos))) best = b;
    }
    return best;
  };
  const dl = box.filter((d) => d.level === 1).sort((a, b) => a.pos - b.pos);
  for (const d of dl) {
    const b = nearestFree(d.pos, line);
    if (!b) break;
    free.delete(b.slot);
    assigned.set(d.slot, { kind: 'BASE', blockers: [b.slot] });
  }

  // 2) Gap schemes: linemen on the side away from the point of attack pull to lead; their man
  //    goes to the nearest free lineman.
  const backside: Side = poa > 0 ? 'L' : 'R';
  const pullers: OffSlot[] = (concept.pullers ?? []).map((p) =>
    p === 'BACKSIDE_G' ? (backside === 'L' ? 'LG' : 'RG') : backside === 'L' ? 'LT' : 'RT',
  );
  for (const p of pullers) {
    const puller = line.find((b) => b.slot === p);
    if (!puller) continue;
    free.delete(p);
    const left = [...assigned].find(([, a]) => a.blockers[0] === p);
    if (left) {
      assigned.delete(left[0]);
      const d = box.find((x) => x.slot === left[0])!;
      const b = nearestFree(d.pos, line);
      if (b) {
        free.delete(b.slot);
        assigned.set(d.slot, { kind: 'BASE', blockers: [b.slot] });
      }
    }
    leads.unshift({ slot: p, pos: poa });
  }

  // 3) Zone: free linemen double an adjacent defensive lineman, then may climb to a linebacker.
  const climbs: Climb[] = [];
  const byPoa = (a: { pos: number; slot: string }, b: { pos: number; slot: string }) =>
    Math.abs(a.pos - poa) - Math.abs(b.pos - poa) ||
    SLOT_ORDER.indexOf(a.slot as Slot) - SLOT_ORDER.indexOf(b.slot as Slot);
  if (concept.scheme === 'ZONE') {
    for (const b of line.filter((x) => free.has(x.slot)).sort(byPoa)) {
      const target = dl
        .filter((d) => assigned.get(d.slot)?.kind === 'BASE' && Math.abs(d.pos - b.pos) <= 1.5)
        .sort(byPoa)[0];
      if (!target) continue;
      free.delete(b.slot);
      assigned.get(target.slot)!.kind = 'DOUBLE';
      assigned.get(target.slot)!.blockers.push(b.slot);
      // Each climber goes to his own linebacker (a failed climb leaves that one for later).
      const lb = box
        .filter(
          (d) => d.level === 2 && !assigned.has(d.slot) && !climbs.some((c) => c.target === d.slot),
        )
        .sort(byPoa)[0];
      if (!lb) continue;
      const e = effOf(input, offense[b.slot]!, b.slot, true);
      let p = Prob.logit('climb', R.climbBase).add(
        'climb.skill',
        R.climbK * (0.5 * e('RBF') + 0.5 * e('AWR') - 70),
      );
      p = addAbilityLogits(p, input.mods, 'climb', balance);
      if (input.flog) p.record(input.flog);
      const success = rng.next() < p.value;
      climbs.push({ blocker: b.slot, target: lb.slot, success });
      if (success) assigned.set(lb.slot, { kind: 'CLIMB', blockers: [b.slot] });
    }
  }

  // 4) The rest, closest to the point of attack first: lead blockers, then the nearest lineman.
  for (const d of box.filter((x) => !assigned.has(x.slot)).sort(byPoa)) {
    const lead = leads.shift();
    if (lead) {
      assigned.set(d.slot, { kind: 'LEAD', blockers: [lead.slot] });
      continue;
    }
    const b = nearestFree(d.pos, line);
    if (!b) continue;
    free.delete(b.slot);
    assigned.set(d.slot, { kind: 'BASE', blockers: [b.slot] });
  }

  // Block battles, in assignment order. @see §7.3
  const blocks: RunBlock[] = [];
  for (const [slot, a] of assigned) {
    const d = box.find((x) => x.slot === slot)!;
    const blocker = a.blockers[0]!;
    const o = effOf(input, offense[blocker]!, blocker, true);
    const x = effOf(input, defense[slot]!, slot, false);
    const lead = a.kind === 'LEAD' || a.kind === 'CLIMB';
    const blk = lead
      ? 0.6 * o('IMB') + 0.4 * o('RBP')
      : concept.scheme === 'GAP'
        ? 0.7 * o('RBP') + 0.3 * o('RBF')
        : concept.scheme === 'REACH'
          ? 0.5 * o('RBF') + 0.3 * o('AGI') + 0.2 * o('RBP')
          : 0.6 * o('RBF') + 0.4 * o('RBP'); // ZONE and DELAY
    // Chemistry with the neighbouring linemen (T2-09).
    const chemBlock = input.situation.chem?.block.get(offense[blocker]!.id) ?? 0;
    const shed = 0.5 * x('BSH') + 0.3 * x('STR') + 0.2 * x('PRC');
    let p = Prob.logit('runBlock', R.base).add('runBlock.matchup', R.k * (blk + chemBlock - shed));
    if (a.kind === 'DOUBLE') p = p.add('runBlock.doubleTeam', R.doubleTeam);
    const expect = input.passExpectation ?? 0;
    if (concept.scheme === 'DELAY' && d.level === 1 && expect > 0)
      p = p.add('runBlock.draw', R.drawMax * expect);
    // A defense that expects a run plays it downhill; one that expects a pass rushes upfield.
    if (input.passExpectation !== undefined)
      p = p.add('runBlock.read', R.expectK * (input.passExpectation - R.expectCenter));
    p = addAbilityLogits(p, input.mods, 'runBlock', balance);
    if (input.flog) p.record(input.flog);
    blocks.push({
      kind: a.kind,
      blockers: a.blockers,
      defender: slot,
      pos: d.pos,
      won: rng.next() < p.value,
    });
  }
  return {
    strong,
    poa,
    blockers: blockerSlots,
    box,
    numbers,
    blocks,
    climbs,
    unblocked: box.filter((d) => !assigned.has(d.slot)),
  };
}
