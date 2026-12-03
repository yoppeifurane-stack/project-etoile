/**
 * A player's imported pictures in the save (docs/11 §2, §4.1, §7.3; T3-12). Each save of the
 * visual tab adds a version per slot and makes it the active one; older versions stay as the
 * history and can be made active again. Going back to the generated portrait deactivates every
 * slot (the rows stay). The picture files are in the art library, shared by every save; the save
 * keeps only their SHA-256 and the crop.
 * @see docs/11_art_pipeline.md §2, §4.1, §7.3
 */
import {
  ART_SLOTS,
  EYE_COLORS,
  FEATURES,
  HAIR_COLORS,
  HAIR_STYLES,
  LENGTH_OF,
  type Appearance,
  type ArtSlot,
  type Crop,
  type Focal,
  type PlayerArt,
} from '@etoile/core';
import { appearanceFromRow } from './league.ts';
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

/** A player's appearance profile as edited in the visual tab (docs/11 §5.1). */
export interface PlayerProfileView {
  readonly appearance: Appearance;
  readonly memo: string;
  /** The character type (docs/02; content generation.json personalities). */
  readonly personality: string;
}

export async function playerProfile(db: SqlExecutor, player: string): Promise<PlayerProfileView> {
  const [r] = await db.query(
    `SELECT p.portrait_seed, p.region, p.position, p.height_cm, p.weight_kg, p.personality,
            a.hair_color, a.hair_style, a.hair_length, a.eye_color, a.skin_tone, a.build,
            a.features_json, a.memo
       FROM players p LEFT JOIN player_appearance a ON a.player_id = p.player_id
      WHERE p.player_id = ?`,
    [playerIdOf(player)],
  );
  if (!r) throw new Error(`no player ${player}`);
  return {
    appearance: appearanceFromRow(r),
    memo: typeof r['memo'] === 'string' ? r['memo'] : '',
    personality: String(r['personality']),
  };
}

const BUILDS = ['SLIM', 'ATHLETIC', 'STRONG', 'HEAVY'];

/**
 * Saves an edited appearance (docs/11 §5.1: the generated portrait follows it). The hair length
 * follows the style; values outside the lists are refused.
 */
export async function saveAppearance(
  db: SqlExecutor,
  player: string,
  a: Appearance,
  memo: string,
): Promise<void> {
  const ok =
    (HAIR_COLORS as readonly string[]).includes(a.hairColor) &&
    (HAIR_STYLES as readonly string[]).includes(a.hairStyle) &&
    (EYE_COLORS as readonly string[]).includes(a.eyeColor) &&
    BUILDS.includes(a.build) &&
    Number.isInteger(a.skinTone) &&
    a.skinTone >= 1 &&
    a.skinTone <= 10 &&
    a.features.every((f) => (FEATURES as readonly string[]).includes(f));
  if (!ok) throw new Error('not an appearance profile');
  const features = FEATURES.filter((f) => a.features.includes(f));
  await db.execBatch([
    {
      sql: `INSERT INTO player_appearance (player_id, hair_color, hair_style, hair_length, eye_color,
              skin_tone, build, features_json, memo, updated_turn_index)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT turn_index FROM save_meta))
            ON CONFLICT(player_id) DO UPDATE SET hair_color = excluded.hair_color,
              hair_style = excluded.hair_style, hair_length = excluded.hair_length,
              eye_color = excluded.eye_color, skin_tone = excluded.skin_tone, build = excluded.build,
              features_json = excluded.features_json, memo = excluded.memo,
              updated_turn_index = excluded.updated_turn_index`,
      params: [
        playerIdOf(player),
        a.hairColor,
        a.hairStyle,
        LENGTH_OF[a.hairStyle],
        a.eyeColor,
        a.skinTone,
        a.build,
        JSON.stringify(features),
        memo.trim() === '' ? null : memo.trim().slice(0, 500),
      ],
    },
  ]);
}

/** The team's visual settings (docs/11 §9.4), kept in `save_meta.settings_json`. */
export interface VisualSettings {
  /** The common style put first in every prompt. */
  readonly teamStyle: string;
  /** The uniform description ('' = made from the colours). */
  readonly uniformNote: string;
}

async function settingsJson(db: SqlExecutor): Promise<Record<string, unknown>> {
  const [r] = await db.query('SELECT settings_json FROM save_meta WHERE id = 1');
  try {
    const o: unknown = JSON.parse(String(r?.['settings_json'] ?? '{}'));
    return o && typeof o === 'object' ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function visualSettings(db: SqlExecutor): Promise<VisualSettings> {
  const v = (await settingsJson(db))['visual'] as Partial<VisualSettings> | undefined;
  return {
    teamStyle: typeof v?.teamStyle === 'string' ? v.teamStyle : '',
    uniformNote: typeof v?.uniformNote === 'string' ? v.uniformNote : '',
  };
}

export async function saveVisualSettings(db: SqlExecutor, v: VisualSettings): Promise<void> {
  const all = await settingsJson(db);
  all['visual'] = {
    teamStyle: v.teamStyle.slice(0, 1000),
    uniformNote: v.uniformNote.slice(0, 500),
  };
  await db.execBatch([
    { sql: 'UPDATE save_meta SET settings_json = ? WHERE id = 1', params: [JSON.stringify(all)] },
  ]);
}

/** The active slots of a club's players, with the variants (docs/11 §9.2), by engine id. */
export async function clubVisualSlots(
  db: SqlExecutor,
  abbr: string,
): Promise<Map<string, { slot: ArtSlot; variant: string; hash: string }[]>> {
  const rows = await db.query(
    `SELECT s.player_id, s.slot, s.variant, s.asset_hash
       FROM player_visual_slots s
       JOIN players p ON p.player_id = s.player_id JOIN teams t ON t.team_id = p.team_id
      WHERE t.abbr = ? AND s.active = 1 ORDER BY s.player_id, s.slot, s.variant`,
    [abbr],
  );
  const out = new Map<string, { slot: ArtSlot; variant: string; hash: string }[]>();
  for (const r of rows) {
    const slot = String(r['slot']);
    if (!isSlot(slot)) continue;
    const key = `P${Number(r['player_id'])}`;
    const list = out.get(key) ?? [];
    list.push({ slot, variant: String(r['variant']), hash: String(r['asset_hash']) });
    out.set(key, list);
  }
  return out;
}

/**
 * Points every active slot that uses `from` at `to` instead (a new version with the same crop):
 * a missing picture given again (docs/11 §7.2 「見つからない画像」から再指定). Returns the
 * players changed.
 */
export async function replaceVisualAsset(
  db: SqlExecutor,
  from: string,
  to: string,
): Promise<string[]> {
  if (!HASH.test(from) || !HASH.test(to)) throw new Error('not a picture hash');
  const rows = await db.query(
    `SELECT player_id, slot, variant, asset_hash, crop_json, version, active, created_turn_index
       FROM player_visual_slots WHERE asset_hash = ? AND active = 1 ORDER BY player_id, slot, variant`,
    [from],
  );
  const by = new Map<string, VisualSlotInput[]>();
  for (const r of rows) {
    const v = versionOf(r);
    if (!v) continue;
    const key = `P${Number(r['player_id'])}`;
    const list = by.get(key) ?? [];
    list.push({
      slot: v.slot,
      variant: v.variant,
      hash: to,
      crop: v.crop,
      ...(v.focal ? { focal: v.focal } : {}),
    });
    by.set(key, list);
  }
  for (const [player, slots] of by) await saveVisual(db, player, slots);
  return [...by.keys()];
}
