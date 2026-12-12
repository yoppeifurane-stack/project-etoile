/**
 * The event engine (docs/02 §11.4, §11.5, §11.8, T6-09): which events can happen now, who plays
 * them, the draw (its own stream, never the match's or the commentary's), the character's own
 * refusal and the effects. Pure; the worker reads and writes the save.
 * @see docs/02_gdd.md §11.8
 */
import { hash64 } from '@etoile/engine';
import type { EventChoice, EventDef, EventEffect, Relationship } from '@etoile/content';
import { dayNumber, weekday as weekdayOf, type DayKind, type DaySlot } from '../week/days.ts';

export type EventTrigger = EventDef['trigger'];

/** Someone who can be cast: the user's club's players, and the rivals (`home: false`). */
export interface EventPerson {
  readonly playerId: string;
  /** The unique character's id. */
  readonly char?: string;
  readonly position: string;
  readonly personality: string;
  readonly age: number;
  /** Affinity level with the GM (1–5). */
  readonly level: number;
  /** 'MM-DD' (unique characters). */
  readonly birthday?: string;
  readonly home: boolean;
  /** The day she and the GM started dating ('YYYY-MM-DD'; T7-17), if they do. */
  readonly dating?: string;
  /** The day she and the GM started living together ('YYYY-MM-DD'; ADR-029), if they do. */
  readonly living?: string;
}

export interface EventContext {
  readonly seed: bigint;
  readonly date: string;
  readonly slot: DaySlot;
  readonly dayKind: DayKind;
  readonly phase: 'OFFSEASON' | 'PRESEASON' | 'REGULAR' | 'PLAYOFF';
  readonly location: string;
  readonly weather: string;
  readonly trigger: EventTrigger;
  /** The playoff round the user's club plays in this turn (T7-23), if any. */
  readonly playoffRound?: 'WILD_CARD' | 'DIVISIONAL' | 'CONFERENCE' | 'BOWL';
  /** The result of the user's most recent match (none before the first). */
  readonly result?: 'W' | 'L' | 'T';
  /** The one the GM talks with or takes out (TALK, OUTING), or a message's sender (LEARNING): cast role A. */
  readonly partner?: string;
  /** Tells apart several draws of one slot (LEARNING: the message's number, T15-04). */
  readonly draw?: number;
  readonly settings: {
    readonly fanService: number;
    readonly romance: number;
    /** Whom the GM may date at once (T7-17); several when absent. */
    readonly partners?: 'ONE' | 'MANY';
  };
  /** A short talk without topics (T19-04, docs/02 §17.2): no story or route chapter starts in it. */
  readonly short?: boolean;
  /** The character layer shown at its least (docs/02 §14.1): only `relationship.minimalKinds` happen. */
  readonly minimal?: boolean;
  readonly people: readonly EventPerson[];
  /** `GLOBAL:<flag>` and `<playerId>:<flag>`. */
  readonly flags: ReadonlySet<string>;
  /** Events already read: how often and the last day. */
  readonly seen: ReadonlyMap<string, { readonly count: number; readonly last: string }>;
}

export interface EventPick {
  readonly event: EventDef;
  /** Cast role → player id. */
  readonly cast: Readonly<Record<string, string>>;
}

const unit = (seed: bigint, ...parts: readonly (string | number)[]) => Number(hash64(seed, 'event', ...parts) % 1000000n) / 1000000;
const ADULT = 20;

/** Whether the day, the settings and what was read let the event happen (before the cast). */
export function eventOpen(e: EventDef, ctx: EventContext): boolean {
  if (e.trigger !== ctx.trigger) return false;
  if (e.fanService > ctx.settings.fanService || e.romance > ctx.settings.romance) return false;
  const w = e.when;
  const month = Number(ctx.date.slice(5, 7));
  const weekday = weekdayOf(ctx.date);
  if (w.phases && !w.phases.includes(ctx.phase)) return false;
  if (w.dayKinds && !w.dayKinds.includes(ctx.dayKind)) return false;
  if (w.slots && !w.slots.includes(ctx.slot)) return false;
  if (w.months && !w.months.includes(month)) return false;
  if (w.weekdays && !w.weekdays.includes(weekday)) return false;
  if (w.locations && !w.locations.includes(ctx.location as (typeof w.locations)[number])) return false;
  if (w.weather && !w.weather.includes(ctx.weather as (typeof w.weather)[number])) return false;
  if (w.playoffRound && (ctx.playoffRound === undefined || !w.playoffRound.includes(ctx.playoffRound))) return false;
  if (w.result && (ctx.result === undefined || !w.result.includes(ctx.result))) return false;
  const seen = ctx.seen.get(e.id);
  if (seen && !e.repeatable) return false;
  if (seen && e.cooldownDays > 0 && dayNumber(ctx.date) - dayNumber(seen.last) < e.cooldownDays) return false;
  if (seen && e.maxTimes !== undefined && seen.count >= e.maxTimes) return false;
  if (e.requires.after.some((a) => !ctx.seen.has(a))) return false;
  if (e.requires.notFlags.some((f) => ctx.flags.has(`GLOBAL:${f}`))) return false;
  if (e.requires.dating) {
    // T7-17: a confession only when the GM may start dating someone new; its friendship version
    // only when one partner is allowed and the GM already dates someone. ADR-029: while the GM lives
    // with a partner, the friendship version whatever the setting.
    const taken =
      ctx.people.some((p) => p.home && p.living !== undefined) ||
      (ctx.settings.partners === 'ONE' && ctx.people.some((p) => p.home && p.dating !== undefined));
    if ((e.requires.dating === 'TAKEN') !== taken) return false;
  }
  return true;
}

/**
 * Who plays the event, or undefined when nobody fits: role A is the partner of a talk or an
 * outing; a fixed character must be on the user's club (a rival, anywhere); the others are drawn
 * from the user's club. Fan service casts adults only.
 */
export function eventCast(e: EventDef, ctx: EventContext): Record<string, string> | undefined {
  const cast: Record<string, string> = {};
  const used = new Set<string>();
  for (const c of [...e.cast].sort((a, b) => (a.role < b.role ? -1 : 1))) {
    let pool: EventPerson[];
    if ('char' in c) pool = ctx.people.filter((p) => p.char === c.char && (p.home || e.kind === 'RIVAL'));
    else
      pool = ctx.people.filter(
        (p) =>
          p.home &&
          (!c.where.positions || c.where.positions.includes(p.position as never)) &&
          (!c.where.personalities || c.where.personalities.includes(p.personality as never)) &&
          (c.where.unique === undefined || c.where.unique === (p.char !== undefined)) &&
          (c.where.minLevel === undefined || p.level >= c.where.minLevel),
      );
    pool = pool.filter((p) => !used.has(p.playerId) && (e.fanService === 0 || p.age >= ADULT));
    const need = e.requires.level[c.role];
    if (need !== undefined) pool = pool.filter((p) => p.level >= need);
    if (c.role === 'A' && (e.trigger === 'TALK' || e.trigger === 'OUTING' || e.trigger === 'LEARNING')) pool = pool.filter((p) => p.playerId === ctx.partner);
    if (e.when.birthdayOf === c.role) pool = pool.filter((p) => p.birthday === ctx.date.slice(5));
    if (pool.length === 0) return undefined;
    if ('where' in c && c.where.closest) {
      // T7-23: the partner first, then the highest affinity level, before the relation is checked:
      // a seasonal event goes to the partner, never to another one while the GM dates.
      if (pool.some((p) => p.dating !== undefined)) pool = pool.filter((p) => p.dating !== undefined);
      const top = Math.max(...pool.map((p) => p.level));
      pool = pool.filter((p) => p.level === top);
    }
    const rel = e.requires.relation[c.role];
    if (rel) pool = pool.filter((p) => (p.dating !== undefined) === (rel === 'DATING'));
    // Living together (ADR-029): with her or not, and her as the GM's only partner.
    const living = e.requires.living[c.role];
    if (living) pool = pool.filter((p) => (p.living !== undefined) === (living === 'LIVING'));
    if (e.requires.solePartner === c.role)
      pool = pool.filter((p) => p.dating !== undefined && !ctx.people.some((q) => q.home && q.dating !== undefined && q.playerId !== p.playerId));
    // A yearly anniversary (T7-17): the same day, a year or more later.
    if (e.when.anniversaryOf === c.role) pool = pool.filter((p) => p.dating !== undefined && p.dating.slice(5) === ctx.date.slice(5) && p.dating < ctx.date);
    if (pool.length === 0) return undefined;
    pool.sort((a, b) => (a.playerId < b.playerId ? -1 : 1));
    const p = pool[Math.min(pool.length - 1, Math.floor(unit(ctx.seed, 'cast', e.id, ctx.date, ctx.slot, c.role) * pool.length))]!;
    cast[c.role] = p.playerId;
    used.add(p.playerId);
  }
  // A required flag: the save's, or one of the cast's.
  for (const f of e.requires.flags)
    if (!ctx.flags.has(`GLOBAL:${f}`) && !Object.values(cast).some((id) => ctx.flags.has(`${id}:${f}`))) return undefined;
  return cast;
}

/**
 * The event of a slot, or undefined. A talk, an outing or a session finds one with
 * `actionEventChance`; a slot starts one on its own with `autoChance`. The draw is weighted, among
 * the events that can happen with a cast, on the event stream.
 * @see docs/02 §11.8
 */
export function pickEvent(events: readonly EventDef[], ctx: EventContext, rel: Relationship): EventPick | undefined {
  // A message (T15-04) is rolled by the learning session itself: one always comes when it may.
  const chance =
    ctx.trigger === 'LEARNING'
      ? 1
      : ctx.trigger !== 'AUTO'
      ? rel.actionEventChance
      : ctx.dayKind === 'GAME' && ctx.slot === 'NIGHT'
        ? rel.autoChance.gameNight
        : ctx.phase === 'REGULAR' || ctx.phase === 'PLAYOFF'
          ? rel.autoChance.season
          : rel.autoChance.offseason;
  if (unit(ctx.seed, 'happens', ctx.trigger, ctx.date, ctx.slot) >= chance) return undefined;
  const open: EventPick[] = [];
  for (const e of [...events].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (ctx.minimal && !rel.minimalKinds.includes(e.kind)) continue;
    // The short talk (T19-04): the chapters come from talks on a topic and outings.
    if (ctx.short && (e.kind === 'STORY' || e.romance >= 1)) continue;
    if (!eventOpen(e, ctx)) continue;
    const cast = eventCast(e, ctx);
    if (cast) open.push({ event: e, cast });
  }
  const total = open.reduce((s, x) => s + x.event.weight, 0);
  if (total <= 0) return undefined;
  let u = (ctx.draw === undefined ? unit(ctx.seed, 'which', ctx.trigger, ctx.date, ctx.slot) : unit(ctx.seed, 'which', ctx.trigger, ctx.date, ctx.slot, ctx.draw)) * total;
  for (const x of open) {
    if (u < x.event.weight) return x;
    u -= x.event.weight;
  }
  return open.at(-1);
}

/**
 * Whether a talk with this partner could start one of her story chapters now (the stage's draw
 * favours her, `storyStageWeight`; T7-16).
 * @see docs/02 §11.8
 */
export function storyReady(events: readonly EventDef[], ctx: EventContext, partner: string): boolean {
  const c: EventContext = { ...ctx, trigger: 'TALK', partner };
  return events.some((e) => e.kind === 'STORY' && e.trigger === 'TALK' && eventOpen(e, c) && eventCast(e, c) !== undefined);
}

/**
 * The story chapters each main character has seen (T19-06): her STORY events in `seen`, by the
 * character of the chapter's cast A.
 * @see docs/02 §17.3
 */
export function storyChaptersSeen(events: readonly EventDef[], seen: { has(id: string): boolean }): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of events) {
    if (e.kind !== 'STORY') continue;
    const a = e.cast.find((c) => c.role === 'A');
    const who = a && 'char' in a ? a.char : undefined;
    if (who && seen.has(e.id)) out.set(who, (out.get(who) ?? 0) + 1);
  }
  return out;
}

/**
 * A main's stage weight for being behind in her story (T19-06, T15-11): 1 + `perChapter` × the
 * chapters she has seen fewer than the cast's mean (none when she is at or over it).
 * @see docs/02 §17.3
 */
export function storyBehindWeight(seen: ReadonlyMap<string, number>, cast: readonly string[], who: string, perChapter: number): number {
  if (cast.length === 0 || perChapter <= 0) return 1;
  const mean = cast.reduce((s, c) => s + (seen.get(c) ?? 0), 0) / cast.length;
  return 1 + perChapter * Math.max(0, mean - (seen.get(who) ?? 0));
}

/** The affinity level of some points (Lv1 from 0, then `levels`). @see docs/02 §11.4 */
export function affinityLevel(points: number, rel: Relationship): number {
  return 1 + rel.levels.filter((x) => points >= x).length;
}

/** Whether the character says no to a choice herself (her level is under its `acceptLevel`). §11.5 */
export function refuses(choice: EventChoice, partnerLevel: number): boolean {
  return choice.acceptLevel !== undefined && partnerLevel < choice.acceptLevel;
}

export interface EventDeltas {
  /** Player id → affinity points. */
  readonly affinity: ReadonlyMap<string, number>;
  /** Player id (or 'TEAM') → morale points. */
  readonly morale: ReadonlyMap<string, number>;
  /** `GLOBAL:<flag>` or `<playerId>:<flag>`. */
  readonly flags: readonly string[];
  /** Player id → knack levels (docs/02 §11.10). */
  readonly knacks: ReadonlyMap<string, number>;
  /** `<playerId>:<outfit>`: event outfits given (docs/02 §11.3). */
  readonly costumes: readonly string[];
  /** Player ids who start dating the GM (T7-17). */
  readonly dating: readonly string[];
  /** Player ids who start living with the GM (ADR-029). */
  readonly living: readonly string[];
}

/** What a list of effects does, with the cast in place and the amounts of `relationship.json`. */
export function eventDeltas(effects: readonly EventEffect[], cast: Readonly<Record<string, string>>, rel: Relationship): EventDeltas {
  const affinity = new Map<string, number>();
  const morale = new Map<string, number>();
  const flags: string[] = [];
  const knacks = new Map<string, number>();
  const costumes: string[] = [];
  const dating: string[] = [];
  const living: string[] = [];
  for (const x of effects) {
    if (x.type === 'AFFINITY') {
      const id = cast[x.role]!;
      affinity.set(id, (affinity.get(id) ?? 0) + rel.affinity[x.size]);
    } else if (x.type === 'MORALE') {
      const id = x.role ? cast[x.role]! : 'TEAM';
      morale.set(id, (morale.get(id) ?? 0) + rel.morale[x.size]);
    } else if (x.type === 'KNACK') {
      const id = cast[x.role]!;
      knacks.set(id, (knacks.get(id) ?? 0) + x.levels);
    } else if (x.type === 'COSTUME') costumes.push(`${cast[x.role]!}:${x.outfit}`);
    else if (x.type === 'DATING') dating.push(cast[x.role]!);
    else if (x.type === 'LIVING_START') living.push(cast[x.role]!);
    else flags.push(`${x.role ? cast[x.role]! : 'GLOBAL'}:${x.flag}`);
  }
  return { affinity, morale, flags, knacks, costumes, dating, living };
}

/** One size down (a letter's effects, T15-03): L→M→S→none. */
const SMALLER = { L: 'M', M: 'S', S: undefined } as const;

/**
 * The effects of a scene read from a letter (T15-03, docs/02 §10.12 の2): one step smaller —
 * affinity L→M→S→none, morale halved (the deltas' `moraleFactor`), a knack's levels halved and
 * rounded down; flags, outfits, dating and living together stay as they are (the story goes on).
 * @see docs/02_gdd.md §10.12 の2
 */
export function letterDeltas(effects: readonly EventEffect[], cast: Readonly<Record<string, string>>, rel: Relationship): EventDeltas {
  const smaller: EventEffect[] = [];
  for (const x of effects) {
    if (x.type === 'AFFINITY') {
      const size = SMALLER[x.size];
      if (size) smaller.push({ ...x, size });
    } else if (x.type === 'KNACK') {
      const levels = Math.floor(x.levels / 2);
      if (levels > 0) smaller.push({ ...x, levels });
    } else smaller.push(x);
  }
  const d = eventDeltas(smaller, cast, rel);
  const morale = new Map<string, number>();
  for (const [id, pts] of d.morale) {
    const v = Math.floor(pts * rel.letters.moraleFactor);
    if (v !== 0) morale.set(id, v);
  }
  return { ...d, morale };
}

/** One size up (a topic of a genre she likes, T15-08): S→M→L, L stays. */
const LARGER = { S: 'M', M: 'L', L: 'L' } as const;

/**
 * A talk or an outing on a topic of a genre she likes (T15-08, docs/02 §10.12 の6): the affinity
 * effects of `role` one size larger (S→M→L, L stays); the rest as they are.
 */
export function likedEffects(effects: readonly EventEffect[], role: string): EventEffect[] {
  return effects.map((x) => (x.type === 'AFFINITY' && x.role === role ? { ...x, size: LARGER[x.size] } : x));
}

/** Affinity points one size up (a plain talk on a liked topic): the next size's points; L's stay. */
export function largerPoints(points: number, rel: Relationship): number {
  const sizes = [rel.affinity.S, rel.affinity.M, rel.affinity.L];
  return sizes.find((v) => v > points) ?? points;
}
