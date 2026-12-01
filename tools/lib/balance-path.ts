/**
 * Reading and scaling one coefficient of balance.json by a dotted path (`fg.center`,
 * `injury.severity.0.share`) for `pnpm sensitivity`. @see docs/05_balance.md §2.1, §12
 */
import { BalanceSchema, type BalanceConfig } from '../../packages/content/src/index.ts';

function walk(root: unknown, path: string): { parent: Record<string, unknown>; key: string } {
  const keys = path.split('.');
  let node: unknown = root;
  for (const k of keys.slice(0, -1)) {
    if (typeof node !== 'object' || node === null || !(k in node))
      throw new Error(`${path} is not a number in balance.json`);
    node = (node as Record<string, unknown>)[k];
  }
  const key = keys.at(-1)!;
  if (
    typeof node !== 'object' ||
    node === null ||
    typeof (node as Record<string, unknown>)[key] !== 'number'
  )
    throw new Error(`${path} is not a number in balance.json`);
  return { parent: node as Record<string, unknown>, key };
}

/** The number at `path`. */
export function balanceNumber(balance: BalanceConfig, path: string): number {
  const { parent, key } = walk(balance, path);
  return parent[key] as number;
}

/** A copy of the balance with the number at `path` multiplied by `factor` (schema-checked). */
export function scaledBalance(balance: BalanceConfig, path: string, factor: number): BalanceConfig {
  const copy = structuredClone(balance);
  const { parent, key } = walk(copy, path);
  parent[key] = (parent[key] as number) * factor;
  return BalanceSchema.parse(copy);
}
