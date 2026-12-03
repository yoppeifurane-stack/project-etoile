/**
 * Play-by-play from the template dictionary (content/commentary.ja.json): a lead-in for runs and
 * passes (down and distance, field position, formation), the result with player names, and the
 * first down / score suffix. Variants whose variables are not known for the play are skipped.
 * Uses only the 'commentary' rng stream, so wording changes never change a match.
 * @see docs/03_football_engine.md §13.3
 */
import type { Commentary } from '@etoile/content';
import type { Rng } from '../rng/index.ts';
import { opp } from '../state/index.ts';
import type { PlayRecord, ResultType } from './types.ts';
import { notableAbilities } from './notable.ts';

const RESULT_KEYS: readonly ResultType[] = [
  'KICK_TOUCHBACK',
  'KICK_SHORT',
  'KICK_RETURN',
  'ONSIDE_RECOVERED',
  'ONSIDE_FAILED',
  'RUN',
  'RUN_LOSS',
  'COMPLETE',
  'INCOMPLETE',
  'SACK',
  'INTERCEPTION',
  'FUMBLE',
  'PUNT',
  'PUNT_TOUCHBACK',
  'PUNT_MUFF',
  'PUNT_BLOCKED',
  'FG_GOOD',
  'FG_MISS',
  'PAT_GOOD',
  'PAT_MISS',
  'TWO_POINT_GOOD',
  'TWO_POINT_MISS',
  'KNEEL',
  'SPIKE',
  'PENALTY_OFFENSE',
  'PENALTY_DEFENSE',
  'PENALTY_OFFSETTING',
];
const EXTRA_KEYS = ['SNAP', 'ABILITY', 'ABILITY_LEGENDARY', 'RUN_NO_GAIN'] as const;
const SUFFIX_KEYS = [
  'FIRST_DOWN',
  'TOUCHDOWN',
  'SAFETY',
  'DEFENSIVE_TWO_POINT',
  'TURNOVER_ON_DOWNS',
] as const;

/** Every template key the engine uses. */
export const COMMENTARY_KEYS: readonly string[] = [...RESULT_KEYS, ...SUFFIX_KEYS, ...EXTRA_KEYS];

/** How names are shown: players, formations (display names from content). */
export interface CommentaryNames {
  player(id: string): string;
  formation(id: string): string;
  /** An ability's display name and whether it is Legendary (T2-07); unknown → its id. */
  ability?(
    id: string,
  ): { readonly name: string; readonly legendary: boolean; readonly rarity?: string } | undefined;
}

/** A player's display name: the roster name, else the id without the team prefix. */
export const fallbackName = (id: string) => id.replace(/^(HOME|AWAY)-/, '');

const ORDINAL = ['', '1st', '2nd', '3rd', '4th'];
const PLAYER_VARS =
  /\{(qb|target|carrier|tackler|defender|interceptor|pressurer|kicker|returner)\}/;

/** Field position as the offense sees it: 自陣25 / 敵陣30 / 50ヤードライン. */
function fieldPos(ballOn: number): string {
  if (ballOn === 50) return '50ヤードライン';
  return ballOn < 50 ? `自陣${ballOn}` : `敵陣${100 - ballOn}`;
}

/** Throws if the dictionary lacks a template the engine needs. */
export function checkCommentary(dict: Commentary): void {
  const missing = COMMENTARY_KEYS.filter((k) => !dict.templates[k]);
  if (missing.length > 0) throw new Error(`commentary templates missing: ${missing.join(', ')}`);
}

/** The text for a play (without the text itself). @see docs/03 §13.3 */
export function playText(
  play: Omit<PlayRecord, 'text'>,
  dict: Commentary,
  rng: Rng,
  names: CommentaryNames = { player: fallbackName, formation: (id) => id },
): string {
  const who = play.players;
  const vars: Record<string, string | undefined> = {
    team: dict.teams[play.offense],
    opp: dict.teams[opp(play.offense)],
    yards: String(Math.abs(play.result.yards)),
    scorer: play.result.scoringTeam ? dict.teams[play.result.scoringTeam] : undefined,
    down_dist:
      play.down >= 1 && play.down <= 4
        ? `${ORDINAL[play.down]} & ${play.ballOn + play.distance >= 100 ? 'ゴール' : play.distance}`
        : undefined,
    field_pos: fieldPos(play.ballOn),
    formation: play.offCall ? names.formation(play.offCall.formation) : undefined,
    qb: who.passer ? names.player(who.passer) : undefined,
    target: who.target ? names.player(who.target) : undefined,
    carrier: who.carrier ? names.player(who.carrier) : undefined,
    tackler: who.tacklers[0] ? names.player(who.tacklers[0]) : undefined,
    defender: who.defender ? names.player(who.defender) : undefined,
    interceptor: who.interceptor ? names.player(who.interceptor) : undefined,
    pressurer: who.pressurer ? names.player(who.pressurer) : undefined,
    kicker: who.kicker ? names.player(who.kicker) : undefined,
    returner: who.returner ? names.player(who.returner) : undefined,
  };
  const pick = (key: string, extra: Record<string, string> = {}): string => {
    const all = dict.templates[key];
    if (!all) throw new Error(`commentary template missing: ${key}`);
    const local = { ...vars, ...extra };
    const usable = all.filter((t) =>
      [...t.matchAll(/\{(\w+)\}/g)].every((m) => local[m[1]!] !== undefined),
    );
    // Prefer variants that name players when those names are known.
    const named = usable.filter((t) => PLAYER_VARS.test(t));
    const variants = named.length > 0 ? named : usable.length > 0 ? usable : all;
    const template = variants[rng.int(0, variants.length - 1)]!;
    return template.replace(/\{(\w+)\}/g, (m, name: string) => local[name] ?? m);
  };
  const { score, turnover, firstDown } = play.result;
  const suffix =
    score === 'TOUCHDOWN' || score === 'SAFETY' || score === 'DEFENSIVE_TWO_POINT'
      ? score
      : turnover === 'DOWNS'
        ? 'TURNOVER_ON_DOWNS'
        : firstDown
          ? 'FIRST_DOWN'
          : null;
  const lead = play.offCall ? pick('SNAP') : '';
  // The notable activations only (the play's principals, rarest first, at most two; T3-09b);
  // Legendaries get their own line (gold, T2-07).
  const abilities = notableAbilities(
    play.abilities,
    play.players,
    (id) => names.ability?.(id)?.rarity,
  )
    .map((a) => {
      const info = names.ability?.(a.abilityId);
      const vars = { ability: info?.name ?? a.abilityId, holder: names.player(a.playerId) };
      return pick(info?.legendary ? 'ABILITY_LEGENDARY' : 'ABILITY', vars);
    })
    .join('');
  const key =
    play.result.type === 'RUN' && play.result.yards === 0 ? 'RUN_NO_GAIN' : play.result.type;
  return abilities + lead + pick(key) + (suffix ? pick(suffix) : '');
}
