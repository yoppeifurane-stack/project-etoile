/**
 * The events' checks (docs/02 §11.5, §11.8, T6-09): references (characters, cast roles, flags,
 * events), a declining choice beside every intimate one, adult casts for fan service, and no event
 * that can never happen. (A decline is never penalised by construction: the effects have no
 * negative sizes.)
 * @see docs/02_gdd.md §11.8
 */
import type { CharacterDef } from './schemas/character.ts';
import type { EventDef, EventEffect } from './schemas/events.ts';

export interface EventIssue {
  readonly severity: 'error' | 'warning';
  readonly file: string;
  readonly where: string;
  readonly message: string;
}

const ADULT = 20;

/** @see docs/02 §11.8 */
/** The flags the game sets itself, not an event (ADR-011; the chapters' entries, T19-02). */
export const GAME_FLAGS = ['opening', 'first_talk', 'chapter_rival', 'chapter_playoff', 'chapter_bowl'] as const;

export function checkEvents(events: readonly { readonly pack: string; readonly event: EventDef }[], characters: readonly CharacterDef[]): EventIssue[] {
  const out: EventIssue[] = [];
  const chars = new Map(characters.map((c) => [c.id, c]));
  const byId = new Map<string, EventDef>();
  const fail = (pack: string, e: EventDef, where: string, message: string, severity: 'error' | 'warning' = 'error') =>
    out.push({ severity, file: `events/${pack}.json`, where: `${e.id}.${where}`, message });
  for (const { pack, event: e } of events) {
    if (byId.has(e.id)) fail(pack, e, 'id', 'the id is used by another event');
    byId.set(e.id, e);
  }
  // The flags some event sets: a flag no event sets can never be had.
  // `opening`: the flag a new game sets for the lead's opening event (ADR-011).
  const setFlags = new Set<string>(GAME_FLAGS);
  const effectsOf = (e: EventDef): EventEffect[] => [...e.effects, ...e.choices.flatMap((c) => c.effects)];
  for (const e of byId.values()) for (const x of effectsOf(e)) if (x.type === 'FLAG') setFlags.add(x.flag);
  for (const { pack, event: e } of events) {
    const roles = new Set(e.cast.map((c) => c.role));
    if (roles.size !== e.cast.length) fail(pack, e, 'cast', 'a cast role is used twice');
    const role = (r: string | undefined, where: string) => {
      if (r !== undefined && !roles.has(r)) fail(pack, e, where, `no cast role ${r}`);
    };
    for (const c of e.cast)
      if ('char' in c) {
        const ch = chars.get(c.char);
        if (!ch) fail(pack, e, 'cast', `unknown character ${c.char}`);
        else if (e.fanService >= 1 && ch.age < ADULT) fail(pack, e, 'cast', `${c.char} is under ${ADULT} (fan service)`);
      } else if (e.fanService >= 1 && c.where.unique !== true)
        // Generated players are adults too (drafted at 21 and over); the engine also keeps them out under 20.
        fail(pack, e, 'cast', 'fan service with a generated player: say unique: true or check the ages', 'warning');
    // T19-06 (T15-11, docs/02 §17.3): a talk's chapter open in the preseason alone waits a whole year when missed.
    if (e.kind === 'STORY' && e.trigger === 'TALK' && e.when.phases?.length === 1 && e.when.phases[0] === 'PRESEASON')
      fail(pack, e, 'when.phases', 'a story chapter in the preseason alone waits a year when missed: open it in the regular season too');
    if ((e.trigger === 'TALK' || e.trigger === 'OUTING') && !roles.has('A')) fail(pack, e, 'cast', 'a talk or an outing needs cast role A (the one the GM is with)');
    for (const s of [...e.scenes, ...e.choices.flatMap((c) => [...c.reply, ...(c.refusal ?? [])])])
      if (s.speaker !== 'GM' && s.speaker !== 'NARRATION') role(s.speaker, 'scenes.speaker');
    for (const x of effectsOf(e)) if (x.type !== 'FLAG' || x.role) role(x.role, 'effects.role');
    for (const r of Object.keys(e.requires.level)) role(r, 'requires.level');
    role(e.when.birthdayOf, 'when.birthdayOf');
    role(e.when.anniversaryOf, 'when.anniversaryOf');
    for (const r of Object.keys(e.requires.relation)) role(r, 'requires.relation');
    // T7-17: dating is romance 2 only, it starts with a choice she can be turned down on, and the
    // anniversaries and the lovers' events need it.
    const dating = effectsOf(e).filter((x) => x.type === 'DATING');
    const lovers = Object.values(e.requires.relation).includes('DATING');
    if ((dating.length > 0 || lovers || e.requires.dating) && e.romance < 2) fail(pack, e, 'romance', 'dating needs romance 2');
    if (e.effects.some((x) => x.type === 'DATING')) fail(pack, e, 'effects', 'dating starts with a choice, never by itself');
    if (e.choices.some((c) => c.effects.some((x) => x.type === 'DATING')) && !e.choices.some((c) => c.decline)) fail(pack, e, 'choices', 'a confession needs a declining choice beside it');
    if (e.choices.some((c) => c.decline && c.effects.some((x) => x.type === 'DATING'))) fail(pack, e, 'choices', 'a declining choice cannot start dating');
    for (const x of dating) if (x.type === 'DATING' && e.requires.relation[x.role] !== 'NOT_DATING') fail(pack, e, 'requires.relation', `a confession needs ${x.role}: NOT_DATING`);
    if (e.when.anniversaryOf && e.requires.relation[e.when.anniversaryOf] !== 'DATING') fail(pack, e, 'requires.relation', 'an anniversary needs DATING');
    if (e.requires.dating === 'TAKEN' && dating.length > 0) fail(pack, e, 'requires.dating', 'the friendship version cannot start dating');
    // ADR-029 (docs/02 §11.5): living together is romance 2 only, with the GM's partner; it starts
    // with her invitation beside a choice that declines, and the living events need DATING too.
    const living = effectsOf(e).filter((x) => x.type === 'LIVING_START');
    const lives = Object.entries(e.requires.living);
    for (const r of Object.keys(e.requires.living)) role(r, 'requires.living');
    role(e.requires.solePartner, 'requires.solePartner');
    if ((living.length > 0 || lives.some(([, v]) => v === 'LIVING')) && e.romance < 2) fail(pack, e, 'romance', 'living together needs romance 2');
    for (const [r, v] of lives) if (v === 'LIVING' && e.requires.relation[r] !== 'DATING') fail(pack, e, 'requires.relation', `a living event needs ${r}: DATING`);
    if (e.effects.some((x) => x.type === 'LIVING_START')) fail(pack, e, 'effects', 'living together starts with a choice, never by itself');
    if (e.choices.some((c) => c.effects.some((x) => x.type === 'LIVING_START')) && !e.choices.some((c) => c.decline)) fail(pack, e, 'choices', 'an invitation to live together needs a declining choice beside it');
    if (e.choices.some((c) => c.decline && c.effects.some((x) => x.type === 'LIVING_START'))) fail(pack, e, 'choices', 'a declining choice cannot start living together');
    for (const x of living)
      if (x.type === 'LIVING_START' && (e.requires.relation[x.role] !== 'DATING' || e.requires.living[x.role] !== 'NOT_LIVING' || e.requires.solePartner !== x.role))
        fail(pack, e, 'requires', `an invitation to live together needs ${x.role}: DATING, NOT_LIVING and solePartner ${x.role}`);
    if (e.maxTimes !== undefined && !e.repeatable) fail(pack, e, 'maxTimes', 'maxTimes is for a repeatable event');
    if (e.art && e.romance < 2 && e.fanService < 2) fail(pack, e, 'art', 'an event picture is for a key romance or fan-service scene', 'warning');
    // docs/02 §11.5: an intimate choice always sits beside one that declines.
    if (e.choices.some((c) => c.intimate) && !e.choices.some((c) => c.decline)) fail(pack, e, 'choices', 'an intimate choice needs a declining one beside it');
    for (const c of e.choices) {
      if (c.acceptLevel !== undefined && !c.refusal) fail(pack, e, `choices.${c.id}`, 'acceptLevel needs the refusal she says');
    }
    if (new Set(e.choices.map((c) => c.id)).size !== e.choices.length) fail(pack, e, 'choices', 'two choices share an id');
    // T15-04: a LEARNING event is a message from role A (a main, no scenes or choices), with one reply that fits.
    if ((e.trigger === 'LEARNING') !== (e.message !== undefined)) fail(pack, e, 'message', 'a message goes with trigger LEARNING, and LEARNING with a message');
    if (e.trigger !== 'LEARNING' && e.scenes.length === 0) fail(pack, e, 'scenes', 'an event needs at least one line');
    if (e.trigger === 'LEARNING') {
      if (e.scenes.length > 0 || e.choices.length > 0) fail(pack, e, 'scenes', 'a message has no scenes or choices');
      if (!roles.has('A')) fail(pack, e, 'cast', 'a message needs cast role A (the sender)');
      if (e.kind !== 'MESSAGE') fail(pack, e, 'kind', 'a LEARNING event is a MESSAGE');
      if (e.message && e.message.replies.filter((r) => r.right).length !== 1) fail(pack, e, 'message.replies', 'exactly one reply fits');
      if (e.effects.some((x) => x.type !== 'FLAG')) fail(pack, e, 'effects', 'a message sets flags only (the reply gives the affinity)');
    }
    if (e.kind === 'MESSAGE' && e.trigger !== 'LEARNING') fail(pack, e, 'kind', 'a MESSAGE comes with trigger LEARNING');
    if (e.kind === 'FANSERVICE' && e.fanService === 0) fail(pack, e, 'fanService', 'a FANSERVICE event needs fan service 1 or more');
    if (e.repeatable && e.kind === 'STORY') fail(pack, e, 'repeatable', 'a story chapter happens once');
    // Reachability.
    for (const f of e.requires.flags) if (!setFlags.has(f)) fail(pack, e, 'requires.flags', `no event sets the flag ${f}`);
    for (const a of e.requires.after) {
      if (!byId.has(a)) fail(pack, e, 'requires.after', `unknown event ${a}`);
      if (a === e.id) fail(pack, e, 'requires.after', 'needs itself');
    }
    if (e.requires.flags.some((f) => e.requires.notFlags.includes(f))) fail(pack, e, 'requires', 'needs a flag and its absence');
    if (e.when.months && e.when.phases) {
      // The months of each phase (docs/02 §16.1): an event whose months and phases never meet cannot happen.
      const months: Record<string, readonly number[]> = { OFFSEASON: [2, 3, 4, 5, 6, 7], PRESEASON: [7, 8, 9], REGULAR: [9, 10, 11, 12, 1], PLAYOFF: [1, 2] };
      if (!e.when.phases.some((p) => e.when.months!.some((m) => months[p]!.includes(m)))) fail(pack, e, 'when', 'its months and phases never meet');
    }
  }
  // A chain of `after` that loops never starts.
  const state = new Map<string, 1 | 2>();
  const loops = new Set<string>();
  const visit = (id: string, path: string[]): void => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      for (const x of path.slice(path.indexOf(id))) loops.add(x);
      return;
    }
    state.set(id, 1);
    for (const a of byId.get(id)?.requires.after ?? []) visit(a, [...path, id]);
    state.set(id, 2);
  };
  for (const id of [...byId.keys()].sort()) visit(id, []);
  for (const { pack, event: e } of events) if (loops.has(e.id)) fail(pack, e, 'requires.after', 'the events it needs loop back to it');
  out.push(...duplicateLines(events));
  return out;
}

/** The shortest sentence the duplicate check looks at, in characters once the punctuation is gone. */
export const DUPLICATE_MIN_CHARS = 12;

const sentencesOf = (text: string) =>
  text
    .split(/(?<=[。！？!?])/)
    .map((x) => x.replace(/[…・、。！？!?「」『』\s—―ー〜~]/g, ''))
    .filter((x) => x.length >= DUPLICATE_MIN_CHARS);

/**
 * The same sentence in two events said by different speakers (T22-06, docs/02 §17.9): a warning,
 * so that a line written for one of them is not copied into another's mouth. The narration is left
 * out (a place's opening line may repeat), and so is a character's own phrase in her events and an
 * event's variant (`…f`, the same scene for a lower affinity).
 * @see docs/02_gdd.md §17.9
 */
export function duplicateLines(events: readonly { readonly pack: string; readonly event: EventDef }[]): EventIssue[] {
  const seen = new Map<string, { pack: string; id: string; base: string; who: string }[]>();
  for (const { pack, event: e } of [...events].sort((a, b) => (a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0))) {
    const cast = new Map(e.cast.map((c) => [c.role, 'char' in c ? c.char : `?${e.id}:${c.role}`]));
    for (const line of e.scenes) {
      if (line.speaker === 'NARRATION') continue;
      const who = line.speaker === 'GM' ? 'GM' : (cast.get(line.speaker) ?? line.speaker);
      for (const s of sentencesOf(line.textJa)) {
        const list = seen.get(s) ?? [];
        list.push({ pack, id: e.id, base: e.id.replace(/f$/, ''), who });
        seen.set(s, list);
      }
    }
  }
  const out: EventIssue[] = [];
  for (const [s, list] of seen) {
    if (new Set(list.map((x) => x.base)).size < 2 || new Set(list.map((x) => x.who)).size < 2) continue;
    const first = list[0]!;
    for (const x of list.slice(1))
      if (x.base !== first.base && x.who !== first.who)
        out.push({ severity: 'warning', file: `events/${x.pack}.json`, where: x.id, message: `the sentence 「${s}」 is also in ${first.id} (said by another)` });
  }
  return out;
}