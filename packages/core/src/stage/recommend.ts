/**
 * Today's recommendation (T18-03, docs/02 §17.1, docs/06 §3.3): the assistant GM's one suggestion
 * for the home's primary button. The candidates in their order — ① today's event, a promise, an
 * invitation, the press conference ② the game's day (watch) or the day before (the game plan)
 * ③ a talk or an outing with a main close to her next affinity level ④ study when the topics are
 * short and cards are left ⑤ rest when the squad is tired ⑥ the next stop — and the first that
 * applies is returned. Pure: the same state gives the same recommendation.
 * @see docs/02_gdd.md §17.1
 */

/** What the home can recommend. */
export const RECOMMEND_KINDS = ['EVENT', 'PROMISE', 'INVITE', 'PRESS', 'WATCH', 'GAME_PREP', 'TALK', 'OUTING', 'STUDY', 'REST', 'NEXT'] as const;
export type RecommendKind = (typeof RECOMMEND_KINDS)[number];

/** The actions a tile or the recommendation previews. */
export type PreviewAction = 'TALK' | 'OUTING' | 'VENUE' | 'COACHING';
/** The affinity's size as the choices' marks say it (T12-15): small, medium, large. */
export type AffinitySize = 'S' | 'M' | 'L';

/** What an action costs and brings (shown before it is pressed). */
export interface ActionPreview {
  /** The topics it uses (0 without the topics' gate). */
  readonly topics: number;
  /** The affinity it is expected to bring, by size. */
  readonly affinity?: AffinitySize;
  /** It works on a knack (the coaching). */
  readonly knack?: true;
  /** A short talk without topics (T19-04): today's left and the day's number. */
  readonly short?: { readonly left: number; readonly perDay: number };
}

/** The numbers the previews and the recommendation read (content/relationship.json, content/dates.json). */
export interface RecommendConfig {
  /** The affinity points each level starts at (Lv2, Lv3, …). */
  readonly levels: readonly number[];
  readonly affinity: Readonly<Record<AffinitySize, number>>;
  readonly topicCosts: Readonly<Record<PreviewAction, number>>;
  readonly talkBase: number;
  /** A short talk's affinity as a part of a talk's (T19-04, `shortTalk.affinityFactor`). */
  readonly shortTalkFactor: number;
  readonly coachingBase: number;
  /** An outing's affinity on a good spot (dates.json `affinity.GOOD`). */
  readonly outing: AffinitySize;
  readonly nearLevelUp: number;
  readonly restFatigue: number;
}

/** Someone the GM could talk with or take out. */
export interface RecommendPartner {
  readonly playerId: string;
  readonly name: string;
  /** Her affinity points and level. */
  readonly points: number;
  readonly level: number;
  /** A main character (the recommendation is about the mains). */
  readonly main: boolean;
  /** She cannot go out today. */
  readonly away?: boolean;
}

/** The state the recommendation reads (all plain values). */
export interface RecommendState {
  /** An action slot now (talk, outing, coaching, rest). */
  readonly actionSlot: boolean;
  /** An event waiting on the stage. */
  readonly event?: boolean;
  /** A promise kept now (with whom). */
  readonly promise?: { readonly id: number; readonly playerId: string; readonly name: string };
  /** A main who invites the GM to an intimate spot. */
  readonly invite?: { readonly venue: string; readonly playerId: string; readonly name: string };
  /** The press conference waits. */
  readonly press?: boolean;
  /** The user's game: days to it (0 = today), and whether today's can be watched. */
  readonly game?: { readonly days: number; readonly watchable: boolean };
  /** Who stands on the stage (a talk is with her). */
  readonly stage?: RecommendPartner;
  /** Whom the GM can take out. */
  readonly partners: readonly RecommendPartner[];
  /** The topics held and today's cards left; absent without learning.db (actions need no topics). */
  readonly topics?: { readonly held: number; readonly cardsLeft: number };
  /** Today's short talks without topics (T19-04): left and the day's number. */
  readonly shortTalk?: { readonly left: number; readonly perDay: number };
  /** The squad's mean fatigue (0–100). */
  readonly fatigue?: number;
  /** The character layer at its least: no talk or outing is recommended. */
  readonly minimal?: boolean;
  /** The first hour's step (T22-05), while the guide runs; absent once done or skipped. */
  readonly firstHour?: FirstHourStep;
}

/**
 * The first hour from a new game (T22-05, ADR-025, docs/02 §17.7): the prologue (the empty
 * clubhouse), the first talk, the first study (the 3-minute course), the first outing, the first
 * game (the first preseason game).
 */
export const FIRST_HOUR_STEPS = ['PROLOGUE', 'TALK', 'STUDY', 'OUTING', 'GAME'] as const;
export type FirstHourStep = (typeof FIRST_HOUR_STEPS)[number];

/** What the save (and learning.db) tells of the first hour. `studied` absent: no learning.db (no study step). */
export interface FirstHourFacts {
  readonly opening: boolean;
  readonly talked: boolean;
  readonly studied?: boolean;
  readonly outing: boolean;
}

/**
 * The step the guide is at, from the facts alone (a save made midway goes on from where it was).
 * @see docs/02_gdd.md §17.7
 */
export function firstHourStep(f: FirstHourFacts): FirstHourStep {
  if (!f.opening) return 'PROLOGUE';
  if (!f.talked) return 'TALK';
  if (f.studied === false) return 'STUDY';
  if (!f.outing) return 'OUTING';
  return 'GAME';
}

/** The recommendation: what to do, with whom, its preview, and the reason's key (ja.json). */
export interface Recommendation {
  readonly kind: RecommendKind;
  readonly partner?: { readonly playerId: string; readonly name: string };
  readonly preview: ActionPreview;
  /** The reason's key under `home.rec.why.` (the assistant GM's short reason). */
  readonly reason: string;
  /** The promise or the invitation's spot, when one is recommended. */
  readonly promise?: number;
  readonly venue?: string;
}

/** The size of an affinity amount, as the choices' marks (the largest size at or under it). */
export function affinitySize(points: number, sizes: Readonly<Record<AffinitySize, number>>): AffinitySize {
  return points >= sizes.L ? 'L' : points >= sizes.M ? 'M' : 'S';
}

/**
 * What an action costs and brings: its topics (the same `topicCosts` the action spends) and its
 * affinity's size (a talk's `talkBase`, an outing's good spot) or the knack (the coaching).
 * @see docs/06 §3.3 (きまり3: 予告)
 */
export function actionPreview(action: PreviewAction, cfg: RecommendConfig, gated: boolean, short?: { readonly left: number; readonly perDay: number }): ActionPreview {
  const topics = gated ? cfg.topicCosts[action] : 0;
  if (action === 'TALK' && short) return { topics: 0, affinity: affinitySize(Math.max(1, Math.floor(cfg.talkBase * cfg.shortTalkFactor)), cfg.affinity), short };
  if (action === 'TALK') return { topics, affinity: affinitySize(cfg.talkBase, cfg.affinity) };
  if (action === 'OUTING') return { topics, affinity: cfg.outing };
  if (action === 'COACHING') return { topics, knack: true };
  return { topics, affinity: 'L' };
}

/**
 * Whether a talk now is the short one (T19-04, docs/02 §17.2): the topics are short for a talk on
 * a topic and today's short talk is left. A talk on a topic comes first while the topics are held.
 * The home's preview and the action ask the same.
 * @see docs/02_gdd.md §17.2
 */
export function talkIsShort(held: number | undefined, cfg: Pick<RecommendConfig, 'topicCosts'>, short: { readonly left: number } | undefined): boolean {
  return held !== undefined && held < cfg.topicCosts.TALK && (short?.left ?? 0) > 0;
}

/**
 * A talk's preview now: the short one's when it would be short, else a talk on a topic.
 * @see docs/06 §3.3 (きまり3: 予告), docs/02 §17.2
 */
export function talkPreview(cfg: RecommendConfig, held: number | undefined, short: { readonly left: number; readonly perDay: number } | undefined): ActionPreview {
  return actionPreview('TALK', cfg, held !== undefined, talkIsShort(held, cfg, short) ? short : undefined);
}

/** Points to her next level (Infinity at the last). */
export function affinityToNext(p: Pick<RecommendPartner, 'points' | 'level'>, levels: readonly number[]): number {
  const next = levels[p.level - 1];
  return next === undefined ? Number.POSITIVE_INFINITY : Math.max(0, next - p.points);
}

/**
 * Today's recommendation: the first candidate that applies, in the order of docs/02 §17.1.
 * @see docs/02_gdd.md §17.1
 */
export function todayRecommendation(s: RecommendState, cfg: RecommendConfig): Recommendation {
  const none: ActionPreview = { topics: 0 };
  const gated = s.topics !== undefined;
  const can = (a: PreviewAction) => !gated || s.topics!.held >= cfg.topicCosts[a];
  // ① Today's event, a promise, an invitation, the press conference.
  if (s.event) return { kind: 'EVENT', preview: none, reason: 'EVENT' };
  if (s.actionSlot && s.promise) return { kind: 'PROMISE', partner: { playerId: s.promise.playerId, name: s.promise.name }, preview: none, reason: 'PROMISE', promise: s.promise.id };
  if (s.actionSlot && s.invite && can('VENUE'))
    return { kind: 'INVITE', partner: { playerId: s.invite.playerId, name: s.invite.name }, preview: actionPreview('VENUE', cfg, gated), reason: 'INVITE', venue: s.invite.venue };
  if (s.press) return { kind: 'PRESS', preview: none, reason: 'PRESS' };
  // ② The game's day and the day before.
  if (s.game?.days === 0 && s.game.watchable) return { kind: 'WATCH', preview: none, reason: 'WATCH' };
  if (s.game?.days === 1) return { kind: 'GAME_PREP', preview: none, reason: 'GAME_PREP' };
  // The first hour (T22-05): its step leads; nothing else is recommended until it is done.
  if (s.firstHour) {
    const study = gated && s.topics!.cardsLeft > 0;
    const next: Recommendation = { kind: 'NEXT', preview: none, reason: 'FIRST_NEXT' };
    switch (s.firstHour) {
      case 'TALK':
        if (s.actionSlot && s.stage && (can('TALK') || talkIsShort(s.topics?.held, cfg, s.shortTalk)))
          return { kind: 'TALK', partner: { playerId: s.stage.playerId, name: s.stage.name }, preview: talkPreview(cfg, s.topics?.held, s.shortTalk), reason: 'FIRST_TALK' };
        return study ? { kind: 'STUDY', preview: none, reason: 'FIRST_STUDY' } : next;
      case 'STUDY':
        if (study) return { kind: 'STUDY', preview: none, reason: 'FIRST_STUDY' };
        break;
      case 'OUTING': {
        const with_ = [...s.partners]
          .filter((p) => p.main && !p.away)
          .sort((a, b) => b.points - a.points || (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0))[0];
        if (s.actionSlot && with_ && can('OUTING')) return { kind: 'OUTING', partner: { playerId: with_.playerId, name: with_.name }, preview: actionPreview('OUTING', cfg, gated), reason: 'FIRST_OUTING' };
        if (with_ && !can('OUTING') && study) return { kind: 'STUDY', preview: none, reason: 'FIRST_STUDY_OUTING' };
        return next;
      }
      case 'GAME':
        return { kind: 'NEXT', preview: none, reason: 'FIRST_GAME' };
      case 'PROLOGUE':
        return next;
    }
  }
  // ③ A main close to her next level: a talk with her on the stage, else an outing.
  if (s.actionSlot && !s.minimal) {
    const near = (p: RecommendPartner) => p.main && !p.away && affinityToNext(p, cfg.levels) <= cfg.nearLevelUp;
    if (s.stage && near(s.stage) && (can('TALK') || talkIsShort(s.topics?.held, cfg, s.shortTalk)))
      return { kind: 'TALK', partner: { playerId: s.stage.playerId, name: s.stage.name }, preview: talkPreview(cfg, s.topics?.held, s.shortTalk), reason: 'TALK' };
    const out = [...s.partners]
      .filter(near)
      .sort((a, b) => affinityToNext(a, cfg.levels) - affinityToNext(b, cfg.levels) || (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0))[0];
    if (out && can('OUTING')) return { kind: 'OUTING', partner: { playerId: out.playerId, name: out.name }, preview: actionPreview('OUTING', cfg, gated), reason: 'OUTING' };
  }
  // ④ Today's cards left while the topics are short for a talk.
  if (gated && s.topics!.cardsLeft > 0 && s.topics!.held < cfg.topicCosts.TALK) return { kind: 'STUDY', preview: none, reason: 'STUDY' };
  // ⑤ The squad is tired.
  if (s.actionSlot && (s.fatigue ?? 0) >= cfg.restFatigue) return { kind: 'REST', preview: none, reason: 'REST' };
  // ⑥ The next stop.
  return { kind: 'NEXT', preview: none, reason: s.actionSlot ? 'NEXT_SLOT' : 'NEXT' };
}
