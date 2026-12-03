/**
 * Messages between the UI thread and the simulation worker (docs/07 §3.3, T3-01). The worker runs
 * core and engine; it cannot call Tauri IPC itself, so its database calls go to the UI thread,
 * which runs them on the SqlExecutor (Tauri `invoke`) and sends the answer back.
 * @see docs/07_tech_architecture.md §3.3
 */
import type { Difficulty } from '@etoile/core';
import type { SaveSummary, SqlRow, SqlStatement, SqlValue } from '@etoile/persistence';

/** UI → worker: a job. */
export type WorkerJob =
  | { readonly kind: 'demoMatch'; readonly seed: string }
  | {
      /** A new game written into the open (empty) database (T3-03). */
      readonly kind: 'newGame';
      /** The master seed (decimal or 0x…, docs/03 §1). */
      readonly masterSeed: string;
      readonly difficulty: Difficulty;
      readonly nickname?: string;
      /** ISO time of creation (the UI's clock). */
      readonly now: string;
    };

/** Worker → UI: a job's result. */
export type JobResult =
  | { readonly kind: 'demoMatch'; readonly match: DemoMatchSummary }
  | { readonly kind: 'newGame'; readonly summary: SaveSummary };

/** A short summary of a demo match (for the skeleton screen). */
export interface DemoMatchSummary {
  readonly home: string;
  readonly away: string;
  readonly homeScore: number;
  readonly awayScore: number;
  readonly plays: number;
  /** A few lines of commentary. */
  readonly lines: readonly string[];
  readonly ms: number;
}

export type ToWorker =
  | { readonly type: 'job'; readonly id: number; readonly job: WorkerJob }
  | {
      readonly type: 'sqlResult';
      readonly id: number;
      readonly rows?: readonly SqlRow[];
      readonly error?: string;
    };

export type FromWorker =
  | { readonly type: 'ready' }
  | { readonly type: 'jobDone'; readonly id: number; readonly result: JobResult }
  | { readonly type: 'jobFailed'; readonly id: number; readonly error: string }
  | {
      readonly type: 'sql';
      readonly id: number;
      readonly op: 'query';
      readonly sql: string;
      readonly params: readonly SqlValue[];
    }
  | {
      readonly type: 'sql';
      readonly id: number;
      readonly op: 'execBatch';
      readonly statements: readonly SqlStatement[];
    };
