/**
 * The visual tab's jobs (docs/11 §2, §4.1, §9.1; T3-12): a player's pictures in the save, saved
 * as new versions, an old version restored, or back to the generated portrait. The picture files
 * are in the art library (the UI thread talks to it); the save keeps the hash and the crop.
 * @see docs/11_art_pipeline.md §2, §4.1, §9.1
 */
import {
  clearVisual,
  clubArt,
  clubVisualSlots,
  playerBios,
  playerProfile,
  replaceVisualAsset,
  saveAppearance,
  saveVisualSettings,
  visualAssetsInUse,
  visualSettings,
  type VisualSettings,
  leagueClubs,
  playerIdOf,
  restoreVisual,
  saveVisual,
  visualHistory,
  visualUnlocked,
  type SqlExecutor,
  type VisualSlotInput,
} from '@etoile/persistence';
import type { Appearance, ArtSlot, PlayerArt } from '@etoile/core';
import type { VisualData, VisualStatusData, VisualStatusRow } from '../ipc/protocol.ts';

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
  return {
    player,
    editable: await editable(db, player),
    art: art as PlayerArt,
    history,
    profile: await playerProfile(db, player),
    settings: await visualSettings(db),
  };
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

export async function saveAppearanceJob(
  db: SqlExecutor,
  player: string,
  appearance: Appearance,
  memo: string,
): Promise<VisualData> {
  await guard(db, player);
  await saveAppearance(db, player, appearance, memo);
  return visual(db, player);
}

/** How far a player's pictures are (docs/11 §9.2: the least done first). */
const progress = (r: VisualStatusRow) =>
  (r.has.MAIN || r.has.CARD || r.has.ICON ? 1 : 0) + (r.has.CARD ? 1 : 0) + (r.has.STAND ? 1 : 0);

/** The club's visual status (docs/11 §9.2). */
export async function visualStatus(db: SqlExecutor): Promise<VisualStatusData> {
  const club = (await leagueClubs(db)).find((x) => x.user)!;
  const bios = await playerBios(db, club.abbr);
  const arts = await clubArt(db, club.abbr);
  const slots = await clubVisualSlots(db, club.abbr);
  const positions = new Map(
    (
      await db.query(
        `SELECT p.player_id, p.position FROM players p JOIN teams t ON t.team_id = p.team_id
          WHERE t.abbr = ? AND p.status = 'ACTIVE'`,
        [club.abbr],
      )
    ).map((r) => [`P${Number(r['player_id'])}`, String(r['position'])]),
  );
  const players = [...bios.values()].map((b): VisualStatusRow => {
    const s = slots.get(b.id) ?? [];
    const base = (slot: string) => s.some((x) => x.slot === slot && x.variant === '');
    return {
      id: b.id,
      name: `${b.firstName} ${b.lastName}`,
      position: positions.get(b.id) ?? '',
      ...(b.jersey !== undefined ? { jersey: b.jersey } : {}),
      portrait: { seed: b.portraitSeed, appearance: b.appearance },
      ...(arts.has(b.id) ? { art: arts.get(b.id)! } : {}),
      has: { MAIN: base('MAIN'), ICON: base('ICON'), CARD: base('CARD'), STAND: base('STAND') },
      variants: s.filter((x) => x.variant !== '').length,
    };
  });
  players.sort(
    (a, b) =>
      progress(a) - progress(b) || (a.jersey ?? 100) - (b.jersey ?? 100) || (a.id < b.id ? -1 : 1),
  );
  return {
    club: { abbr: club.abbr, name: club.name, colors: club.colors },
    settings: await visualSettings(db),
    players,
    inUse: await visualAssetsInUse(db),
  };
}

export async function saveVisualSettingsJob(
  db: SqlExecutor,
  settings: VisualSettings,
): Promise<VisualStatusData> {
  await saveVisualSettings(db, settings);
  return visualStatus(db);
}

/** Bulk import (docs/11 §4.2): every item checked before anything is written. */
export async function bulkVisualJob(
  db: SqlExecutor,
  items: readonly (VisualSlotInput & { readonly player: string })[],
): Promise<VisualStatusData> {
  const by = new Map<string, VisualSlotInput[]>();
  for (const { player, ...slot } of items) {
    const list = by.get(player) ?? [];
    list.push(slot);
    by.set(player, list);
  }
  for (const player of by.keys()) await guard(db, player);
  for (const [player, slots] of by) await saveVisual(db, player, slots);
  return visualStatus(db);
}

export async function replaceAssetJob(
  db: SqlExecutor,
  from: string,
  to: string,
): Promise<VisualStatusData> {
  await replaceVisualAsset(db, from, to);
  return visualStatus(db);
}
