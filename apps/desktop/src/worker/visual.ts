/**
 * The visual tab's jobs (docs/11 §2, §4.1, §9.1; T3-12): a player's pictures in the save, saved
 * as new versions, an old version restored, or back to the generated portrait. The picture files
 * are in the art library (the UI thread talks to it); the save keeps the hash and the crop.
 * @see docs/11_art_pipeline.md §2, §4.1, §9.1
 */
import {
  clearVisual,
  leagueClubs,
  playerIdOf,
  restoreVisual,
  saveVisual,
  visualHistory,
  visualUnlocked,
  type SqlExecutor,
  type VisualSlotInput,
} from '@etoile/persistence';
import type { ArtSlot, PlayerArt } from '@etoile/core';
import type { VisualData } from '../ipc/protocol.ts';

/** docs/11 §2: the user's players, and anyone whose pictures were edited before. */
async function editable(db: SqlExecutor, player: string): Promise<boolean> {
  const club = (await leagueClubs(db)).find((x) => x.user)!;
  const [row] = await db.query(
    `SELECT t.abbr FROM players p LEFT JOIN teams t ON t.team_id = p.team_id
      WHERE p.player_id = ?`,
    [playerIdOf(player)],
  );
  if (!row) throw new Error(`no player ${player}`);
  return row['abbr'] === club.abbr || (await visualUnlocked(db, player));
}

export async function visual(db: SqlExecutor, player: string): Promise<VisualData> {
  const history = await visualHistory(db, player);
  const art: Record<string, unknown> = {};
  for (const v of history)
    if (v.active && v.variant === '')
      art[v.slot] = { hash: v.hash, crop: v.crop, ...(v.focal ? { focal: v.focal } : {}) };
  return { player, editable: await editable(db, player), art: art as PlayerArt, history };
}

async function guard(db: SqlExecutor, player: string) {
  if (!(await editable(db, player))) throw new Error(`the pictures of ${player} cannot be edited`);
}

export async function saveVisualJob(
  db: SqlExecutor,
  player: string,
  slots: readonly VisualSlotInput[],
): Promise<VisualData> {
  await guard(db, player);
  await saveVisual(db, player, slots);
  return visual(db, player);
}

export async function restoreVisualJob(
  db: SqlExecutor,
  player: string,
  slot: ArtSlot,
  version: number,
): Promise<VisualData> {
  await guard(db, player);
  await restoreVisual(db, player, slot, version);
  return visual(db, player);
}

export async function clearVisualJob(db: SqlExecutor, player: string): Promise<VisualData> {
  await guard(db, player);
  await clearVisual(db, player);
  return visual(db, player);
}
