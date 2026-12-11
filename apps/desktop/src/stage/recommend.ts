/**
 * The home's recommendation on screen (T18-03, docs/06 §3.3・§4.0): the numbers from content, the
 * state read from the stage's data, and the preview's words. The choice itself is core's pure
 * `todayRecommendation`; the tiles' previews come from the same `actionPreview`.
 * @see docs/02_gdd.md §17.1
 */
import { actionPreview, firstHourStep, talkPreview, todayRecommendation, type ActionPreview, type PreviewAction, type RecommendConfig, type Recommendation, type RecommendState } from '@etoile/core';
import relationshipJson from '../../../../content/relationship.json';
import datesJson from '../../../../content/dates.json';
import type { StageData } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';

/** The numbers (content/relationship.json, the outing's good spot in content/dates.json). */
export const RECOMMEND_CONFIG: RecommendConfig = {
  levels: relationshipJson.levels,
  affinity: relationshipJson.affinity,
  topicCosts: relationshipJson.topicCosts,
  talkBase: relationshipJson.talkBase,
  shortTalkFactor: relationshipJson.shortTalk.affinityFactor,
  coachingBase: relationshipJson.coachingBase,
  outing: datesJson.affinity.GOOD as 'S' | 'M' | 'L',
  nearLevelUp: relationshipJson.recommend.nearLevelUp,
  restFatigue: relationshipJson.recommend.restFatigue,
};

/**
 * The recommendation's state from the stage's data, the topics held and today's cards left
 * (`topics` absent without learning.db).
 * @see docs/02 §17.1
 */
export function recommendState(data: StageData, topics: { readonly held: number; readonly cardsLeft: number } | undefined, watchable: boolean, studied?: boolean): RecommendState {
  const c = data.calendar;
  const promise = c.actionSlot ? data.promises?.find((p) => !(p.kind === 'OUTING' && p.hurt)) : undefined;
  const invite = [...(data.venues?.facility ?? []), ...(data.venues?.outside ?? [])]
    .filter((v) => !v.locked)
    .flatMap((v) => v.present.filter((p) => p.invites).map((p) => ({ venue: v.id, playerId: p.playerId, name: p.name })))
    .sort((a, b) => (a.venue < b.venue ? -1 : a.venue > b.venue ? 1 : a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0))[0];
  const days = data.team?.daysToGame;
  const ch = data.character;
  return {
    actionSlot: c.actionSlot,
    ...(data.event ? { event: true } : {}),
    ...(promise ? { promise: { id: promise.id, playerId: promise.with.playerId, name: promise.with.name } } : {}),
    ...(invite ? { invite } : {}),
    ...(data.press ? { press: true } : {}),
    ...(days !== undefined ? { game: { days, watchable } } : {}),
    ...(ch && ch.level !== undefined ? { stage: { playerId: ch.playerId, name: ch.name, points: ch.points ?? 0, level: ch.level, main: true } } : {}),
    partners: (data.outing?.partners ?? []).map((p) => ({ playerId: p.playerId, name: p.name, points: p.points ?? 0, level: p.level, main: p.unique, ...(p.away ? { away: true } : {}) })),
    ...(topics ? { topics } : {}),
    ...(data.shortTalk ? { shortTalk: data.shortTalk } : {}),
    ...(data.team ? { fatigue: data.team.fatigue } : {}),
    ...(data.settings.display === 'MINIMAL' ? { minimal: true } : {}),
    // The first hour (T22-05): its step from the save's facts and learning.db's (no study step without it).
    ...(data.firstHour && data.settings.display !== 'MINIMAL' ? { firstHour: firstHourStep({ ...data.firstHour, ...(topics && studied !== undefined ? { studied } : {}) }) } : {}),
  };
}

/** @see docs/02 §17.1 */
export function homeRecommendation(data: StageData, topics: { readonly held: number; readonly cardsLeft: number } | undefined, watchable: boolean, studied?: boolean): Recommendation {
  return todayRecommendation(recommendState(data, topics, watchable, studied), RECOMMEND_CONFIG);
}

/**
 * A tile's preview (the same function as the recommendation's). A talk's is the short talk's when
 * the topics are short and today's is left (T19-04). `held`: the topics held (absent without learning.db).
 * @see docs/06 §3.3
 */
export function tilePreview(a: PreviewAction, held: number | undefined, shortTalk?: StageData['shortTalk']): ActionPreview {
  return a === 'TALK' ? talkPreview(RECOMMEND_CONFIG, held, shortTalk) : actionPreview(a, RECOMMEND_CONFIG, held !== undefined);
}

/**
 * The preview's words, short: 「話題 1」「親密度 小」「コツ」「今日の短い会話 1/1」. On a tile (`tile`), whose
 * own word says 「短い会話」 (T19-07), the short talk's is 「今日 1/1」 so that it fits a phone's tile.
 */
export function previewWords(p: ActionPreview, tile = false): string[] {
  return [
    ...(p.short ? [t(tile ? 'home.pv.shortTile' : 'home.pv.short', { left: p.short.left, perDay: p.short.perDay })] : []),
    ...(p.topics > 0 ? [t('topics.cost', { n: p.topics })] : []),
    ...(p.affinity ? [t(`home.pv.affinity.${p.affinity}` as MessageKey)] : []),
    ...(p.knack ? [t('home.pv.knack')] : []),
  ];
}

const SIZE_ORDER = ['S', 'M', 'L'] as const;

/**
 * 「出かける」's preview (T25-01): the outing's and the intimate spots' together, as a range when they
 * differ — 「話題 2〜3」「親密度 中〜大」. Without the spots (none open), the outing's alone. Each part is
 * the same `previewWords` of the same `actionPreview` the spots' cards show.
 * @see docs/06 §4.0 (T25-01 の4)
 */
export function goOutWords(outing: ActionPreview, venue: ActionPreview | undefined): string[] {
  if (!venue) return previewWords(outing, true);
  const lo = Math.min(outing.topics, venue.topics);
  const hi = Math.max(outing.topics, venue.topics);
  const topics = hi <= 0 ? [] : lo === hi ? [t('topics.cost', { n: hi })] : [t('home.pv.topicsRange', { a: lo, b: hi })];
  const sizes = [outing.affinity, venue.affinity].filter((a): a is NonNullable<typeof a> => Boolean(a)).sort((a, b) => SIZE_ORDER.indexOf(a) - SIZE_ORDER.indexOf(b));
  const affinity =
    sizes.length === 0
      ? []
      : sizes[0] === sizes.at(-1)
        ? [t(`home.pv.affinity.${sizes[0]}` as MessageKey)]
        : [t('home.pv.affinityRange', { a: t(`home.pv.size.${sizes[0]}` as MessageKey), b: t(`home.pv.size.${sizes.at(-1)}` as MessageKey) })];
  return [...topics, ...affinity];
}
