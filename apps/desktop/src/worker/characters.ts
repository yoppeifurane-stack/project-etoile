/**
 * The characters (docs/06 §4.14, docs/02 §11.1–11.2, T6-08): the twenty-two unique characters (the
 * main fifteen first) with their profiles, and the user's club's generated players.
 * @see docs/06_ui_ux.md §4.14
 */
import { clubArt, leagueClubs, playerBios, saveSummary, type SqlExecutor } from '@etoile/persistence';
import type { PlayerArt } from '@etoile/core';
import { ASSISTANT_KEY, type CharactersData, type ClubRef } from '../ipc/protocol.ts';
import { content } from './content.ts';

/** @see docs/06 §4.14 */
export async function charactersData(db: SqlExecutor): Promise<CharactersData> {
  const summary = await saveSummary(db);
  if (!summary) throw new Error('no game open');
  const clubs = await leagueClubs(db);
  const ref = new Map(clubs.map((x) => [x.abbr, { abbr: x.abbr, name: x.name, colors: x.colors } satisfies ClubRef]));
  const user = clubs.find((x) => x.user)!;
  const linked = await db.query(
    `SELECT c.content_key, c.player_id, t.abbr FROM characters c
       LEFT JOIN players p ON p.player_id = c.player_id LEFT JOIN teams t ON t.team_id = p.team_id`,
  );
  const at = new Map(linked.map((r) => [String(r['content_key']), { player: r['player_id'] === null ? null : `P${Number(r['player_id'])}`, abbr: r['abbr'] === null ? null : String(r['abbr']) }]));
  const bios = new Map<string, Awaited<ReturnType<typeof playerBios>>>();
  const arts = new Map<string, Map<string, PlayerArt>>();
  const club = async (abbr: string) => {
    if (!bios.has(abbr)) {
      bios.set(abbr, await playerBios(db, abbr));
      arts.set(abbr, await clubArt(db, abbr));
    }
    return { bios: bios.get(abbr)!, arts: arts.get(abbr)! };
  };
  const defs = [...content().characters].sort((a, b) => (a.role === b.role ? (a.id < b.id ? -1 : 1) : a.role === 'MAIN' ? -1 : 1));
  const nick = new Map(defs.map((d) => [d.id, d.nicknameJa]));
  const sheets = new Map(
    (await db.query("SELECT key, value FROM game_settings WHERE key LIKE 'faceSheet:%'")).map((r) => [String(r['key']).slice('faceSheet:'.length), String(r['value'])]),
  );
  // Her affinity with the GM (T22-02): the relationships table, by her player.
  const levels = new Map((await db.query('SELECT player_id, level FROM relationships')).map((r) => [`P${Number(r['player_id'])}`, Number(r['level'])]));
  const unique: CharactersData['unique'][number][] = [];
  for (const d of defs) {
    const where = at.get(d.id);
    const abbr = where?.abbr ?? null;
    const c = abbr ? await club(abbr) : null;
    const bio = where?.player && c ? c.bios.get(where.player) : undefined;
    const art = where?.player && c ? c.arts.get(where.player) : undefined;
    unique.push({
      id: d.id,
      role: d.role,
      nameJa: d.nameJa,
      nickname: d.nicknameJa,
      ...(abbr && ref.has(abbr) ? { club: ref.get(abbr)! } : {}),
      position: d.position,
      age: bio ? summary.year - bio.birthYear : d.age,
      ...(where?.player ? { playerId: where.player } : {}),
      ...(bio ? { portrait: { seed: bio.portraitSeed, appearance: bio.appearance } } : {}),
      ...(art ? { art } : {}),
      ...(bio?.jersey !== undefined ? { jersey: bio.jersey } : {}),
      profile: {
        birthday: d.birthday,
        heightCm: d.heightCm,
        hometownJa: d.hometownJa,
        region: d.region,
        speaksFrench: d.nativeLang === 'fr',
        personalityJa: d.personalityJa,
        hobbiesJa: d.hobbiesJa,
        likesJa: d.likesJa,
        dislikesJa: d.dislikesJa,
        backgroundJa: d.backgroundJa,
        goalJa: d.goalJa,
        catchphraseJa: d.catchphraseJa,
        storyJa: d.storyJa,
        looks: { hairJa: d.looks.hairJa, eyesJa: d.looks.eyesJa, vibeJa: d.looks.vibeJa, ...(d.looks.skinJa ? { skinJa: d.looks.skinJa } : {}), ...(d.looks.bodyJa ? { bodyJa: d.looks.bodyJa } : {}) },
        ...(d.rivalOf ? { rivalOf: nick.get(d.rivalOf) ?? d.rivalOf } : {}),
        faceSheet: sheets.get(d.id) ?? '',
      },
      ...(d.role === 'MAIN' && abbr === user.abbr && where?.player ? { affinity: levels.get(where.player) ?? 1 } : {}),
    });
  }
  const mine = await club(user.abbr);
  const characterPlayers = new Set([...at.values()].map((x) => x.player));
  const generated = [...mine.bios.values()]
    .filter((b) => !characterPlayers.has(b.id))
    .map((b) => ({
      playerId: b.id,
      name: `${b.firstName} ${b.lastName}`,
      position: b.position,
      age: summary.year - b.birthYear,
      region: b.region,
      portrait: { seed: b.portraitSeed, appearance: b.appearance },
      ...(mine.arts.has(b.id) ? { art: mine.arts.get(b.id)! } : {}),
      ...(b.jersey !== undefined ? { jersey: b.jersey } : {}),
    }))
    .sort((a, b) => (a.position === b.position ? (a.name < b.name ? -1 : 1) : a.position < b.position ? -1 : 1));
  const relations = content().relations.relations.map((r) => ({ a: r.a, b: r.b, kind: r.kind, note: r.noteJa }));
  return { userClub: ref.get(user.abbr)!, unique, generated, relations, staff: { faceSheet: sheets.get(ASSISTANT_KEY) ?? '' } };
}
