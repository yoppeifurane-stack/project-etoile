/**
 * Migration 0029 (T7-02): next season's dead money (`RELEASE_NEXT`) is kept on the season of the
 * release and counted for the season after it. It used to be written on `season_id + 1`, a season
 * that does not exist yet, which a store with foreign keys on (the app's) refuses. The rows of a
 * save written without foreign keys (the browser preview) move back one season.
 * @see docs/08_data_model.md §9.2
 */
export const MIGRATION_0029: readonly string[] = [
  `UPDATE dead_cap SET season_id = season_id - 1 WHERE reason = 'RELEASE_NEXT'`,
];
