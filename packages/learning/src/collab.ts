/**
 * Collab tickets and the three proposals (ADR-016, docs/02 §10.11, T12-08): a ticket per 300
 * learning points earned, and for a ticket three cards — the partner with another main character,
 * a scene, an outfit (up to the save's fan-service level), a friendly pose and a composition, each
 * card R, SR or SSR (looks only; an SSR card is a special scene). The guest is weighted by her
 * relations with the partner (friends, rivals, the same unit, the same origin) and a pair or a scene
 * of the recent requests comes up less. Deterministic from the seed (the ticket).
 * @see docs/02_gdd.md §10.11
 */
import { hashSeed, seededRandom } from './random.ts';

export type CollabRarity = 'R' | 'SR' | 'SSR';
const RARITY_ORDER: readonly CollabRarity[] = ['R', 'SR', 'SSR'];

/** The materials (content/collab/*.json), structurally. */
export interface CollabMaterials {
  readonly places: readonly { readonly key: string; readonly setting: string }[];
  readonly scenes: readonly { readonly key: string; readonly place: string; readonly season: string; readonly ssr?: boolean | undefined }[];
  readonly costumes: readonly { readonly key: string; readonly level: number; readonly settings: readonly string[] }[];
  readonly poses: readonly { readonly key: string; readonly settings?: readonly string[] | undefined }[];
  readonly framings: readonly { readonly key: string; readonly minRarity: CollabRarity }[];
  readonly pairing: {
    readonly proposals: number;
    readonly rarity: Readonly<Record<CollabRarity, number>>;
    readonly weights: { readonly base: number; readonly FRIENDS: number; readonly RIVALS: number; readonly UNIT: number; readonly ORIGIN: number };
    readonly recent: { readonly requests: number; readonly pairFactor: number; readonly sceneFactor: number };
    readonly originGroups: readonly (readonly string[])[];
    readonly units: Readonly<Record<string, string>>;
    readonly relations: readonly { readonly a: string; readonly b: string; readonly kinds: readonly ('FRIENDS' | 'RIVALS')[] }[];
  };
}

/** A main character as the pairing sees her. */
export interface CollabMain {
  readonly key: string;
  readonly position: string;
  readonly region: string;
}

export type CollabRelationKind = 'FRIENDS' | 'RIVALS' | 'UNIT' | 'ORIGIN';

export interface CollabProposal {
  readonly partner: string;
  readonly guest: string;
  readonly relations: readonly CollabRelationKind[];
  readonly rarity: CollabRarity;
  readonly scene: string;
  readonly place: string;
  readonly season: string;
  readonly costume: string;
  readonly pose: string;
  readonly framing: string;
}

function pick<T>(items: readonly T[], weight: (x: T) => number, rnd: () => number): T | undefined {
  const ws = items.map((x) => Math.max(0, weight(x)));
  const total = ws.reduce((a, b) => a + b, 0);
  if (total <= 0) return items[Math.floor(rnd() * items.length)];
  let r = rnd() * total;
  for (let i = 0; i < items.length; i++) {
    r -= ws[i]!;
    if (r < 0) return items[i];
  }
  return items[items.length - 1];
}

/** The relations between two main characters: the authored ones, the same unit, the same origin. */
export function collabRelations(a: CollabMain, b: CollabMain, m: CollabMaterials): CollabRelationKind[] {
  const p = m.pairing;
  const out = new Set<CollabRelationKind>();
  for (const r of p.relations) if ((r.a === a.key && r.b === b.key) || (r.a === b.key && r.b === a.key)) for (const k of r.kinds) out.add(k);
  const ua = p.units[a.position];
  if (ua !== undefined && ua === p.units[b.position]) out.add('UNIT');
  if (a.region === b.region || p.originGroups.some((g) => g.includes(a.region) && g.includes(b.region))) out.add('ORIGIN');
  return (['FRIENDS', 'RIVALS', 'UNIT', 'ORIGIN'] as const).filter((k) => out.has(k));
}

/** A guest's weight with the partner: base × each relation's factor, less for a recent pair. */
export function guestWeight(relations: readonly CollabRelationKind[], recentPair: boolean, m: CollabMaterials): number {
  const w = m.pairing.weights;
  const base = relations.reduce((acc, k) => acc * w[k], w.base);
  return recentPair ? base * m.pairing.recent.pairFactor : base;
}

/** Tickets from learning points: the new total, and how many tickets it gives (the rest carried). */
export function ticketsFrom(points: number, earned: number, perTicket: number): { readonly points: number; readonly tickets: number } {
  const total = points + Math.max(0, earned);
  const tickets = Math.floor(total / perTicket);
  return { points: total - tickets * perTicket, tickets };
}

export interface ProposalInput {
  readonly partner: string;
  readonly mains: readonly CollabMain[];
  /** The open save's fan-service setting (0–3): no outfit above it. */
  readonly fanService: number;
  /** The latest requests first (their guest and scene). */
  readonly recent: readonly { readonly guest: string; readonly scene: string }[];
  readonly seed: string;
}

/**
 * The cards for a ticket: different guests where there are enough, the rarity by its weights (an
 * SSR card draws a special scene, the others an ordinary one), an outfit up to the fan-service level
 * that fits the place, a pose that fits it and a composition the rarity allows.
 * @see docs/02_gdd.md §10.11
 */
export function collabProposals(input: ProposalInput, m: CollabMaterials): CollabProposal[] {
  const r = seededRandom(hashSeed(`collab:${input.seed}`));
  const rnd = () => r.next();
  const p = m.pairing;
  const me = input.mains.find((x) => x.key === input.partner);
  if (!me) return [];
  const recent = input.recent.slice(0, p.recent.requests);
  const recentGuests = new Set(recent.map((r) => r.guest));
  const recentScenes = new Set(recent.map((r) => r.scene));
  const others = [...input.mains].filter((x) => x.key !== me.key).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const settingOf = new Map(m.places.map((x) => [x.key, x.setting]));
  const out: CollabProposal[] = [];
  const used = new Set<string>();
  for (let i = 0; i < p.proposals && others.length > 0; i++) {
    const pool = others.filter((x) => !used.has(x.key));
    const from = pool.length > 0 ? pool : others;
    const guest = pick(from, (x) => guestWeight(collabRelations(me, x, m), recentGuests.has(x.key), m), rnd)!;
    used.add(guest.key);
    const rarity = pick(RARITY_ORDER, (r) => p.rarity[r], rnd)!;
    const scenes = m.scenes.filter((s) => (rarity === 'SSR') === (s.ssr === true));
    const scene = pick(scenes.length > 0 ? scenes : m.scenes, (s) => (recentScenes.has(s.key) ? p.recent.sceneFactor : 1), rnd)!;
    const setting = settingOf.get(scene.place) ?? '';
    const costumes = m.costumes.filter((c) => c.level <= input.fanService && c.settings.includes(setting));
    const costume = pick(costumes.length > 0 ? costumes : m.costumes.filter((c) => c.level === 0), () => 1, rnd)!;
    const poses = m.poses.filter((x) => !x.settings || x.settings.includes(setting));
    const pose = pick(poses.length > 0 ? poses : m.poses, () => 1, rnd)!;
    const framings = m.framings.filter((f) => RARITY_ORDER.indexOf(f.minRarity) <= RARITY_ORDER.indexOf(rarity));
    const framing = pick(framings, (f) => (f.minRarity === rarity ? 2 : 1), rnd)!;
    out.push({
      partner: me.key,
      guest: guest.key,
      relations: collabRelations(me, guest, m),
      rarity,
      scene: scene.key,
      place: scene.place,
      season: scene.season,
      costume: costume.key,
      pose: pose.key,
      framing: framing.key,
    });
  }
  return out;
}

/** A finished collab picture as today's pick sees it (T12-10). */
export interface CollabFinished {
  readonly requestId: number;
  readonly partner: string;
  readonly guest: string;
}

/** Today's picture and the line said with it. */
export interface CollabTodayPick {
  readonly requestId: number;
  /** The line's index among `lines`. */
  readonly line: number;
}

/**
 * Today's picture (T12-10): on a day the goal is met, one finished picture with today's partner in
 * it (either of the two), at random but the same all day (seeded by the date and the partner).
 * Null when she is in none.
 * @see docs/02 §10.11
 */
export function collabTodayPick(finished: readonly CollabFinished[], partner: string, localDate: string, lines: number): CollabTodayPick | null {
  const hers = finished.filter((f) => f.partner === partner || f.guest === partner).sort((a, b) => a.requestId - b.requestId);
  if (hers.length === 0) return null;
  const r = seededRandom(hashSeed(`collabToday:${localDate}:${partner}`));
  const pick = hers[Math.floor(r.next() * hers.length)]!;
  return { requestId: pick.requestId, line: Math.floor(r.next() * Math.max(1, lines)) };
}
