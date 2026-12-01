/**
 * What a resolved play hands back to the match loop, and the two plays with no resolver of
 * their own (kneel-down and spike). Everything that used to be a placeholder here (T1-03) is
 * now real: resolution §6–9, pre-snap §5.5, coach calls §11 (T1-17 to T1-19).
 * @see docs/03_football_engine.md §5.1
 */
import type { PlayFamily } from '@etoile/content';
import { TENTHS, type PlayOutcome } from '../state/index.ts';
import type { PassAnalysis } from '../resolve/pass/pass.ts';
import type { RunAnalysis } from '../resolve/run/run.ts';
import type { KickAnalysis } from '../resolve/kick/kick.ts';
import type {
  PenaltyRecord,
  PlayKind,
  PlayPlayers,
  PlayRecord,
  PreSnapRecord,
  ResultType,
} from './types.ts';
import type { HeavyCost } from '../team/fatigue.ts';
import type { PlayerId } from '../team/types.ts';

export interface Resolved {
  readonly outcome: PlayOutcome;
  readonly type: ResultType;
  /** Gain for the record (whole yards); kick results use the start spot. */
  readonly yards: number;
  /** The quarterback was hit while throwing (T1-10b). */
  readonly qbHit?: boolean;
  /** Pass analysis (pass plays only, T1-10c). */
  readonly pass?: PassAnalysis;
  /** Run analysis (run plays only, T1-13). */
  readonly run?: RunAnalysis;
  /** Kick analysis (kicks only, T1-14). */
  readonly kick?: KickAnalysis;
  /** Fouls on the play (T1-15). */
  readonly penalties?: readonly PenaltyRecord[];
  /** Pre-snap reads (T1-16). */
  readonly presnap?: PreSnapRecord;
  /** The play that ran when an audible changed run ↔ pass (T1-16). */
  readonly kind?: PlayKind;
  /** The family of the run or pass that ran (coach memory, T1-17). */
  readonly family?: PlayFamily;
  /** The personnel of the run or pass (defense memory, T1-18). */
  readonly personnel?: string;
  /** Who was on the field and who worked hard (energy, T1-20). */
  readonly wear?: {
    readonly heavy: Readonly<Record<PlayerId, HeavyCost>>;
    readonly onField?: readonly PlayerId[];
  };
  /** Who did what (T1-21). */
  readonly players?: Omit<PlayPlayers, 'tacklers'> & { readonly tacklers?: readonly PlayerId[] };
  /** The calls of a run or pass (T1-21). */
  readonly calls?: {
    readonly offCall: NonNullable<PlayRecord['offCall']>;
    readonly defCall: NonNullable<PlayRecord['defCall']>;
  };
  /** Pairs of players in contact (injury checks, T1-20). */
  readonly contacts?: readonly (readonly [PlayerId, PlayerId])[];
}

/** The outcome of a kneel-down or a spike (other plays are resolved in match.ts). */
export function resolvePlay(kind: PlayKind): Resolved {
  switch (kind) {
    case 'KNEEL':
      return {
        outcome: { type: 'SCRIMMAGE', yards10: -TENTHS, seconds: 1 },
        type: 'KNEEL',
        yards: -1,
      };
    case 'SPIKE':
      return {
        outcome: { type: 'SCRIMMAGE', yards10: 0, seconds: 1, incomplete: true },
        type: 'SPIKE',
        yards: 0,
      };
    default:
      throw new Error(`${kind} is resolved in match.ts`);
  }
}
