/**
 * How many match workers play the week's other games (T4-14, T7-02; the device's share since
 * T8-03). A desktop uses its cores but one, up to 8. A phone keeps two to three: it has two fast
 * cores and several slow ones, little memory for many copies of the engine, and WebKit may report
 * fewer cores than it has; the UI and the game worker need their share too.
 * Under 2 the games are played in place (no pool).
 * @see docs/07_tech_architecture.md §10, docs/adr/ADR-012-ios.md
 */
export function matchWorkers(cores: number, mobile: boolean): number {
  const n = Number.isFinite(cores) && cores > 0 ? Math.floor(cores) : 1;
  if (mobile) return Math.max(2, Math.min(3, n - 2));
  return Math.min(8, n - 1);
}
