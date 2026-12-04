/**
 * The stage (docs/06 §4.0, T6-05): the day's scene (the place, the time, the sky and the scene key
 * the background and the sound are asked by), who stands on it, and the notices beside it.
 * @see docs/06_ui_ux.md §4.0
 */
import { addDays, sceneKey, stageCharacter, stageLocation, type DaySlot } from '@etoile/core';
import { parseSeed } from '@etoile/engine';
import { clubArt, playerBios, turnState, type SqlExecutor } from '@etoile/persistence';
import type { StageData, StageNotice } from '../ipc/protocol.ts';
import { calendarData } from './day.ts';
import { content } from './content.ts';

/** The slot before (the night before a day, the day before a night). */
const previousSlot = (date: string, slot: DaySlot) => (slot === 'NIGHT' ? { date, slot: 'DAY' as const } : { date: addDays(date, -1), slot: 'NIGHT' as const });

/** @see docs/06 §4.0 */
export async function stageData(db: SqlExecutor): Promise<StageData> {
  const st = await turnState(db);
  const calendar = await calendarData(db);
  const seed = parseSeed(st.masterSeed);
  const location = stageLocation({
    seed,
    date: calendar.date,
    slot: calendar.slot,
    kind: calendar.kind,
    turnCode: calendar.turnCode,
    away: calendar.away,
  });
  const [u] = await db.query('SELECT team_id, abbr, cash_m FROM teams WHERE is_user = 1');
  const userId = Number(u?.['team_id'] ?? 0);
  const abbr = String(u?.['abbr'] ?? '');
  // ③ The main characters on the roster (① the event cast and ② a milestone come with T6-09).
  const cast = await db.query(
    `SELECT c.content_key, c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id
      WHERE c.role = 'MAIN' AND p.team_id = ? ORDER BY c.content_key`,
    [userId],
  );
  const who = stageCharacter({
    seed,
    date: calendar.date,
    slot: calendar.slot,
    previous: previousSlot(calendar.date, calendar.slot),
    candidates: cast.map((r) => ({ id: String(r['content_key']), weight: 1 })),
  });
  let character: StageData['character'];
  if (who) {
    const row = cast.find((r) => String(r['content_key']) === who)!;
    const playerId = `P${Number(row['player_id'])}`;
    const bio = (await playerBios(db, abbr)).get(playerId);
    const art = (await clubArt(db, abbr)).get(playerId);
    const def = content().characters.find((x) => x.id === who);
    if (bio)
      character = {
        id: who,
        playerId,
        name: def?.nicknameJa ?? `${bio.firstName} ${bio.lastName}`,
        portrait: { seed: bio.portraitSeed, appearance: bio.appearance },
        ...(art ? { art } : {}),
        ...(bio.jersey !== undefined ? { jersey: bio.jersey } : {}),
      };
  }
  // The notices: the injured, the trade offers waiting, the contracts ending this year.
  const notices: StageNotice[] = [];
  for (const r of await db.query(
    `SELECT p.first_name, p.last_name, i.weeks_out FROM injuries i JOIN players p ON p.player_id = i.player_id
      WHERE i.resolved = 0 AND p.team_id = ? ORDER BY i.weeks_out DESC, p.player_id LIMIT 3`,
    [userId],
  ))
    notices.push({ kind: 'INJURY', name: `${String(r['first_name'])} ${String(r['last_name'])}`, weeks: Number(r['weeks_out']) });
  const [offers] = await db.query(`SELECT COUNT(*) AS n FROM trades WHERE status = 'PROPOSED' AND team_b_id = ? AND turn_index = ?`, [userId, st.turnIndex]);
  if (Number(offers?.['n'] ?? 0) > 0) notices.push({ kind: 'TRADE', count: Number(offers!['n']) });
  const [ending] = await db.query(
    `SELECT COUNT(*) AS n FROM contracts k JOIN seasons s ON s.season_id = k.start_season_id
      WHERE k.status = 'ACTIVE' AND k.team_id = ? AND s.year + k.years - 1 = ?`,
    [userId, st.year],
  );
  if (Number(ending?.['n'] ?? 0) > 0) notices.push({ kind: 'CONTRACT', count: Number(ending!['n']) });
  return {
    calendar,
    scene: { location, time: calendar.time, weather: calendar.weather, key: sceneKey(location, calendar.time, calendar.weather) },
    ...(character ? { character } : {}),
    cash: Number(u?.['cash_m'] ?? 0),
    notices,
  };
}
