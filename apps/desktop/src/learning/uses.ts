/**
 * Using learning points in the open game (T5-08): the three phases of docs/08 §11.1 from the UI
 * thread — learning.db PENDING, the worker's effect and record in the save, CONFIRMED. A refusal
 * or an error gives the points back at once (the reconcile).
 * @see docs/08_data_model.md §11.1, docs/02_gdd.md §10.6
 */
import { beginSpend, confirmSpend, gameKey, reconcileSpends, type SqlExecutor } from '@etoile/persistence';
import type { GrowthUp, LearningSpendJob, LearningUsesData, SpendAction } from '../ipc/protocol.ts';

export type SpendResult = 'OK' | 'SHORT' | string;

/** What the use tab needs: the week's offer and a use. */
export interface UsesApi {
  load(): Promise<LearningUsesData>;
  /** `onGrowth` gets what a use raised on the spot (the special training, T12-05). */
  spend(action: SpendAction, target: Record<string, unknown>, onGrowth?: (g: GrowthUp) => void): Promise<SpendResult>;
}

/** A new reference for a spend (the two databases' common key). */
const newRef = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `ref-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function usesApi(
  learning: SqlExecutor,
  save: SqlExecutor,
  run: {
    uses: () => Promise<LearningUsesData>;
    spend: (job: LearningSpendJob) => Promise<{ ok: boolean; reason?: string; growth?: GrowthUp }>;
  },
  clock: () => Date = () => new Date(),
): UsesApi {
  return {
    load: run.uses,
    spend: async (action, target, onGrowth) => {
      const data = await run.uses();
      const def = data.actions[action];
      if (!def) return 'UNKNOWN_ACTION';
      const sp = { ref: newRef(), type: def.type, amount: def.cost, action, target, now: clock().toISOString() };
      if (!(await beginSpend(learning, sp, await gameKey(save)))) return 'SHORT';
      let grown: GrowthUp | undefined;
      try {
        const r = await run.spend({ kind: 'learningSpend', ref: sp.ref, action, type: def.type, amount: def.cost, target });
        if (!r.ok) {
          await reconcileSpends(learning, save);
          return r.reason ?? 'REFUSED';
        }
        grown = r.growth;
      } catch (e) {
        await reconcileSpends(learning, save);
        throw e;
      }
      await confirmSpend(learning, sp.ref);
      if (grown) onGrowth?.(grown);
      return 'OK';
    },
  };
}

/**
 * Buying an outfit with étoiles (T6-15, docs/02 §11.3): the same three phases as the other uses —
 * learning.db PENDING, the worker's outfit and record, CONFIRMED; a refusal gives them back.
 * @see docs/08_data_model.md §11.1
 */
export async function buyWithEtoiles(
  learning: SqlExecutor,
  save: SqlExecutor,
  buy: (job: { readonly ref: string; readonly amount: number }) => Promise<{ ok: boolean; reason?: string }>,
  amount: number,
  clock: () => Date = () => new Date(),
): Promise<SpendResult> {
  const sp = { ref: newRef(), type: 'ETOILE' as const, amount, action: 'COSTUME', target: {}, now: clock().toISOString() };
  if (!(await beginSpend(learning, sp, await gameKey(save)))) return 'SHORT';
  try {
    const r = await buy({ ref: sp.ref, amount });
    if (!r.ok) {
      await reconcileSpends(learning, save);
      return r.reason ?? 'REFUSED';
    }
  } catch (e) {
    await reconcileSpends(learning, save);
    throw e;
  }
  await confirmSpend(learning, sp.ref);
  return 'OK';
}
