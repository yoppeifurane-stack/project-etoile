/**
 * Locked scenes and letters (T15-03, ADR-021): a scene that begins on its own waits on the stage
 * behind a lock and opens with answers to today's cards; left unopened when the day goes on, it is
 * kept as a letter (at most `letters.max`, the oldest goes), read later with a step smaller effect.
 * @see docs/02_gdd.md §10.12 の2, docs/06_ui_ux.md §4.21
 */
import type { SqlExecutor } from '@etoile/persistence';
import type { SceneLetterView } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { castView, pendingEvent } from './events.ts';
import { calendarData } from './day.ts';

const view = async (db: SqlExecutor, r: Record<string, unknown>): Promise<SceneLetterView | undefined> => {
  const e = content().events.find((x) => x.id === String(r['event_id']));
  if (!e) return undefined;
  const cast = await castView(db, JSON.parse(String(r['cast_json'])) as Record<string, string>);
  const who = cast['A'];
  // Its place (the practice prefers its Paris words, T15-06): the spot it was drawn at, else the
  // outing spot of its first scene's background.
  const spots = content().dates.spots;
  const location = e.scenes.find((s) => s.location)?.location;
  const kept = r['place'] ? spots.find((s) => s.id === String(r['place']))?.id : undefined;
  const place = kept ?? (location ? spots.find((s) => s.location === location)?.id : undefined);
  return { id: Number(r['letter_id']), title: e.titleJa, date: String(r['date']), ...(who ? { who } : {}), ...(place ? { place } : {}) };
};

/** The scene locked on the stage now (none while an event plays). */
export async function lockedScene(db: SqlExecutor): Promise<SceneLetterView | undefined> {
  if (await pendingEvent(db)) return undefined;
  const [r] = await db.query("SELECT * FROM scene_letters WHERE state = 'LOCKED' ORDER BY letter_id DESC LIMIT 1");
  return r ? view(db, r) : undefined;
}

/** The letters kept, the newest first. */
export async function sceneLetters(db: SqlExecutor): Promise<SceneLetterView[]> {
  const out: SceneLetterView[] = [];
  for (const r of await db.query("SELECT * FROM scene_letters WHERE state = 'LETTER' ORDER BY letter_id DESC")) {
    const v = await view(db, r);
    if (v) out.push(v);
  }
  return out;
}

/** The day goes on: the locked scenes become letters (how many); the oldest past `letters.max` go. */
export async function fileLetters(db: SqlExecutor): Promise<number> {
  const max = content().relationship.letters.max;
  const [n] = await db.query("SELECT COUNT(*) AS n FROM scene_letters WHERE state = 'LOCKED'");
  const filed = Number(n?.['n'] ?? 0);
  if (!filed) return 0;
  await db.execBatch([
    { sql: "UPDATE scene_letters SET state = 'LETTER' WHERE state = 'LOCKED'", params: [] },
    {
      sql: "DELETE FROM scene_letters WHERE state = 'LETTER' AND letter_id NOT IN (SELECT letter_id FROM scene_letters WHERE state = 'LETTER' ORDER BY letter_id DESC LIMIT ?)",
      params: [max],
    },
  ]);
  return filed;
}

/**
 * Opens a locked scene or a letter (its answers given, the UI's part): it becomes the event on the
 * stage, a letter's with `letter` (a step smaller). Refused while another event plays.
 */
export async function openScene(db: SqlExecutor, id: number): Promise<void> {
  if (await pendingEvent(db)) throw new Error('an event is playing');
  const [r] = await db.query('SELECT * FROM scene_letters WHERE letter_id = ?', [id]);
  if (!r) throw new Error(`no scene ${id}`);
  const cal = await calendarData(db);
  const known = content().events.some((x) => x.id === String(r['event_id']));
  await db.execBatch([
    ...(known
      ? [
          {
            sql: 'INSERT INTO pending_event (id, event_id, trigger, cast_json, date, slot, place, letter) VALUES (1, ?, ?, ?, ?, ?, ?, ?)',
            params: [String(r['event_id']), 'AUTO', String(r['cast_json']), cal.date, cal.slot, r['place'] ?? null, r['state'] === 'LETTER' ? 1 : 0],
          },
        ]
      : []),
    { sql: 'DELETE FROM scene_letters WHERE letter_id = ?', params: [id] },
  ]);
}
