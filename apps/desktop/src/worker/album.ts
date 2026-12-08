/**
 * The album and the recollection (docs/02 §11.12, T6-07): the pictures seen (on the stage, in the
 * events, the memorial ones) and the events read, by character.
 * @see docs/02_gdd.md §11.12
 */
import type { SqlExecutor } from '@etoile/persistence';
import type { AlbumData, BookSaveEntry } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { memorialsByPlayer } from './memorials.ts';
import { sceneCatalog } from './venues.ts';

const BASE_SLOTS = ['MAIN', 'ICON', 'CARD', 'STAND'] as const;

/**
 * The character book's part from the save (T21-01): for each main (content order), the base art's
 * slots with a picture, every outfit (docs/02 §11.3) with or without a MAIN picture, her memorials.
 * @see docs/02 §17.5
 */
export async function bookSave(db: SqlExecutor): Promise<BookSaveEntry[]> {
  const memorials = await memorialsByPlayer(db);
  const out: BookSaveEntry[] = [];
  for (const c of content().characters.filter((x) => x.role === 'MAIN')) {
    const [row] = await db.query('SELECT player_id FROM characters WHERE content_key = ?', [c.id]);
    const id = row && row['player_id'] !== null ? Number(row['player_id']) : null;
    const slots = id === null ? [] : await db.query('SELECT slot, variant FROM player_visual_slots WHERE player_id = ? AND active = 1', [id]);
    const base = new Set(slots.filter((r) => String(r['variant']) === '').map((r) => String(r['slot'])));
    const dressed = new Set(slots.filter((r) => String(r['slot']) === 'MAIN').map((r) => String(r['variant']).split('.')[0]!));
    const m = id === null ? undefined : memorials.get(id);
    out.push({
      key: c.id,
      name: c.nicknameJa,
      base: BASE_SLOTS.filter((s) => base.has(s)),
      outfits: content().costumes.outfits.map((o) => ({ id: o.id, name: o.nameJa, picture: dressed.has(o.id) })),
      memorials: { filled: m?.filled ?? 0, empty: m?.empty ?? [] },
    });
  }
  return out;
}

/** @see docs/02 §11.12 */
export async function albumData(db: SqlExecutor): Promise<AlbumData> {
  const pictures = await db.query(
    "SELECT asset_hash, character_key, variant, kind, first_date FROM album_pictures WHERE character_key IS NOT NULL ORDER BY first_date, asset_hash",
  );
  const events = await db.query('SELECT event_id, character_key, first_date, times FROM seen_events ORDER BY first_date, event_id');
  const keys = new Set<string>((await db.query('SELECT content_key FROM characters ORDER BY content_key')).map((r) => String(r['content_key'])));
  for (const r of [...pictures, ...events]) if (r['character_key'] !== null) keys.add(String(r['character_key']));
  const defs = new Map(content().characters.map((c) => [c.id, c]));
  const titles = new Map(content().events.map((e) => [e.id, e.titleJa]));
  return {
    characters: [...keys]
      .sort()
      .map((id) => ({
        id,
        name: defs.get(id)?.nicknameJa ?? id,
        pictures: pictures
          .filter((r) => String(r['character_key']) === id)
          .map((r) => ({
            hash: String(r['asset_hash']),
            variant: String(r['variant']),
            kind: String(r['kind']) as AlbumData['characters'][number]['pictures'][number]['kind'],
            date: String(r['first_date']),
          })),
        events: events
          .filter((r) => String(r['character_key']) === id)
          .map((r) => {
            const title = titles.get(String(r['event_id']));
            return { id: String(r['event_id']), date: String(r['first_date']), times: Number(r['times']), ...(title ? { title } : {}) };
          }),
      })),
    scenes: await sceneCatalog(db),
    book: await bookSave(db),
  };
}
