/**
 * The three cards of a collab ticket (ADR-016, docs/02 §10.11, T12-08), computed in the worker:
 * it holds the content (content/collab/, the main characters) and the open save's fan-service
 * setting. learning.db (the tickets, the recent requests) stays on the UI side and is passed in.
 * @see docs/02_gdd.md §10.11
 */
import { collabProposals, type CollabMain, type CollabProposal } from '@etoile/learning';
import type { SqlExecutor } from '@etoile/persistence';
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
  return { fanService, cards: labelCards(cards) };
}
