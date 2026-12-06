/**
 * The three cards of a collab ticket (ADR-016, docs/02 §10.11, T12-08), computed in the worker:
 * it holds the content (content/collab/, the main characters) and the open save's fan-service
 * setting. learning.db (the tickets, the recent requests) stays on the UI side and is passed in.
 * @see docs/02_gdd.md §10.11
 */
import { collabProposals, type CollabMain, type CollabProposal } from '@etoile/learning';
import { clubArt, leagueClubs, playerBios, type SqlExecutor } from '@etoile/persistence';
import type { MatchFace } from '../ipc/protocol.ts';
import { collabPrompt } from '@etoile/core';
import { content } from './content.ts';
import { eventSettings } from './events.ts';

/** A card with what the screen shows (names, the scene's title, the outfit and pose in Japanese). */
export interface CollabCard extends CollabProposal {
  readonly partnerName: string;
  readonly guestName: string;
  readonly sceneTitle: string;
  readonly placeJa: string;
  readonly seasonJa: string;
  readonly costumeJa: string;
  readonly poseJa: string;
  readonly framingJa: string;
}

export interface CollabCards {
  readonly fanService: number;
  readonly cards: readonly CollabCard[];
  /** The two characters' faces by their key, for the cards' pictures (T12-15); none without a save. */
  readonly faces?: Readonly<Record<string, MatchFace>>;
}

/** The main characters' faces (their generated portrait, their picture if imported) by key. */
export async function collabFaces(db: SqlExecutor, keys: readonly string[]): Promise<Record<string, MatchFace>> {
  const out: Record<string, MatchFace> = {};
  const want = [...new Set(keys)].sort();
  if (want.length === 0) return out;
  const rows = await db.query(
    `SELECT c.content_key, c.player_id, t.abbr FROM characters c JOIN players p USING (player_id)
       JOIN teams t ON t.team_id = p.team_id WHERE c.content_key IN (${want.map(() => '?').join(',')}) ORDER BY c.content_key`,
    want,
  );
  const byClub = new Map<string, { key: string; id: string }[]>();
  for (const r of rows) {
    const abbr = String(r['abbr']);
    byClub.set(abbr, [...(byClub.get(abbr) ?? []), { key: String(r['content_key']), id: `P${Number(r['player_id'])}` }]);
  }
  for (const abbr of [...byClub.keys()].sort()) {
    const bios = await playerBios(db, abbr);
    const arts = await clubArt(db, abbr);
    for (const { key, id } of byClub.get(abbr)!) {
      const bio = bios.get(id);
      if (!bio) continue;
      const art = arts.get(id);
      out[key] = { portrait: { seed: bio.portraitSeed, appearance: bio.appearance }, ...(art ? { art } : {}) };
    }
  }
  return out;
}

/** The main characters as the pairing sees them. */
export function collabMains(): CollabMain[] {
  return content()
    .characters.filter((c) => c.role === 'MAIN')
    .map((c) => ({ key: c.id, position: c.position, region: c.region }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** The materials as the generator reads them. */
export function collabMaterials() {
  const c = content().collab;
  return { places: c.places.places, scenes: c.scenes.scenes, costumes: c.costumes.costumes, poses: c.poses.poses, framings: c.framings.framings, pairing: c.pairing };
}

/** The cards with their labels. */
export function labelCards(cards: readonly CollabProposal[]): CollabCard[] {
  const c = content();
  const nick = (id: string) => {
    const ch = c.characters.find((x) => x.id === id);
    return ch ? (ch.nicknameJa ?? ch.nameJa) : id;
  };
  const m = c.collab;
  return cards.map((x) => ({
    ...x,
    partnerName: nick(x.partner),
    guestName: nick(x.guest),
    sceneTitle: m.scenes.scenes.find((s) => s.key === x.scene)?.titleJa ?? x.scene,
    placeJa: m.places.places.find((p) => p.key === x.place)?.ja ?? x.place,
    seasonJa: m.places.seasons.find((s) => s.key === x.season)?.ja ?? '',
    costumeJa: m.costumes.costumes.find((k) => k.key === x.costume)?.ja ?? x.costume,
    poseJa: m.poses.poses.find((p) => p.key === x.pose)?.ja ?? x.pose,
    framingJa: m.framings.framings.find((f) => f.key === x.framing)?.ja ?? x.framing,
  }));
}

/**
 * The cards for a ticket: the partner (the ticket's), the save's fan-service level (no save: the
 * defaults), the recent requests' pairs and scenes, the seed (the ticket).
 */
export async function collabCards(
  db: SqlExecutor | null,
  job: { readonly partner: string; readonly seed: string; readonly recent: readonly { readonly guest: string; readonly scene: string }[] },
): Promise<CollabCards> {
  const fanService = db ? (await eventSettings(db)).fanService : content().relationship.defaults.fanService;
  const cards = collabProposals({ partner: job.partner, mains: collabMains(), fanService, recent: job.recent, seed: job.seed }, collabMaterials());
  const faces = db ? await collabFaces(db, cards.flatMap((c) => [c.partner, c.guest])) : undefined;
  return { fanService, cards: labelCards(cards), ...(faces ? { faces } : {}) };
}

/** What a request's prompt is made from (the stored request's keys). */
export interface CollabPromptJob {
  readonly partner: string;
  readonly guest: string;
  readonly scene: string;
  readonly costume: string;
  readonly pose: string;
  readonly framing: string;
  readonly rarity: 'R' | 'SR' | 'SSR';
  readonly fanService: number;
}

async function setting(db: SqlExecutor, key: string): Promise<string | undefined> {
  const [r] = await db.query('SELECT value FROM game_settings WHERE key = ?', [key]);
  const v = r?.['value'];
  return v === undefined || v === null ? undefined : String(v);
}

/**
 * A request's English prompt (docs/11 §11): the save's style block (the memorial style, else the
 * template's), the two women's looks and FACE SHEETs, the materials' words, the club's colours.
 * Unknown keys (content changed) fall back to the key itself.
 */
export async function collabPromptOf(db: SqlExecutor, j: CollabPromptJob): Promise<string> {
  const c = content();
  const m = c.collab;
  const who = (id: string) => {
    const ch = c.characters.find((x) => x.id === id);
    return ch ? { name: `${ch.firstName} ${ch.lastName}`, position: ch.position, looks: ch.looks.en ?? '' } : { name: id, position: '', looks: '' };
  };
  const scene = m.scenes.scenes.find((s) => s.key === j.scene);
  const place = m.places.places.find((p) => p.key === scene?.place);
  const season = m.places.seasons.find((s) => s.key === scene?.season);
  const costume = m.costumes.costumes.find((k) => k.key === j.costume);
  const club = (await leagueClubs(db)).find((x) => x.user);
  return collabPrompt({
    style: (await setting(db, 'memorialStyle'))?.trim() || c.memorials.style,
    a: { ...who(j.partner), faceSheet: await setting(db, `faceSheet:${j.partner}`) },
    b: { ...who(j.guest), faceSheet: await setting(db, `faceSheet:${j.guest}`) },
    scene: scene?.en ?? j.scene,
    place: place?.en ?? '',
    season: season?.en ?? '',
    outfit: costume?.en ?? j.costume,
    cover: costume?.cover ?? '',
    pose: m.poses.poses.find((p) => p.key === j.pose)?.en ?? j.pose,
    framing: m.framings.framings.find((f) => f.key === j.framing)?.en ?? j.framing,
    rarity: j.rarity,
    fanService: j.fanService,
    colors: club?.colors ?? { primary: '#23407a', secondary: '#c99a2e' },
  });
}

/** A request's sheet (T12-09): its labels and its prompt. */
export interface CollabSheetData {
  readonly card: CollabCard;
  readonly prompt: string;
}

/** The sheet of a stored request: the labels (the scene's place and season from content) and the prompt. */
export async function collabSheet(db: SqlExecutor, j: CollabPromptJob): Promise<CollabSheetData> {
  const scene = content().collab.scenes.scenes.find((s) => s.key === j.scene);
  const [card] = labelCards([{ ...j, relations: [], place: scene?.place ?? '', season: scene?.season ?? 'ANY' }]);
  return { card: card!, prompt: await collabPromptOf(db, j) };
}

/** The labels of stored requests (the list of requests, T12-09). */
export function collabLabels(rows: readonly CollabPromptJob[]): CollabCard[] {
  const scenes = content().collab.scenes.scenes;
  return labelCards(
    rows.map((j) => {
      const scene = scenes.find((s) => s.key === j.scene);
      return { ...j, relations: [], place: scene?.place ?? '', season: scene?.season ?? 'ANY' };
    }),
  );
}
