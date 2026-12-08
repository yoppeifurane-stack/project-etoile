/**
 * Memorial pictures (docs/02 §11.11, docs/11 §5.3, T6-13): the milestones found in the save, once
 * each (`memorial_art.memorial_key`), with the prompt the user copies to an image generator of
 * their own; the picture they make is imported later and joins the album. Nothing is sent anywhere.
 * @see docs/02_gdd.md §11.11, docs/11_art_pipeline.md §5.3
 */
import { leagueClubs, playerProfile, turnState, type SqlExecutor } from '@etoile/persistence';
import { memorialPrompt } from '@etoile/core';
import { ASSISTANT_KEY, type MemorialData, type MemorialKind, type MemorialNotice } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { RECORD_STATS } from './leagueData.ts';

/** A saved setting (`game_settings`). */
async function setting(db: SqlExecutor, key: string): Promise<string | undefined> {
  const [r] = await db.query('SELECT value FROM game_settings WHERE key = ?', [key]);
  return r ? String(r['value']) : undefined;
}

/** The season awards that make a memorial (the almanac's). */
const AWARDS = ['MVP', 'OPOY', 'DPOY', 'ROY', 'COMEBACK', 'BOWL_MVP'];

interface Found {
  readonly key: string;
  readonly kind: MemorialKind;
  readonly cast: readonly number[];
  readonly detail?: string;
}

/**
 * The kinds added by T7-17 live in the key's prefix (`CONFESSION:12`, `EVENT:<event id>`): the
 * table's `kind` column has a CHECK of the first nine, and the save format stays as it is (ADR-013),
 * so the column keeps a stand-in of the old kinds.
 */
const KEYED_KINDS: readonly MemorialKind[] = ['CONFESSION', 'DATING_1Y', 'EVENT', 'GOAL', 'CHAPTER'];
const columnKind = (k: MemorialKind) => (KEYED_KINDS.includes(k) ? 'BOND5' : k);
const rowKind = (r: Record<string, unknown>): MemorialKind => {
  const k = String(r['memorial_key']).split(':')[0] as MemorialKind;
  return KEYED_KINDS.includes(k) ? k : (String(r['kind']) as MemorialKind);
};

const ids = (rows: readonly Record<string, unknown>[], col = 'player_id') =>
  rows.map((r) => Number(r[col]));

/**
 * A team milestone's cast (T7-11, ADR-011): the lead when she is on the club, then the players
 * closest to the GM, three in all.
 */
async function teamCast(db: SqlExecutor): Promise<number[]> {
  const [lead] = await db.query(
    `SELECT c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1
      WHERE c.content_key = ? AND p.status = 'ACTIVE'`,
    [content().relationship.lead.character],
  );
  const near = await closest(db, 3);
  if (!lead) return near;
  const id = Number(lead['player_id']);
  return [id, ...near.filter((x) => x !== id)].slice(0, 3);
}

/** The user's players closest to the GM (affinity, then OVR), for a team milestone. */
async function closest(db: SqlExecutor, n: number): Promise<number[]> {
  return ids(
    await db.query(
      `SELECT p.player_id FROM players p JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1
         LEFT JOIN relationships r ON r.player_id = p.player_id LEFT JOIN player_attributes a ON a.player_id = p.player_id
        WHERE p.status = 'ACTIVE' ORDER BY COALESCE(r.level, 1) DESC, COALESCE(r.points, 0) DESC, a.ovr DESC, p.player_id LIMIT ?`,
      [n],
    ),
  );
}

/** Whether the user's club's regular season of `seasonId` is over. */
async function regularOver(db: SqlExecutor, seasonId: number): Promise<boolean> {
  const [r] = await db.query(
    `SELECT COUNT(*) AS n, SUM(status = 'FINAL') AS done FROM matches WHERE season_id = ? AND kind = 'REGULAR'`,
    [seasonId],
  );
  return Number(r?.['n'] ?? 0) > 0 && Number(r?.['n']) === Number(r?.['done']);
}

interface Best {
  readonly v: number;
  readonly player: number;
}
/** The better of two season lines: more, then the lower player id (the order of the record query). */
const better = (a: Best | undefined, b: Best): Best =>
  !a || b.v > a.v || (b.v === a.v && b.player < a.player) ? b : a;
const bestKey = (stat: string) => `cache.seasonBest.${stat}`;

/**
 * The best regular-season line of each record stat before `seasonId` (T7-02). Kept in
 * `game_settings` with the last season it covers; the stats missing or old are read from every
 * season's games in one pass (the lines summed by player and season, the best kept here).
 */
async function bestsBefore(
  db: SqlExecutor,
  seasonId: number,
): Promise<Map<string, Best | undefined>> {
  const out = new Map<string, Best | undefined>();
  const stale: string[] = [];
  for (const stat of RECORD_STATS) {
    const [r] = await db.query('SELECT value FROM game_settings WHERE key = ?', [bestKey(stat)]);
    const kept = r
      ? (JSON.parse(String(r['value'])) as { through: number; best: Best | null })
      : undefined;
    if (kept?.through === seasonId - 1) out.set(stat, kept.best ?? undefined);
    else stale.push(stat);
  }
  if (!stale.length) return out;
  const rows = await db.query(
    `SELECT s.player_id, ${stale.map((x) => `SUM(s.${x}) AS ${x}`).join(', ')} FROM match_player_stats s JOIN matches m USING (match_id)
      WHERE m.status = 'FINAL' AND m.kind = 'REGULAR' AND m.season_id < ? GROUP BY s.player_id, m.season_id`,
    [seasonId],
  );
  for (const stat of stale) {
    let best: Best | undefined;
    for (const r of rows)
      best = better(best, { v: Number(r[stat]), player: Number(r['player_id']) });
    out.set(stat, best);
  }
  return out;
}

async function keepBest(db: SqlExecutor, stat: string, through: number, best: Best): Promise<void> {
  await db.execBatch([
    {
      sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)',
      params: [bestKey(stat), JSON.stringify({ through, best })],
    },
  ]);
}

/** The milestones reached so far (the keys already kept are skipped by the caller). */
async function milestones(db: SqlExecutor, records: boolean, date: string): Promise<Found[]> {
  const out: Found[] = [];
  const st = await turnState(db);
  const user = '(SELECT team_id FROM teams WHERE is_user = 1)';
  const won = `m.status = 'FINAL' AND ((m.home_team_id = ${user} AND m.home_score > m.away_score) OR (m.away_team_id = ${user} AND m.away_score > m.home_score))`;
  const [first] = await db.query(`SELECT m.match_id FROM matches m WHERE ${won} LIMIT 1`);
  if (first) out.push({ key: 'FIRST_WIN', kind: 'FIRST_WIN', cast: await teamCast(db) });
  const [po] = await db.query(
    `SELECT m.match_id FROM matches m WHERE m.kind = 'PLAYOFF' AND (m.home_team_id = ${user} OR m.away_team_id = ${user}) LIMIT 1`,
  );
  if (po) out.push({ key: 'FIRST_PLAYOFF', kind: 'FIRST_PLAYOFF', cast: await teamCast(db) });
  for (const r of await db.query(
    `SELECT m.season_id FROM matches m WHERE m.turn_code = 'PO4' AND ${won} ORDER BY m.season_id`,
  ))
    out.push({ key: `BOWL:${String(r['season_id'])}`, kind: 'BOWL', cast: await teamCast(db) });
  // The chapters with a picture of their own (T19-02): the first (the new club) and the third (the
  // rival); the others' pictures are the first win's, the first playoff's and the Bowl's.
  for (const r of await db.query("SELECT chapter FROM club_chapters WHERE chapter IN ('OPENING', 'RIVAL') ORDER BY chapter"))
    out.push({ key: `CHAPTER:${String(r['chapter'])}`, kind: 'CHAPTER', cast: await teamCast(db), detail: `CHAPTER_${String(r['chapter'])}` });
  // The season's goal met (T19-01): its memorial slot, the tier as the scene's detail.
  for (const r of await db.query("SELECT year, tier FROM season_goals WHERE result = 'MET' ORDER BY year"))
    out.push({ key: `GOAL:${String(r['year'])}`, kind: 'GOAL', cast: await teamCast(db), detail: `GOAL_${String(r['tier'])}` });
  for (const r of await db.query(
    `SELECT year, type, player_id FROM history_awards WHERE team_id = ${user} AND player_id IS NOT NULL ORDER BY year, type, player_id`,
  ))
    if (AWARDS.includes(String(r['type'])))
      out.push({
        key: `AWARD:${String(r['year'])}:${String(r['type'])}:${String(r['player_id'])}`,
        kind: 'AWARD',
        cast: [Number(r['player_id'])],
        detail: String(r['type']),
      });
  // A season record, once the regular season is over (the best ever, held by one of the user's).
  // Checked on the turn it ends (PO1) only: the season's lines do not change after it, and each
  // check reads every season's games (T7-02: it slowed every later turn of a long game).
  const bests =
    records && st.turnCode === 'PO1' && (await regularOver(db, st.seasonId))
      ? await bestsBefore(db, st.seasonId)
      : undefined;
  if (bests)
    for (const stat of RECORD_STATS) {
      // This season's best line, then the best of the seasons before (kept, T7-02): the same
      // as the best of every season's lines, ties to the lower player id.
      const [cur] = await db.query(
        `SELECT s.player_id, SUM(s.${stat}) AS v, MAX(s.team_id = ${user}) AS mine FROM match_player_stats s
          WHERE s.match_id IN (SELECT match_id FROM matches WHERE status = 'FINAL' AND kind = 'REGULAR' AND season_id = ?) GROUP BY s.player_id ORDER BY v DESC, s.player_id LIMIT 1`,
        [st.seasonId],
      );
      const before = bests.get(stat);
      if (cur)
        await keepBest(
          db,
          stat,
          st.seasonId,
          better(before, { v: Number(cur['v']), player: Number(cur['player_id']) }),
        );
      if (!cur || Number(cur['mine']) !== 1 || Number(cur['v']) <= 0) continue;
      if (
        before &&
        better(before, { v: Number(cur['v']), player: Number(cur['player_id']) }) === before
      )
        continue;
      const [old] = await db.query(
        `SELECT MAX(value) AS v FROM history_records WHERE scope = 'SEASON' AND stat_key = ?`,
        [stat],
      );
      if (old && old['v'] !== null && Number(old['v']) >= Number(cur['v'])) continue;
      out.push({
        key: `RECORD:${st.year}:${stat}`,
        kind: 'RECORD',
        cast: [Number(cur['player_id'])],
        detail: stat,
      });
    }
  for (const r of await db.query(
    `SELECT r.player_id FROM relationships r JOIN players p ON p.player_id = r.player_id JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1
      WHERE r.level = 5 ORDER BY r.player_id`,
  ))
    out.push({
      key: `BOND5:${String(r['player_id'])}`,
      kind: 'BOND5',
      cast: [Number(r['player_id'])],
    });
  for (const r of await db.query(
    "SELECT scope FROM story_flags WHERE flag = 'story_complete' AND scope LIKE 'P%' ORDER BY scope",
  )) {
    const id = Number(String(r['scope']).slice(1));
    out.push({ key: `FINALE:${id}`, kind: 'FINALE', cast: [id] });
  }
  // A retirement: a unique character, or a player close to the GM (Lv3 and up), who ended with the club.
  for (const r of await db.query(
    `SELECT p.player_id FROM players p LEFT JOIN characters c ON c.player_id = p.player_id LEFT JOIN relationships r ON r.player_id = p.player_id
      WHERE p.status = 'RETIRED' AND p.team_id = ${user} AND (c.player_id IS NOT NULL OR COALESCE(r.level, 1) >= 3) ORDER BY p.player_id`,
  ))
    out.push({
      key: `RETIRE:${String(r['player_id'])}`,
      kind: 'RETIRE',
      cast: [Number(r['player_id'])],
    });
  for (const r of await db.query(
    `SELECT hof_id, player_id FROM hall_of_fame WHERE primary_team_id = ${user} AND player_id IS NOT NULL ORDER BY hof_id`,
  ))
    out.push({ key: `HOF:${String(r['hof_id'])}`, kind: 'HOF', cast: [Number(r['player_id'])] });
  // Dating (T7-17): the confession, then a year together (the day kept as YYYYMMDD).
  const today = Number(date.replaceAll('-', ''));
  for (const r of await db.query("SELECT scope, value FROM story_flags WHERE flag = 'dating' AND scope LIKE 'P%' ORDER BY scope")) {
    const id = Number(String(r['scope']).slice(1));
    out.push({ key: `CONFESSION:${id}`, kind: 'CONFESSION', cast: [id] });
    if (today >= Number(r['value']) + 10000) out.push({ key: `DATING_1Y:${id}`, kind: 'DATING_1Y', cast: [id] });
  }
  return out;
}

/**
 * A unique character's look in the prompts: her looks, with the user's FACE SHEET (T7-17) as the
 * face to keep when there is one (the looks still give the hair and the build).
 * @see docs/11 §5.3
 */
export function lookOf(looks: string | undefined, sheet: string | undefined): string | undefined {
  const face = sheet?.trim();
  if (!face) return looks;
  return looks ? `${looks}; FACE SHEET (keep this exact face): ${face}` : `FACE SHEET (keep this exact face): ${face}`;
}

/** The prompt of a memorial (the user's style, else the template's). @see docs/11 §5.3 */
async function promptOf(
  db: SqlExecutor,
  kind: string,
  cast: readonly number[],
  detail: string,
  weather: string,
): Promise<string> {
  const club = (await leagueClubs(db)).find((x) => x.user)!;
  const year = (await turnState(db)).year;
  const people = [];
  for (const id of cast) {
    const [p] = await db.query('SELECT position, birth_year FROM players WHERE player_id = ?', [
      id,
    ]);
    if (!p) continue;
    const profile = await playerProfile(db, `P${id}`);
    const [ch] = await db.query('SELECT content_key FROM characters WHERE player_id = ?', [id]);
    const key = ch ? String(ch['content_key']) : undefined;
    const look = key ? lookOf(content().characters.find((x) => x.id === key)?.looks.en, await setting(db, `faceSheet:${key}`)) : undefined;
    people.push({
      ...(look ? { look } : {}),
      teamStyle: '',
      uniformNote: '',
      teamName: club.name,
      colors: club.colors,
      age: year - Number(p['birth_year']),
      position: String(p['position']),
      appearance: profile.appearance,
      memo: profile.memo,
    });
  }
  const art = kind === 'EVENT' ? content().events.find((e) => e.id === detail)?.art : undefined;
  return memorialPrompt(content().memorials, {
    kind,
    detail: kind === 'EVENT' ? '' : detail,
    ...(art ? { scene: art } : {}),
    style: (await setting(db, 'memorialStyle')) ?? '',
    weather,
    colors: club.colors,
    cast: people,
  });
}

/**
 * Keeps the milestones reached since the last look, each once, with its prompt (saved at once,
 * ADR-008). Returns the new ones for the notice. The season records (heavier) are looked at only when
 * `records` (the week's processing).
 * @see docs/02 §11.11
 */
export async function detectMemorials(
  db: SqlExecutor,
  date: string,
  weather: string,
  records = true,
): Promise<MemorialNotice[]> {
  const known = new Set(
    (await db.query('SELECT memorial_key FROM memorial_art')).map((r) => String(r['memorial_key'])),
  );
  const fresh = (await milestones(db, records, date)).filter((f) => !known.has(f.key));
  const out: MemorialNotice[] = [];
  for (const f of fresh) {
    const prompt = await promptOf(db, f.kind, f.cast, f.detail ?? '', weather);
    await db.execBatch([
      {
        sql: `INSERT OR IGNORE INTO memorial_art (memorial_key, kind, date, cast_json, detail, weather, prompt_en, unlocked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          f.key,
          columnKind(f.kind),
          date,
          JSON.stringify(f.cast.map((id) => `P${id}`)),
          f.detail ?? '',
          weather,
          prompt,
          date,
        ],
      },
    ]);
    out.push({ kind: f.kind, names: await namesOf(db, f.cast) });
  }
  return out;
}

/**
 * The picture of a key intimate event just played (T7-17, the event's `art`): kept in the memorial
 * list once, with its prompt (`EVENT:<event id>`).
 * @see docs/11 §5.3, docs/02 §11.11
 */
export async function eventMemorial(db: SqlExecutor, eventId: string, cast: readonly number[], date: string, weather: string): Promise<void> {
  const prompt = await promptOf(db, 'EVENT', cast, eventId, weather);
  await db.execBatch([
    {
      sql: `INSERT OR IGNORE INTO memorial_art (memorial_key, kind, date, cast_json, detail, weather, prompt_en, unlocked_at) VALUES (?, 'BOND5', ?, ?, ?, ?, ?, ?)`,
      params: [`EVENT:${eventId}`, date, JSON.stringify(cast.map((id) => `P${id}`)), eventId, weather, prompt, date],
    },
  ]);
}

async function namesOf(db: SqlExecutor, cast: readonly number[]): Promise<string[]> {
  const defs = new Map(content().characters.map((c) => [c.id, c.nicknameJa]));
  const out: string[] = [];
  for (const id of cast) {
    const [r] = await db.query(
      'SELECT p.first_name, c.content_key FROM players p LEFT JOIN characters c ON c.player_id = p.player_id WHERE p.player_id = ?',
      [id],
    );
    if (r)
      out.push(
        (r['content_key'] !== null ? defs.get(String(r['content_key'])) : undefined) ??
          String(r['first_name']),
      );
  }
  return out;
}

const castOf = (json: unknown): number[] =>
  (JSON.parse(String(json)) as string[]).map((s) => Number(s.slice(1)));

/** The memorials for the album, newest first. @see docs/02 §11.11, §11.12 */
export async function memorialData(db: SqlExecutor): Promise<MemorialData> {
  if ((await setting(db, 'memorialTemplate')) !== content().memorials.version) await rewriteUnused(db);
  const rows = await db.query('SELECT * FROM memorial_art ORDER BY date DESC, memorial_id DESC');
  const titles = new Map(content().events.map((e) => [e.id, e.titleJa]));
  const items = [];
  for (const r of rows)
    items.push({
      id: Number(r['memorial_id']),
      kind: rowKind(r),
      date: String(r['date']),
      names: await namesOf(db, castOf(r['cast_json'])),
      prompt: String(r['prompt_en']),
      ...(r['detail'] ? { detail: String(r['detail']) } : {}),
      ...(rowKind(r) === 'EVENT' && titles.has(String(r['detail'])) ? { title: titles.get(String(r['detail']))! } : {}),
      ...(r['asset_hash'] !== null ? { hash: String(r['asset_hash']) } : {}),
    });
  const hung = await setting(db, 'stageMemorial');
  return {
    items,
    style: (await setting(db, 'memorialStyle')) ?? '',
    defaultStyle: content().memorials.style,
    ...(hung ? { onStage: Number(hung) } : {}),
  };
}

/**
 * The picture made from a memorial's prompt (imported into the art library by the UI): kept with
 * the memorial and put in the album under each character in it (saved at once).
 * @see docs/11 §5.3
 */
export async function setMemorialImage(
  db: SqlExecutor,
  id: number,
  hash: string,
): Promise<MemorialData> {
  const [r] = await db.query('SELECT cast_json, date FROM memorial_art WHERE memorial_id = ?', [
    id,
  ]);
  if (!r) throw new Error(`no memorial ${id}`);
  const st: { sql: string; params: (string | number)[] }[] = [
    { sql: 'UPDATE memorial_art SET asset_hash = ? WHERE memorial_id = ?', params: [hash, id] },
  ];
  const [today] = await db.query('SELECT date FROM calendar_state WHERE id = 1');
  const date = String(today?.['date'] ?? r['date']);
  const cast = castOf(r['cast_json']);
  const [first] = cast;
  const [ch] =
    first === undefined
      ? []
      : await db.query('SELECT content_key FROM characters WHERE player_id = ?', [first]);
  // A unique character's page of the album shows it too (every memorial is in the memorial list).
  if (ch)
    st.push({
      sql: `INSERT OR REPLACE INTO album_pictures (asset_hash, player_id, character_key, variant, kind, first_date) VALUES (?, ?, ?, '', 'MEMORIAL', ?)`,
      params: [hash, first!, String(ch['content_key']), date],
    });
  await db.execBatch(st);
  return memorialData(db);
}

/**
 * Writes the prompts not yet used again (the user's style, else the template's), and notes the
 * template's version: a new default style reaches the old saves' unused prompts, a user's style stays.
 * @see docs/11 §5.3
 */
async function rewriteUnused(db: SqlExecutor): Promise<void> {
  for (const r of await db.query(
    'SELECT * FROM memorial_art WHERE asset_hash IS NULL ORDER BY memorial_id',
  )) {
    const prompt = await promptOf(
      db,
      rowKind(r),
      castOf(r['cast_json']),
      String(r['detail']),
      String(r['weather']),
    );
    await db.execBatch([
      {
        sql: 'UPDATE memorial_art SET prompt_en = ? WHERE memorial_id = ?',
        params: [prompt, Number(r['memorial_id'])],
      },
    ]);
  }
  await db.execBatch([
    {
      sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('memorialTemplate', ?)",
      params: [content().memorials.version],
    },
  ]);
}

/** The user's style block (empty: the template's); the prompts not yet used are written again. */
export async function setMemorialStyle(db: SqlExecutor, style: string): Promise<MemorialData> {
  await db.execBatch([
    {
      sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('memorialStyle', ?)",
      params: [style.trim()],
    },
  ]);
  await rewriteUnused(db);
  return memorialData(db);
}

/**
 * A character's FACE SHEET (T7-17; the assistant GM's too, T9-08): kept in `game_settings` (`faceSheet:<id>`; empty removes it), and
 * the prompts not yet used are written again with it.
 * @see docs/11 §5.3
 */
export async function setFaceSheet(db: SqlExecutor, id: string, text: string): Promise<void> {
  // The assistant GM is staff, not a character of the content (T9-08): her key is `assistant`.
  if (id !== ASSISTANT_KEY && !content().characters.some((c) => c.id === id)) throw new Error(`no character ${id}`);
  const face = text.trim().replace(/\s+/g, ' ').slice(0, 1000);
  await db.execBatch([
    face
      ? { sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)', params: [`faceSheet:${id}`, face] }
      : { sql: 'DELETE FROM game_settings WHERE key = ?', params: [`faceSheet:${id}`] },
  ]);
  await rewriteUnused(db);
}

/** Hangs a memorial picture on the stage (null: takes it down). @see docs/11 §5.3 */
export async function setStageMemorial(db: SqlExecutor, id: number | null): Promise<MemorialData> {
  if (id === null)
    await db.execBatch([{ sql: "DELETE FROM game_settings WHERE key = 'stageMemorial'" }]);
  else {
    const [r] = await db.query('SELECT asset_hash FROM memorial_art WHERE memorial_id = ?', [id]);
    if (!r || r['asset_hash'] === null) throw new Error(`memorial ${id} has no picture`);
    await db.execBatch([
      {
        sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('stageMemorial', ?)",
        params: [String(id)],
      },
    ]);
  }
  return memorialData(db);
}

/**
 * The memorials of each player in them (T21-01, the character book): how many have a picture,
 * and the kinds of the ones still without.
 * @see docs/02 §17.5
 */
export async function memorialsByPlayer(db: SqlExecutor): Promise<Map<number, { filled: number; empty: MemorialKind[] }>> {
  const out = new Map<number, { filled: number; empty: MemorialKind[] }>();
  for (const r of await db.query('SELECT memorial_key, kind, cast_json, asset_hash FROM memorial_art ORDER BY date, memorial_id')) {
    for (const id of castOf(r['cast_json'])) {
      const e = out.get(id) ?? { filled: 0, empty: [] };
      if (r['asset_hash'] !== null) e.filled++;
      else e.empty.push(rowKind(r));
      out.set(id, e);
    }
  }
  return out;
}
