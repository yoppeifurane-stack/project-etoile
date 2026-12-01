/**
 * Probabilities as a base logit plus named contributions, each of which can be recorded and
 * explained later ("why?" panel). No randomness here: callers draw with their own rng.
 * Contribution names are keys (`check.factor`); display labels come from content/factors.ja.json.
 * @see docs/03_football_engine.md §5.3, §13.2
 */
import type { FactorLabels } from '@etoile/content';
import { sigmoid } from '../rng/dmath.ts';

export interface Factor {
  /** e.g. `catch.receiver`, `ability:SURE_HANDS`. */
  readonly key: string;
  /** Contribution to the logit. */
  readonly logit: number;
}

export interface Prob {
  /** The check, e.g. `catch`. */
  readonly check: string;
  readonly base: number;
  readonly factors: readonly Factor[];
  /** base + Σ factors. */
  readonly logit: number;
  /** sigmoid(logit), deterministic (dmath). */
  readonly value: number;
  /** A new Prob with one more contribution. */
  add(key: string, logit: number): Prob;
  /** Records this check in `log` and returns itself (for chaining). */
  record(log: FactorLog): Prob;
}

function finite(n: number, what: string): number {
  if (!Number.isFinite(n)) throw new Error(`${what} must be a finite number, got ${n}`);
  return n;
}

function make(check: string, base: number, factors: readonly Factor[]): Prob {
  let logit = base;
  for (const f of factors) logit += f.logit;
  const prob: Prob = {
    check,
    base,
    factors,
    logit,
    value: sigmoid(logit),
    add: (key, value) => make(check, base, [...factors, { key, logit: finite(value, key) }]),
    record: (log) => {
      log.record(prob);
      return prob;
    },
  };
  return prob;
}

/** @see docs/03 §5.3 */
export const Prob = {
  /** Starts a check at a base logit (usually a balance.json coefficient). */
  logit(check: string, base: number): Prob {
    return make(check, finite(base, `${check} base`), []);
  },
};

export interface LoggedCheck {
  readonly check: string;
  readonly base: number;
  readonly logit: number;
  readonly value: number;
  readonly factors: readonly Factor[];
}

/** Biggest |logit| first; ties by key, so the order never depends on insertion. */
const byWeight = (a: Factor, b: Factor) =>
  Math.abs(b.logit) - Math.abs(a.logit) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/**
 * The checks made during one play, for the "why?" panel.
 * @see docs/03 §5.3, §13.2
 */
export class FactorLog {
  readonly entries: LoggedCheck[] = [];

  record(p: Prob): void {
    this.entries.push({
      check: p.check,
      base: p.base,
      logit: p.logit,
      value: p.value,
      factors: p.factors,
    });
  }

  /** The `n` biggest non-zero contributions (optionally of one check). */
  top(n: number, check?: string): Factor[] {
    return this.entries
      .filter((e) => check === undefined || e.check === check)
      .flatMap((e) => e.factors)
      .filter((f) => f.logit !== 0)
      .sort(byWeight)
      .slice(0, n);
  }
}

/** The display label of a contribution key, or the key itself when there is none. */
export function factorLabel(key: string, labels: FactorLabels): string {
  return labels.labels[key] ?? key;
}

/** Recorded keys that have no label in the dictionary (sorted, unique). */
export function missingFactorLabels(log: FactorLog, labels: FactorLabels): string[] {
  const keys = new Set(log.entries.flatMap((e) => e.factors.map((f) => f.key)));
  return [...keys].filter((k) => !(k in labels.labels)).sort();
}
