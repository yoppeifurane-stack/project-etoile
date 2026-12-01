/**
 * Short play-by-play from the template dictionary (content/commentary.ja.json). Uses only the
 * 'commentary' rng stream, so wording changes never change a match. Full commentary is T1-21.
 * @see docs/03_football_engine.md §13.3
 */
import type { Commentary } from '@etoile/content';
import type { Rng } from '../rng/index.ts';
import { opp } from '../state/index.ts';
import type { PlayRecord, ResultType } from './types.ts';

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
const SUFFIX_KEYS = [
  'FIRST_DOWN',
  'TOUCHDOWN',
  'SAFETY',
  'DEFENSIVE_TWO_POINT',
  'TURNOVER_ON_DOWNS',
] as const;

/** Every template key the engine uses. */
export const COMMENTARY_KEYS: readonly string[] = [...RESULT_KEYS, ...SUFFIX_KEYS];

/** Throws if the dictionary lacks a template the engine needs. */
export function checkCommentary(dict: Commentary): void {
  const missing = COMMENTARY_KEYS.filter((k) => !dict.templates[k]);
  if (missing.length > 0) throw new Error(`commentary templates missing: ${missing.join(', ')}`);
}

/** The text for a play (without the text itself). @see docs/03 §13.3 */
export function playText(play: Omit<PlayRecord, 'text'>, dict: Commentary, rng: Rng): string {
  const vars: Record<string, string> = {
    team: dict.teams[play.offense],
    opp: dict.teams[opp(play.offense)],
    yards: String(Math.abs(play.result.yards)),
    scorer: play.result.scoringTeam ? dict.teams[play.result.scoringTeam] : '',
  };
  const pick = (key: string): string => {
    const variants = dict.templates[key];
    if (!variants) throw new Error(`commentary template missing: ${key}`);
    const template = variants[rng.int(0, variants.length - 1)]!;
    return template.replace(/\{(\w+)\}/g, (m, name: string) => vars[name] ?? m);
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
  return pick(play.result.type) + (suffix ? pick(suffix) : '');
}
