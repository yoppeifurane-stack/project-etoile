/** Command-line arguments of the validation tools: `--name value` options and positionals. */
const argv = process.argv.slice(2);

/** The value after `--name`, or the fallback. */
export function arg(name: string, fallback: string): string {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1]! : fallback;
}

/** A positive integer option. */
export function intArg(name: string, fallback: number): number {
  const n = Number(arg(name, String(fallback)));
  if (!Number.isInteger(n) || n <= 0) throw new Error(`--${name} must be a positive integer`);
  return n;
}

/** Arguments that are neither options nor option values. */
export function positionals(): string[] {
  return argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1]!.startsWith('--')));
}
