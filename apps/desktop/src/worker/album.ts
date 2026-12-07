/**
 * The album and the recollection (docs/02 §11.12, T6-07): the pictures seen (on the stage, in the
 * events, the memorial ones) and the events read, by character.
 * @see docs/02_gdd.md §11.12
 */
import type { SqlExecutor } from '@etoile/persistence';
import type { AlbumData } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { sceneCatalog } from './venues.ts';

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
  };
}
