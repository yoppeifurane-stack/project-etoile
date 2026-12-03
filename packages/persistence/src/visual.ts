/**
 * A player's imported pictures in the save (docs/11 §2, §4.1, §7.3; T3-12). Each save of the
 * visual tab adds a version per slot and makes it the active one; older versions stay as the
 * history and can be made active again. Going back to the generated portrait deactivates every
 * slot (the rows stay). The picture files are in the art library, shared by every save; the save
 * keeps only their SHA-256 and the crop.
 * @see docs/11_art_pipeline.md §2, §4.1, §7.3
 */
import { ART_SLOTS, type ArtSlot, type Crop, type Focal, type PlayerArt } from '@etoile/core';
import type { SqlExecutor, SqlRow, SqlStatement } from './index.ts';
import { playerIdOf } from './world.ts';

/** A slot picture to store: the library asset, its crop and (for MAIN) the face centre. */
export interface VisualSlotInput {
  readonly slot: ArtSlot;
  /** An expression code or outfit id (docs/11 §3); '' = the base picture. */
  readonly variant?: string;
  readonly hash: string;
  readonly crop: Crop | null;
  readonly focal?: Focal;
}

/** A stored version of a slot. */
export interface VisualSlotVersion {
  readonly slot: ArtSlot;
  readonly variant: string;
  readonly version: number;
  readonly hash: string;
  readonly crop: Crop | null;
  readonly focal?: Focal;
  readonly active: boolean;
  readonly turnIndex: number;
}

const HASH = /^[0-9a-f]{64}$/;
const isSlot = (s: string): s is ArtSlot => (ART_SLOTS as readonly string[]).includes(s);
const unit = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1;

/** crop_json: `{"x","y","w","h","focal":[fx,fy]}`, the rectangle or the focal may be missing. */
function cropJson(crop: Crop | null, focal: Focal | undefined): string | null {
  if (!crop && !focal) return null;
  return JSON.stringify({
    ...(crop ? { x: crop.x, y: crop.y, w: crop.w, h: crop.h } : {}),
    ...(focal ? { focal: [focal[0], focal[1]] } : {}),
  });
}

function parseCrop(json: unknown): { crop: Crop | null; focal?: Focal } {
  if (typeof json !== 'string') return { crop: null };
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return { crop: null };
  }
  const { x, y, w, h, focal } = o;
  const crop =
    unit(x) && unit(y) && unit(w) && unit(h)
      ? { x: x as number, y: y as number, w: w as number, h: h as number }
      : null;
  const f =
    Array.isArray(focal) && focal.length === 2 && unit(focal[0]) && unit(focal[1])
      ? ([focal[0] as number, focal[1] as number] as const)
      : undefined;
  return { crop, ...(f ? { focal: f } : {}) };
}

function versionOf(r: SqlRow): VisualSlotVersion | undefined {
  const slot = String(r['slot']);
  if (!isSlot(slot)) return undefined;
  return {
    slot,
    variant: String(r['variant']),
    version: Number(r['version']),
    hash: String(r['asset_hash']),
    ...parseCrop(r['crop_json']),
    active: Number(r['active']) === 1,
    turnIndex: Number(r['created_turn_index']),
  };
}

/**
 * Stores new versions of the given slots and makes them active (docs/11 §4.1 ⑤: the previous
 * pictures stay in the history); the player stays editable from then on (docs/11 §2).
 */
export async function saveVisual(
  db: SqlExecutor,
  player: string,
  slots: readonly VisualSlotInput[],
): Promise<void> {
  const id = playerIdOf(player);
  for (const s of slots) {
    if (!HASH.test(s.hash)) throw new Error(`not a picture hash: ${s.hash}`);
    if (!isSlot(s.slot)) throw new Error(`not a picture slot: ${String(s.slot)}`);
  }
  const statements: SqlStatement[] = [
    {
      sql: `INSERT INTO player_visual (player_id, unlocked) VALUES (?, 1)
            ON CONFLICT(player_id) DO UPDATE SET unlocked = 1`,
      params: [id],
    },
  ];
  for (const s of slots) {
    const variant = s.variant ?? '';
    statements.push(
      {
        sql: 'UPDATE player_visual_slots SET active = 0 WHERE player_id = ? AND slot = ? AND variant = ?',
        params: [id, s.slot, variant],
      },
      {
        sql: `INSERT INTO player_visual_slots
                (player_id, slot, variant, version, asset_hash, crop_json, active, created_turn_index)
              VALUES (?, ?, ?,
                (SELECT COALESCE(MAX(version), 0) + 1 FROM player_visual_slots
                  WHERE player_id = ? AND slot = ? AND variant = ?),
                ?, ?, 1, (SELECT turn_index FROM save_meta))`,
        params: [id, s.slot, variant, id, s.slot, variant, s.hash, cropJson(s.crop, s.focal)],
      },
    );
  }
  await db.execBatch(statements);
}

/** Makes a stored version of a slot the active one again (docs/11 §4.1 ⑤ 履歴). */
export async function restoreVisual(
  db: SqlExecutor,
  player: string,
  slot: ArtSlot,
  version: number,
  variant = '',
): Promise<void> {
  const id = playerIdOf(player);
  const [row] = await db.query(
    'SELECT 1 AS ok FROM player_visual_slots WHERE player_id = ? AND slot = ? AND variant = ? AND version = ?',
    [id, slot, variant, version],
  );
  if (!row) throw new Error(`no version ${version} of ${slot} for ${player}`);
  await db.execBatch([
    {
      sql: 'UPDATE player_visual_slots SET active = (version = ?) WHERE player_id = ? AND slot = ? AND variant = ?',
      params: [version, id, slot, variant],
    },
  ]);
}

/** Back to the generated portrait: no slot stays active (the history is kept). */
export async function clearVisual(db: SqlExecutor, player: string): Promise<void> {
  await db.execBatch([
    {
      sql: 'UPDATE player_visual_slots SET active = 0 WHERE player_id = ?',
      params: [playerIdOf(player)],
    },
  ]);
}

/** Every stored version of a player's slots, slot by slot, newest first. */
export async function visualHistory(db: SqlExecutor, player: string): Promise<VisualSlotVersion[]> {
  const rows = await db.query(
    `SELECT slot, variant, version, asset_hash, crop_json, active, created_turn_index
       FROM player_visual_slots WHERE player_id = ? ORDER BY slot, variant, version DESC`,
    [playerIdOf(player)],
  );
  return rows.flatMap((r) => versionOf(r) ?? []);
}

/** The active base pictures (variant '') of the players of a club, by engine id. */
export async function clubArt(db: SqlExecutor, abbr: string): Promise<Map<string, PlayerArt>> {
  const rows = await db.query(
    `SELECT s.player_id, s.slot, s.variant, s.version, s.asset_hash, s.crop_json, s.active,
            s.created_turn_index
       FROM player_visual_slots s
       JOIN players p ON p.player_id = s.player_id JOIN teams t ON t.team_id = p.team_id
      WHERE t.abbr = ? AND s.active = 1 AND s.variant = '' ORDER BY s.player_id, s.slot`,
    [abbr],
  );
  const out = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const v = versionOf(r);
    if (!v) continue;
    const key = `P${Number(r['player_id'])}`;
    const art = out.get(key) ?? {};
    art[v.slot] = { hash: v.hash, crop: v.crop, ...(v.focal ? { focal: v.focal } : {}) };
    out.set(key, art);
  }
  return out as Map<string, PlayerArt>;
}

/** Whether the player's pictures were ever edited in this save (docs/11 §2: unlocked). */
export async function visualUnlocked(db: SqlExecutor, player: string): Promise<boolean> {
  const [row] = await db.query('SELECT unlocked FROM player_visual WHERE player_id = ?', [
    playerIdOf(player),
  ]);
  return Number(row?.['unlocked'] ?? 0) === 1;
}

/** The library pictures this save refers to (for the unused-pictures list, docs/11 §7.2). */
export async function visualAssetsInUse(db: SqlExecutor): Promise<string[]> {
  const rows = await db.query(
    'SELECT DISTINCT asset_hash FROM player_visual_slots ORDER BY asset_hash',
  );
  return rows.map((r) => String(r['asset_hash']));
}
