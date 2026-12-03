/**
 * Display strings (CLAUDE.md: Japanese text lives in the `ja` dictionary, not in code).
 * `t(key, vars)` fills `{name}` placeholders.
 */
import ja from './ja.json';

export type MessageKey = keyof typeof ja;

export function t(key: MessageKey, vars: Readonly<Record<string, string | number>> = {}): string {
  return ja[key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}
