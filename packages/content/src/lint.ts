/**
 * The whole content check behind `pnpm content:lint`: JSON syntax, the schema for each file's
 * location, file name = id, duplicate ids across files, missing / unknown files, then the
 * cross-file checks and unused items. Pure (no file system): tools/content-lint.ts reads the
 * files and prints the result.
 * @see docs/08_data_model.md §12
 */
import type { z } from 'zod';
import { checkContentRefs, findUnusedContent, type ContentPack, type RefIssue } from './refs.ts';
import { BalanceSchema, type BalanceConfig } from './schemas/balance.ts';
import { CommentarySchema, type Commentary } from './schemas/commentary.ts';
import { FactorLabelsSchema, type FactorLabels } from './schemas/factors.ts';
import { EpTableSchema, type EpTable } from './schemas/ep-table.ts';
import { isRealNickname, LeagueSchema, type League } from './schemas/league.ts';
import { RatingsSchema, type Ratings } from './schemas/ratings.ts';
import {
  ArchetypesSchema,
  SchemesSchema,
  type Archetypes,
  type Schemes,
} from './schemas/archetypes.ts';
import { PositionsSchema, type Positions } from './schemas/positions.ts';
import { AbilitySchema, type AbilityDef } from './schemas/ability.ts';
import { DevelopmentSchema, type Development } from './schemas/development.ts';
import { EconomySchema, type Economy } from './schemas/economy.ts';
import { DraftSchema, type Draft } from './schemas/draft.ts';
import { FinanceSchema, type Finance } from './schemas/finance.ts';
import { StaffSchema, type Staff } from './schemas/staff.ts';
import { AbilityGrowthSchema, type AbilityGrowth } from './schemas/abilityGrowth.ts';
import { HistorySchema, type History } from './schemas/history.ts';
import { GenerationSchema, type Generation } from './schemas/generation.ts';
import { CoveragesFileSchema, type CoveragesFile } from './schemas/coverage.ts';
import { FormationSchema, type Formation } from './schemas/formation.ts';
import { FrontsFileSchema, type FrontsFile } from './schemas/front.ts';
import { DefCallSchema, OffPlaySchema, type DefCall, type OffPlay } from './schemas/play.ts';
import { RoutesFileSchema, type RoutesFile } from './schemas/route.ts';
import { RuleSetSchema, type RuleSet } from './schemas/rules.ts';
import { RunConceptsFileSchema, type RunConceptsFile } from './schemas/run-concept.ts';
import { VocabDeckSchema, type VocabDeck } from './schemas/vocab.ts';
import { LearningSchema } from './schemas/learning.ts';
import { PartnerLinesSchema, type PartnerLines } from './schemas/partnerLines.ts';
import { PRESS_SLOTS, PressSchema, type Press } from './schemas/press.ts';
import { GoalsSchema, type Goals } from './schemas/goals.ts';
import { DecisionsSchema, type Decisions } from './schemas/decisions.ts';
import { CharacterRelationsSchema, checkRelations, type CharacterRelations } from './schemas/relations.ts';
import {
  CollabCostumesSchema,
  CollabFramingsSchema,
  CollabPairingSchema,
  CollabPlacesSchema,
  CollabPosesSchema,
  CollabScenesSchema,
  type CollabCostumes,
  type CollabFramings,
  type CollabPairing,
  type CollabPlaces,
  type CollabPoses,
  type CollabScenes,
} from './schemas/collab.ts';
import { ExpansionSchema, type Expansion } from './schemas/expansion.ts';
import { SCENE_STAGES, SceneLinesSchema, VenuesSchema, type SceneLines, type Venues } from './schemas/venues.ts';
import { FeelSchema, checkFeel, type Feel } from './schemas/feel.ts';
import { STUDY_SCENES, STUDY_STAGES, StudyLinesSchema, type StudyLines, type StudyScene } from './schemas/studyLines.ts';
import { HOME_LINE_MAX, HOME_LINES_MIN, HOME_TIMES, HomeLinesSchema, type HomeLines, type HomeTime } from './schemas/homeLines.ts';
import {
  MATCHDAY_LINE_MAX,
  MATCHDAY_LINES_MIN,
  AFTER_RESULTS,
  AFTER_NAMED,
  MATCHDAY_OPPONENT_LENGTH,
  MATCHDAY_OPPONENT_MIN,
  MATCHDAY_PLACEHOLDERS,
  MatchdayLinesSchema,
  type MatchdayLines,
} from './schemas/matchdayLines.ts';
import { GameplanKeysSchema, KEY_LEANS, type GameplanKeys } from './schemas/gameplanKeys.ts';
import { MatchHighlightsSchema, type MatchHighlights } from './schemas/matchHighlights.ts';
import { PERSONALITIES } from './schemas/generation.ts';
import { CalendarSchema, type Calendar } from './schemas/calendar.ts';
import { CharacterSchema, type CharacterDef } from './schemas/character.ts';
import { checkEvents } from './eventLint.ts';
import { checkMessageWords } from './messageLint.ts';
import { findOldSetting } from './setting.ts';
import { GlossarySchema, TutorialSchema, type Glossary } from './schemas/help.ts';
import { EVENT_LOCATIONS, CostumesSchema, DatesSchema, EventPackSchema, MemorialPromptsSchema, type Costumes, RelationshipSchema, type Dates, type EventDef, type EventPack, type MemorialPrompts, type Relationship } from './schemas/events.ts';
import { AssetManifestSchema, AssetPromptsSchema, AssetScenesSchema, AssetVocabularySchema, type AssetVocabulary } from './schemas/assets.ts';

/** A content file: path relative to content/ with `/` separators, and its text. */
export interface ContentFile {
  path: string;
  text: string;
}

export type LintIssue = RefIssue;

/** Files that must exist exactly once. */
const SINGLE_FILES = {
  'rules.json': RuleSetSchema,
  'balance.json': BalanceSchema,
  'fronts.json': FrontsFileSchema,
  'routes.json': RoutesFileSchema,
  'coverages.json': CoveragesFileSchema,
  'run_concepts.json': RunConceptsFileSchema,
  'commentary.ja.json': CommentarySchema,
  'factors.ja.json': FactorLabelsSchema,
  'ep_table.json': EpTableSchema,
  'league.json': LeagueSchema,
  'ratings.json': RatingsSchema,
  'archetypes.json': ArchetypesSchema,
  'schemes.json': SchemesSchema,
  'positions.json': PositionsSchema,
  'generation.json': GenerationSchema,
  'development.json': DevelopmentSchema,
  'economy.json': EconomySchema,
  'draft.json': DraftSchema,
  'finance.json': FinanceSchema,
  'staff.json': StaffSchema,
  'ability_growth.json': AbilityGrowthSchema,
  'history.json': HistorySchema,
  'vocab/core_a1.json': VocabDeckSchema,
  'vocab/core_a2.json': VocabDeckSchema,
  'vocab/core_b1.json': VocabDeckSchema,
  'vocab/core_b2.json': VocabDeckSchema,
  'vocab/core_c1.json': VocabDeckSchema,
  'vocab/paris.json': VocabDeckSchema,
  'learning.json': LearningSchema,
  'expansion.json': ExpansionSchema,
  'calendar.json': CalendarSchema,
  'relationship.json': RelationshipSchema,
  'partner_lines.json': PartnerLinesSchema,
  'press.json': PressSchema,
  'goals.json': GoalsSchema,
  'decisions.json': DecisionsSchema,
  'character_relations.json': CharacterRelationsSchema,
  'dates.json': DatesSchema,
  'memorial_prompts.json': MemorialPromptsSchema,
  'costumes.json': CostumesSchema,
  'collab/places.json': CollabPlacesSchema,
  'collab/scenes.json': CollabScenesSchema,
  'collab/costumes.json': CollabCostumesSchema,
  'collab/poses.json': CollabPosesSchema,
  'collab/framings.json': CollabFramingsSchema,
  'collab/pairing.json': CollabPairingSchema,
  'scenes/venues.json': VenuesSchema,
  'scenes/lines.json': SceneLinesSchema,
  'learning/study_lines.json': StudyLinesSchema,
  'stage/home_lines.json': HomeLinesSchema,
  'stage/matchday_lines.json': MatchdayLinesSchema,
  'gameplan_keys.json': GameplanKeysSchema,
  'match_highlights.json': MatchHighlightsSchema,
  'ui/feel.json': FeelSchema,
  'glossary.ja.json': GlossarySchema,
  'tutorial.json': TutorialSchema,
  'assets/vocabulary.json': AssetVocabularySchema,
  'assets/scenes.json': AssetScenesSchema,
  'assets/prompts.json': AssetPromptsSchema,
  'assets/manifest.generated.json': AssetManifestSchema,
} as const;
type SingleName = keyof typeof SINGLE_FILES;

/** The built-in decks, A1 to C1 (docs/02 §10.1, T7-10). */
const VOCAB_DECKS = ['vocab/core_a1.json', 'vocab/core_a2.json', 'vocab/core_b1.json', 'vocab/core_b2.json', 'vocab/core_c1.json', 'vocab/paris.json'] as const;

/**
 * The Paris deck (T15-06, docs/02 §10.12 の4): every word in a district that is an outing spot,
 * every spot with its words (at least `MIN_DISTRICT`), the spots open at first are spots.
 * @see docs/02_gdd.md §10.12 の4
 */
export function checkParisDeck(deck: VocabDeck | undefined, spots: readonly string[], initialOpen: readonly string[]): LintIssue[] {
  if (!deck) return [];
  const file = 'vocab/paris.json';
  const known = new Set(spots);
  const out: LintIssue[] = [];
  const count = new Map<string, number>();
  for (const x of deck.items) {
    if (!x.district) out.push({ severity: 'error', file, where: `items.${x.id}`, message: 'a Paris word needs its district' });
    else if (!known.has(x.district)) out.push({ severity: 'error', file, where: `items.${x.id}`, message: `no outing spot ${x.district}` });
    else count.set(x.district, (count.get(x.district) ?? 0) + 1);
  }
  for (const s of spots)
    if ((count.get(s) ?? 0) < MIN_DISTRICT) out.push({ severity: 'error', file, where: s, message: `the district has ${count.get(s) ?? 0} words, fewer than ${MIN_DISTRICT}` });
  for (const s of initialOpen)
    if (!known.has(s)) out.push({ severity: 'error', file: 'learning.json', where: 'paris.initialOpen', message: `no outing spot ${s}` });
  return out;
}
/** The fewest words a district has (about 10 each, docs/02 §10.12 の4). */
export const MIN_DISTRICT = 8;

/**
 * The intimate spots' scenes (T13-02, docs/02 §11.13): every spot has its opening and her line at
 * every stage it can be reached at (from its lowest level up, and dating); every personality speaks
 * at every stage, with a friendship line below LOVER (romance 0); the GM answers at every stage;
 * every choice has exactly one declining option with no affinity; a choice only some like says
 * something to the others; only `{A}` and `{spot}` are filled.
 */
function checkSceneLines(venues: Venues, s: SceneLines): { file: string; where: string; message: string }[] {
  const out: { file: string; where: string; message: string }[] = [];
  const err = (where: string, message: string) => out.push({ file: 'scenes/lines.json', where, message });
  const stageOf = (level: number) => (level >= s.stages.BOND ? 2 : level >= s.stages.CLOSE ? 1 : 0);
  for (const v of venues.venues)
    for (const st of SCENE_STAGES.slice(stageOf(v.minLevel))) {
      if (!s.intro[v.id]?.[st]?.length) err(`intro.${v.id}.${st}`, 'missing');
      if (!s.place[v.id]?.[st]?.length) err(`place.${v.id}.${st}`, 'missing');
    }
  for (const p of PERSONALITIES)
    for (const st of SCENE_STAGES) {
      const ls = s.personality[p][st];
      if (!ls?.length) err(`personality.${p}.${st}`, 'missing');
      else if (st !== 'LOVER' && !ls.some((l) => (l.romance ?? 0) === 0)) err(`personality.${p}.${st}`, 'no friendship line (romance 0)');
    }
  for (const st of SCENE_STAGES) {
    if (!s.gm[st]?.length) err(`gm.${st}`, 'missing');
    const cs = s.choices[st];
    if (!cs) {
      err(`choices.${st}`, 'missing');
      continue;
    }
    const declines = cs.filter((c) => c.decline);
    if (declines.length !== 1) err(`choices.${st}`, 'needs exactly one declining choice');
    for (const c of declines) if (c.affinity) err(`choices.${st}.${c.id}`, 'a declining choice adds no affinity');
    for (const c of cs) if (c.likedBy && !c.otherReply) err(`choices.${st}.${c.id}`, 'likedBy needs otherReply');
  }
  const strings = (x: unknown): string[] => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
  for (const m of strings([s.intro, s.place, s.personality, s.gm, s.choices]).join('\n').matchAll(/\{([^}]*)\}/g)) if (m[1] !== 'A' && m[1] !== 'spot') err('text', `unknown placeholder {${m[1]}}`);
  return out;
}

/** Words of clothes and places a study line must not have (the photos change under it, T17-04). */
export const STUDY_FORBIDDEN_WORDS = [
  '水着', 'タオル', '下着', '私服', '制服', '服', '浴衣', 'ドレス', 'スカート', 'パジャマ', 'ビキニ', '脱', '肌', '裸', '体',
  'お風呂', '風呂', '入浴', 'サウナ', 'プール', 'ジャグジー', 'マッサージ', 'スパ', 'タラソ', '部屋', 'ベッド', 'ソファ', '図書館', 'カフェ', 'ホテル',
] as const; // prettier-ignore

/** Placeholders a study line may have, and the scene each belongs to (undefined: any). */
const STUDY_SLOTS: Readonly<Record<string, StudyScene | undefined>> = { A: undefined, answer: 'wrong', reviews: 'end' };

/** The fewest lines a scene has (right and wrong 4, the others 2). */
const studyMin = (s: StudyScene) => (s === 'right' || s === 'wrong' ? 4 : 2);

/**
 * The study session's lines (T17-04, docs/02 §10.13): every personality × stage × scene has enough
 * lines (right and wrong 4, the others 2); FRIEND, CLOSE and BOND have a romance-0 version
 * (`SAME` or the same scenes); only {A}, {answer} (every wrong line) and {reviews} (every end line);
 * 40 characters at most without the placeholders; no clothes and no places; a character's own
 * lines are a main character's and keep the same rules.
 */
export function checkStudyLines(s: StudyLines, mains: readonly string[]): { file: string; where: string; message: string }[] {
  const out: { file: string; where: string; message: string }[] = [];
  const err = (where: string, message: string) => out.push({ file: 'learning/study_lines.json', where, message });
  const line = (where: string, scene: StudyScene, text: string) => {
    for (const m of text.matchAll(/\{([^}]*)\}/g)) {
      const k = m[1]!;
      if (!(k in STUDY_SLOTS)) err(where, `unknown placeholder {${k}}`);
      else if (STUDY_SLOTS[k] && STUDY_SLOTS[k] !== scene) err(where, `{${k}} belongs to ${STUDY_SLOTS[k]}`);
    }
    if (scene === 'wrong' && !text.includes('{answer}')) err(where, 'a wrong line tells the answer ({answer})');
    if (scene === 'end' && !text.includes('{reviews}')) err(where, "an end line tells tomorrow's reviews ({reviews})");
    const bare = text.replace(/\{[^}]*\}/g, '');
    if ([...bare].length > 40) err(where, `longer than 40 characters (${[...bare].length})`);
    // 「スパート」 is a spurt, not a spa.
    const plain = bare.replaceAll('スパート', '');
    const bad = STUDY_FORBIDDEN_WORDS.find((w) => plain.includes(w));
    if (bad) err(where, `mentions clothes or a place (${bad})`);
  };
  const scenes = (where: string, x: Partial<Record<StudyScene, readonly string[]>>, full: boolean) => {
    for (const sc of STUDY_SCENES) {
      const ls = x[sc];
      if (!ls) continue;
      if (full && ls.length < studyMin(sc)) err(`${where}.${sc}`, `needs ${studyMin(sc)} lines or more`);
      ls.forEach((t, i) => line(`${where}.${sc}[${i}]`, sc, t));
    }
  };
  for (const p of PERSONALITIES)
    for (const st of STUDY_STAGES) {
      const cell = s.personality[p][st];
      scenes(`personality.${p}.${st}.lines`, cell.lines, true);
      if (st === 'LOVER') continue;
      if (cell.romance0 === undefined) err(`personality.${p}.${st}`, 'no romance-0 version');
      else if (cell.romance0 !== 'SAME') scenes(`personality.${p}.${st}.romance0`, cell.romance0, true);
    }
  for (const [key, stages] of Object.entries(s.byCharacter).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!mains.includes(key)) err(`byCharacter.${key}`, 'not a main character');
    for (const st of STUDY_STAGES) {
      const c = stages[st];
      if (!c) continue;
      if (c.lines) scenes(`byCharacter.${key}.${st}.lines`, c.lines, false);
      if (c.romance0) scenes(`byCharacter.${key}.${st}.romance0`, c.romance0, false);
    }
  }
  return out;
}

/**
 * The home lines (T18-03, docs/06 §4.0): every personality × stage × time has 3 lines or more;
 * FRIEND, CLOSE and BOND have a romance-0 version (`SAME` or every time); no placeholders, no
 * full-width parentheses, 40 characters at most; no line twice; a character's own lines are a
 * main character's and keep the same rules.
 * @see docs/06_ui_ux.md §4.0
 */
export function checkHomeLines(h: HomeLines, mains: readonly string[]): { file: string; where: string; message: string }[] {
  const out: { file: string; where: string; message: string }[] = [];
  const err = (where: string, message: string) => out.push({ file: 'stage/home_lines.json', where, message });
  const seen = new Map<string, string>();
  const times = (where: string, x: Partial<Record<HomeTime, readonly string[]>>, full: boolean) => {
    for (const tm of HOME_TIMES) {
      const ls = x[tm];
      if (!ls) {
        if (full) err(`${where}.${tm}`, 'no lines');
        continue;
      }
      if (full && ls.length < HOME_LINES_MIN) err(`${where}.${tm}`, `needs ${HOME_LINES_MIN} lines or more`);
      ls.forEach((text, i) => {
        const at = `${where}.${tm}[${i}]`;
        if (/[{}]/.test(text)) err(at, 'no placeholders in a home line');
        if (/[（）]/.test(text)) err(at, 'no full-width parentheses (docs/06 §3.3)');
        if ([...text].length > HOME_LINE_MAX) err(at, `longer than ${HOME_LINE_MAX} characters (${[...text].length})`);
        const first = seen.get(text);
        if (first) err(at, `the same line as ${first}`);
        else seen.set(text, at);
      });
    }
  };
  for (const p of PERSONALITIES)
    for (const st of STUDY_STAGES) {
      const cell = h.personality[p][st];
      times(`personality.${p}.${st}.lines`, cell.lines, true);
      if (st === 'LOVER') {
        if (cell.romance0 !== undefined) err(`personality.${p}.${st}`, 'LOVER is reached only at romance 2: no romance-0 version');
        continue;
      }
      if (cell.romance0 === undefined) err(`personality.${p}.${st}`, 'no romance-0 version');
      else if (cell.romance0 !== 'SAME') times(`personality.${p}.${st}.romance0`, cell.romance0, true);
    }
  for (const [key, stages] of Object.entries(h.byCharacter).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!mains.includes(key)) err(`byCharacter.${key}`, 'not a main character');
    for (const st of STUDY_STAGES) {
      const c = stages[st];
      if (!c) continue;
      if (c.lines) times(`byCharacter.${key}.${st}.lines`, c.lines, false);
      if (c.romance0) times(`byCharacter.${key}.${st}.romance0`, c.romance0, false);
    }
  }
  return out;
}

/**
 * The match day's lines (T20-01): every personality × stage has 3 lines or more, 2 of them naming
 * the opponent; FRIEND, CLOSE and BOND have a romance-0 version (`SAME` or the same rules); LOVER has
 * none; `{opponent}` is the only placeholder; no full-width parentheses; 40 characters at most
 * (`{opponent}` counted as 8); no line twice.
 * @see docs/02_gdd.md §17.4
 */
export function checkMatchdayLines(m: MatchdayLines): { file: string; where: string; message: string }[] {
  const out: { file: string; where: string; message: string }[] = [];
  const err = (where: string, message: string) => out.push({ file: 'stage/matchday_lines.json', where, message });
  const seen = new Map<string, string>();
  const lines = (where: string, ls: readonly string[], named: number = MATCHDAY_OPPONENT_MIN) => {
    if (ls.length < MATCHDAY_LINES_MIN) err(where, `needs ${MATCHDAY_LINES_MIN} lines or more`);
    if (ls.filter((x) => x.includes('{opponent}')).length < named) err(where, `needs ${named} lines or more naming {opponent}`);
    ls.forEach((text, i) => {
      const at = `${where}[${i}]`;
      for (const [, name] of text.matchAll(/\{([^}]*)\}/g)) if (!(MATCHDAY_PLACEHOLDERS as readonly string[]).includes(name!)) err(at, `unknown placeholder {${name}}`);
      if (/[{}]/.test(text.replace(/\{opponent\}/g, ''))) err(at, 'a stray brace');
      if (/[（）]/.test(text)) err(at, 'no full-width parentheses (docs/06 §3.3)');
      const len = [...text.replace(/\{opponent\}/g, '')].length + (text.match(/\{opponent\}/g)?.length ?? 0) * MATCHDAY_OPPONENT_LENGTH;
      if (len > MATCHDAY_LINE_MAX) err(at, `longer than ${MATCHDAY_LINE_MAX} characters (${len})`);
      const first = seen.get(text);
      if (first) err(at, `the same line as ${first}`);
      else seen.set(text, at);
    });
  };
  for (const p of PERSONALITIES)
    for (const st of STUDY_STAGES) {
      const cell = m.eve[p][st];
      lines(`eve.${p}.${st}.lines`, cell.lines);
      if (st === 'LOVER') {
        if (cell.romance0 !== undefined) err(`eve.${p}.${st}`, 'LOVER is reached only at romance 2: no romance-0 version');
        continue;
      }
      if (cell.romance0 === undefined) err(`eve.${p}.${st}`, 'no romance-0 version');
      else if (cell.romance0 !== 'SAME') lines(`eve.${p}.${st}.romance0`, cell.romance0);
    }
  // T20-04: the MVP's line and the night after the game (only WIN and LOSS must name the opponent).
  for (const p of PERSONALITIES) {
    lines(`mvp.${p}`, m.mvp[p], 0);
    for (const r of AFTER_RESULTS) lines(`after.${r}.${p}`, m.after[r][p], AFTER_NAMED.includes(r) ? MATCHDAY_OPPONENT_MIN : 0);
  }
  return out;
}

/**
 * 「今日の鍵」 (T20-01): ids once each; every lean has one key exactly (so the two beside the coach's
 * plan are always found); each key sets something.
 * @see docs/02_gdd.md §17.4
 */
export function checkGameplanKeys(g: GameplanKeys): { file: string; where: string; message: string }[] {
  const out: { file: string; where: string; message: string }[] = [];
  const err = (where: string, message: string) => out.push({ file: 'gameplan_keys.json', where, message });
  const ids = new Set<string>();
  g.keys.forEach((k, i) => {
    if (ids.has(k.id)) err(`keys[${i}]`, `${k.id} twice`);
    ids.add(k.id);
    if (Object.keys(k.offense).length + Object.keys(k.defense).length === 0) err(`keys[${i}]`, 'sets nothing');
  });
  for (const lean of KEY_LEANS) {
    const n = g.keys.filter((k) => k.lean === lean).length;
    if (n !== 1) err('keys', `${n} keys lean ${lean} (one exactly)`);
  }
  return out;
}

/**
 * The collab materials (T12-08): keys once each; a scene's place and season exist; every setting a
 * scene uses has a level-0 outfit and a pose; R, SR and SSR each have a composition; there are SSR
 * scenes and ordinary ones; a relation is between two different main characters, once; every main
 * character's position has a unit.
 * @see docs/02_gdd.md §10.11
 */
/**
 * A word in an English description that makes a character look young (T7-28): petite, girl,
 * young-looking, teen, childlike and the like; undefined when there is none.
 * @see docs/02 (the events' rules: every main character is a 20-year-old adult)
 */
export function youthfulWord(en: string): string | undefined {
  const m = /\b(petite|girls?|girlish|young-looking|youthful|teens?|teenage|teenager|childlike|child|kid|loli|baby-faced|schoolgirl)\b/i.exec(en);
  return m?.[1];
}

export function checkCollab(c: CollabContent, mains: readonly { id: string; position: string }[]): LintIssue[] {
  const out: LintIssue[] = [];
  const err = (file: string, where: string, message: string) => out.push({ severity: 'error', file: `collab/${file}`, where, message });
  const twice = (file: string, list: string, keys: readonly string[]) =>
    keys.filter((k, i) => keys.indexOf(k) !== i).forEach((k) => err(file, `${list}.${k}`, 'the key is used twice'));
  twice('places.json', 'places', c.places.places.map((x) => x.key));
  twice('places.json', 'seasons', c.places.seasons.map((x) => x.key));
  twice('scenes.json', 'scenes', c.scenes.scenes.map((x) => x.key));
  twice('costumes.json', 'costumes', c.costumes.costumes.map((x) => x.key));
  twice('poses.json', 'poses', c.poses.poses.map((x) => x.key));
  twice('framings.json', 'framings', c.framings.framings.map((x) => x.key));
  const setting = new Map(c.places.places.map((p) => [p.key, p.setting]));
  const seasons = new Set(c.places.seasons.map((x) => x.key));
  for (const s of c.scenes.scenes) {
    if (!setting.has(s.place)) err('scenes.json', `scenes.${s.key}`, `unknown place ${s.place}`);
    if (!seasons.has(s.season)) err('scenes.json', `scenes.${s.key}`, `unknown season ${s.season}`);
  }
  if (!c.scenes.scenes.some((s) => s.ssr)) err('scenes.json', 'scenes', 'no SSR scene');
  if (!c.scenes.scenes.some((s) => !s.ssr)) err('scenes.json', 'scenes', 'no ordinary scene');
  const used = new Set(c.scenes.scenes.map((s) => setting.get(s.place)).filter((x): x is CollabPlaces['places'][number]['setting'] => x !== undefined));
  for (const st of used) {
    if (!c.costumes.costumes.some((k) => k.level === 0 && k.settings.includes(st))) err('costumes.json', 'costumes', `no level-0 outfit for the setting ${st}`);
    if (!c.poses.poses.some((p) => !p.settings || p.settings.includes(st))) err('poses.json', 'poses', `no pose for the setting ${st}`);
  }
  for (const r of ['R', 'SR', 'SSR'] as const) {
    const order = ['R', 'SR', 'SSR'];
    if (!c.framings.framings.some((f) => order.indexOf(f.minRarity) <= order.indexOf(r))) err('framings.json', 'framings', `no composition for ${r}`);
  }
  const ids = new Set(mains.map((m) => m.id));
  const pairs = new Set<string>();
  for (const r of c.pairing.relations) {
    const where = `relations.${r.a}-${r.b}`;
    if (!ids.has(r.a) || !ids.has(r.b)) err('pairing.json', where, 'a relation is between main characters');
    if (r.a === r.b) err('pairing.json', where, 'a relation needs two characters');
    const key = [r.a, r.b].sort().join('|');
    if (pairs.has(key)) err('pairing.json', where, 'the pair is listed twice');
    pairs.add(key);
  }
  for (const m of mains) if (!(m.position in c.pairing.units)) err('pairing.json', 'units', `no unit for ${m.position} (${m.id})`);
  return out;
}

/**
 * Across the built-in decks (T7-10): a deck's level is its file's and its ids' prefix; an id, a word
 * (lemma and part of speech) and a frequency rank once in all of them; every word has a rank, and the
 * ranks run up from deck to deck (A1's before A2's…), as the new cards come in by rank.
 * @see docs/02_gdd.md §10.1
 */
export function checkVocabDecks(decks: readonly { file: string; deck: VocabDeck | undefined }[]): LintIssue[] {
  const out: LintIssue[] = [];
  const ids = new Map<string, string>();
  const words = new Map<string, string>();
  const ranks = new Map<number, string>();
  let lastMax = 0;
  for (const { file, deck } of decks) {
    if (!deck) continue;
    const level = file.match(/core_([a-c][12])\.json$/)?.[1];
    // A side deck (the Paris deck, T15-06): its ranks fall among the core's (its words come in
    // between them), so they are unique in it but not after the previous deck.
    const side = !level;
    const own = new Set<number>();
    if (level && deck.cefr.toLowerCase() !== level) out.push({ severity: 'error', file, where: 'cefr', message: `the deck of ${level.toUpperCase()} says ${deck.cefr}` });
    let min = Infinity;
    let max = 0;
    for (const x of deck.items) {
      const where = `items.${x.id}`;
      if (level && !x.id.startsWith(`${level}-`)) out.push({ severity: 'error', file, where, message: `the id should start with ${level}-` });
      const w = `${x.lemma}|${x.pos}`;
      for (const [map, key, what] of [[ids, x.id, 'id'], [words, w, 'word']] as const) {
        const other = map.get(key);
        if (other && other !== file) out.push({ severity: 'error', file, where, message: `the ${what} ${key} is also in ${other}` });
        map.set(key, file);
      }
      if (x.freqRank === undefined) {
        out.push({ severity: 'error', file, where, message: 'a built-in word needs a frequency rank' });
        continue;
      }
      if (side) {
        if (own.has(x.freqRank)) out.push({ severity: 'error', file, where, message: `the rank ${x.freqRank} is used twice` });
        own.add(x.freqRank);
        continue;
      }
      const r = ranks.get(x.freqRank);
      if (r) out.push({ severity: 'error', file, where, message: `the rank ${x.freqRank} is also used in ${r}` });
      ranks.set(x.freqRank, `${file} ${x.id}`);
      min = Math.min(min, x.freqRank);
      max = Math.max(max, x.freqRank);
    }
    if (side) continue;
    if (min <= lastMax) out.push({ severity: 'error', file, where: 'items', message: `the ranks start at ${min}, not after the previous deck's ${lastMax}` });
    lastMax = Math.max(lastMax, max);
  }
  return out;
}

/** Folders of one-item-per-file content, `<folder>/<id>.json`. */
const ITEM_DIRS = {
  formations: FormationSchema,
  'plays/offense': OffPlaySchema,
  'plays/defense': DefCallSchema,
  abilities: AbilitySchema,
  characters: CharacterSchema,
  events: EventPackSchema,
} as const;
type ItemDir = keyof typeof ITEM_DIRS;

/** Id namespaces: offensive and defensive plays share one (team playbooks, docs/08 §8). */
const NAMESPACE: Record<ItemDir, string> = {
  formations: 'formations',
  'plays/offense': 'plays',
  'plays/defense': 'plays',
  abilities: 'abilities',
  characters: 'characters',
  events: 'event-packs',
};

/** Formats a Zod issue path like `routes[0].depth`. */
function formatPath(path: readonly PropertyKey[]): string {
  let s = '';
  for (const p of path) s += typeof p === 'number' ? `[${p}]` : s ? `.${String(p)}` : String(p);
  return s || '(root)';
}

/** Line and column (1-based) of a character offset. */
function lineCol(text: string, pos: number): string {
  const before = text.slice(0, pos);
  const line = before.split('\n').length;
  return `line ${line}, column ${pos - before.lastIndexOf('\n')}`;
}

/**
 * Offset of the first JSON syntax error (JSON.parse messages do not always carry one).
 * A minimal recursive-descent scanner; only called once JSON.parse has failed.
 */
function syntaxErrorAt(text: string): number {
  let i = 0;
  const ws = () => {
    while (i < text.length && ' \t\n\r'.includes(text[i]!)) i++;
  };
  const fail = (): never => {
    throw i;
  };
  const lit = (word: string) => {
    if (text.startsWith(word, i)) i += word.length;
    else fail();
  };
  const str = () => {
    if (text[i] !== '"') fail();
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === '\\') i++;
      else if (text.charCodeAt(i) < 0x20) fail();
      i++;
    }
    if (i >= text.length) fail();
    i++;
  };
  const num = () => {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) fail();
    i += m![0].length;
  };
  const value = (): void => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++;
      ws();
      if (text[i] === '}') {
        i++;
        return;
      }
      for (;;) {
        ws();
        str();
        ws();
        if (text[i] !== ':') fail();
        i++;
        value();
        ws();
        if (text[i] === ',') i++;
        else if (text[i] === '}') {
          i++;
          return;
        } else fail();
      }
    } else if (c === '[') {
      i++;
      ws();
      if (text[i] === ']') {
        i++;
        return;
      }
      for (;;) {
        value();
        ws();
        if (text[i] === ',') i++;
        else if (text[i] === ']') {
          i++;
          return;
        } else fail();
      }
    } else if (c === '"') str();
    else if (c === 't') lit('true');
    else if (c === 'f') lit('false');
    else if (c === 'n') lit('null');
    else num();
  };
  try {
    value();
    ws();
    return i < text.length ? i : text.length;
  } catch (pos) {
    return typeof pos === 'number' ? pos : 0;
  }
}

interface Parsed {
  single: Partial<Record<SingleName, unknown>>;
  items: Record<ItemDir, { path: string; data: { id: string } }[]>;
}

function classify(path: string): { single: SingleName } | { dir: ItemDir } | null {
  if (path in SINGLE_FILES) return { single: path as SingleName };
  const slash = path.lastIndexOf('/');
  const dir = path.slice(0, slash);
  if (slash > 0 && dir in ITEM_DIRS && path.endsWith('.json')) return { dir: dir as ItemDir };
  return null;
}

/**
 * Checks the whole content folder. Errors fail the lint; warnings are shown only.
 * @see docs/08 §12
 */
export function lintContent(files: readonly ContentFile[]): LintIssue[] {
  return analyze(files).issues;
}

/** Everything a match needs from content/, parsed and checked. */
export interface LoadedContent {
  readonly pack: ContentPack;
  readonly rules: RuleSet;
  readonly balance: BalanceConfig;
  readonly commentary: Commentary;
  readonly factors: FactorLabels;
  /** The measured expected points table (T1-25, `pnpm ep-table`). */
  readonly epTable: EpTable;
  /** Divisions and teams (T1-26). */
  readonly league: League;
  /** Display stats, OVR, ranks and ★ ranks (T2-01). */
  readonly ratings: Ratings;
  /** Play styles and the scheme fit (T2-02). */
  readonly archetypes: Archetypes;
  readonly schemes: Schemes;
  /** Position proficiency and conversion (T2-03). */
  readonly positions: Positions;
  /** Special abilities, one file each (T2-04). */
  readonly abilities: readonly AbilityDef[];
  /** Player generation (T2-11). */
  readonly generation: Generation;
  /** Growth, decline, retirement, condition, fatigue, morale, popularity (T4-03). */
  readonly development: Development;
  /** Cap, market value, contracts (T4-05). */
  readonly economy: Economy;
  /** Scouting, the class of prospects, the draft (T4-08). */
  readonly draft: Draft;
  /** Income, expenses, loans, facilities (T4-10). */
  readonly finance: Finance;
  /** Coaches and scouts (T4-11). */
  readonly staff: Staff;
  /** Epiphany, promotion, awakening, loss of abilities (T4-12). */
  readonly abilityGrowth: AbilityGrowth;
  /** The generated decade, the Hall of Fame, other clubs (T4-13). */
  readonly history: History;
  /** The expansion club's start (ADR-008, T6-01). */
  readonly expansion: Expansion;
  readonly calendar: Calendar;
  /** Unique characters (docs/02 §11.7, T6-01 / T6-08). */
  readonly characters: readonly CharacterDef[];
  /** Events, from every pack (docs/02 §11.8, T6-09). */
  readonly events: readonly EventDef[];
  readonly relationship: Relationship;
  /** The learning partner's lines (T9-01). */
  readonly partnerLines: PartnerLines;
  readonly press: Press;
  readonly goals: Goals;
  /** Decision cards (T21-06). */
  readonly decisions: Decisions;
  readonly relations: CharacterRelations;
  readonly dates: Dates;
  /** Memorial prompts (docs/11 §5.3, T6-13). */
  readonly memorials: MemorialPrompts;
  /** Outfits (docs/02 §11.3, T6-15). */
  readonly costumes: Costumes;
  /** Collab art materials (docs/02 §10.11, T12-08). */
  readonly collab: CollabContent;
  /** The intimate spots (docs/02 §11.13, ADR-018). */
  readonly venues: Venues;
  /** The intimate spots' scene templates (T13-02). */
  readonly sceneLines: SceneLines;
  /** The study session's lines (T17-04). */
  readonly studyLines: StudyLines;
  /** Her line on the home (T18-03). */
  readonly homeLines: HomeLines;
  /** The match day's lines (T20-01). */
  readonly matchdayLines: MatchdayLines;
  /** 「今日の鍵」 (T20-01). */
  readonly gameplanKeys: GameplanKeys;
  /** 見どころ観戦 (T20-02). */
  readonly matchHighlights: MatchHighlights;
}

/** The collab materials (content/collab/, T12-08). */
export interface CollabContent {
  readonly places: CollabPlaces;
  readonly scenes: CollabScenes;
  readonly costumes: CollabCostumes;
  readonly poses: CollabPoses;
  readonly framings: CollabFramings;
  readonly pairing: CollabPairing;
}

/**
 * Parses the content folder, throwing when content-lint finds an error (warnings are fine).
 * Used by tools and tests; the app loads content the same way.
 * @see docs/08 §12
 */
export function loadContent(files: readonly ContentFile[]): LoadedContent {
  const { issues, loaded } = analyze(files);
  const errors = issues.filter((i) => i.severity === 'error');
  if (errors.length > 0 || !loaded) {
    const shown = errors.slice(0, 10).map((i) => `${i.file} ${i.where}: ${i.message}`);
    throw new Error(`content has errors (run pnpm content:lint):\n${shown.join('\n')}`);
  }
  return loaded;
}

function analyze(files: readonly ContentFile[]): {
  issues: LintIssue[];
  loaded: LoadedContent | null;
} {
  const out: LintIssue[] = [];
  const error = (file: string, where: string, message: string) =>
    out.push({ severity: 'error', file, where, message });
  const parsed: Parsed = {
    single: {},
    items: { formations: [], 'plays/offense': [], 'plays/defense': [], abilities: [], characters: [], events: [] },
  };

  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const kind = classify(f.path);
    if (!kind) {
      const places = [
        ...Object.keys(SINGLE_FILES),
        ...Object.keys(ITEM_DIRS).map((d) => `${d}/*.json`),
      ];
      error(
        f.path,
        '(file)',
        `no schema for this location (expected one of: ${places.join(', ')})`,
      );
      continue;
    }
    let json: unknown;
    try {
      json = JSON.parse(f.text);
    } catch {
      error(f.path, '(json)', `invalid JSON at ${lineCol(f.text, syntaxErrorAt(f.text))}`);
      continue;
    }
    const schema: z.ZodType = 'single' in kind ? SINGLE_FILES[kind.single] : ITEM_DIRS[kind.dir];
    const r = schema.safeParse(json);
    if (!r.success) {
      for (const issue of r.error.issues) error(f.path, formatPath(issue.path), issue.message);
      continue;
    }
    if ('single' in kind) parsed.single[kind.single] = r.data;
    else parsed.items[kind.dir].push({ path: f.path, data: r.data as { id: string } });
  }

  for (const name of Object.keys(SINGLE_FILES) as SingleName[]) {
    if (!files.some((f) => f.path === name)) error(name, '(file)', 'missing required file');
  }

  // File name = id, and ids unique per namespace across files.
  const owners = new Map<string, string>();
  for (const dir of Object.keys(ITEM_DIRS) as ItemDir[]) {
    for (const { path, data } of parsed.items[dir]) {
      const stem = path.slice(dir.length + 1, -'.json'.length);
      if (stem !== data.id)
        error(path, 'id', `id "${data.id}" does not match the file name "${stem}.json"`);
    }
  }
  for (const dir of (Object.keys(ITEM_DIRS) as ItemDir[]).sort()) {
    for (const { path, data } of parsed.items[dir]) {
      const key = `${NAMESPACE[dir]}:${data.id}`;
      const owner = owners.get(key);
      if (owner) error(path, 'id', `id "${data.id}" is also used by ${owner}`);
      else owners.set(key, path);
    }
  }

  if (out.length > 0) {
    out.push({
      severity: 'warning',
      file: '(content)',
      where: '(cross-file)',
      message: 'cross-file checks skipped until the errors above are fixed',
    });
    return { issues: out, loaded: null };
  }

  const coverages = parsed.single['coverages.json'] as CoveragesFile;
  const items = <T>(dir: ItemDir) => parsed.items[dir].map((i) => i.data as T);
  const pack: ContentPack = {
    formations: items<Formation>('formations'),
    fronts: (parsed.single['fronts.json'] as FrontsFile).fronts,
    routes: (parsed.single['routes.json'] as RoutesFile).routes,
    roles: coverages.roles,
    coverages: coverages.coverages,
    runConcepts: (parsed.single['run_concepts.json'] as RunConceptsFile).concepts,
    offPlays: items<OffPlay>('plays/offense'),
    defCalls: items<DefCall>('plays/defense'),
  };
  const loaded: LoadedContent = {
    pack,
    rules: parsed.single['rules.json'] as RuleSet,
    balance: parsed.single['balance.json'] as BalanceConfig,
    commentary: parsed.single['commentary.ja.json'] as Commentary,
    factors: parsed.single['factors.ja.json'] as FactorLabels,
    epTable: parsed.single['ep_table.json'] as EpTable,
    league: parsed.single['league.json'] as League,
    ratings: parsed.single['ratings.json'] as Ratings,
    archetypes: parsed.single['archetypes.json'] as Archetypes,
    generation: parsed.single['generation.json'] as Generation,
    development: parsed.single['development.json'] as Development,
    economy: parsed.single['economy.json'] as Economy,
    draft: parsed.single['draft.json'] as Draft,
    finance: parsed.single['finance.json'] as Finance,
    staff: parsed.single['staff.json'] as Staff,
    abilityGrowth: parsed.single['ability_growth.json'] as AbilityGrowth,
    history: parsed.single['history.json'] as History,
    schemes: parsed.single['schemes.json'] as Schemes,
    positions: parsed.single['positions.json'] as Positions,
    abilities: items<AbilityDef>('abilities'),
    expansion: parsed.single['expansion.json'] as Expansion,
    calendar: parsed.single['calendar.json'] as Calendar,
    characters: items<CharacterDef>('characters'),
    events: items<EventPack>('events').flatMap((p) => p.events),
    relationship: parsed.single['relationship.json'] as Relationship,
    partnerLines: parsed.single['partner_lines.json'] as PartnerLines,
    press: parsed.single['press.json'] as Press,
    goals: parsed.single['goals.json'] as Goals,
    decisions: parsed.single['decisions.json'] as Decisions,
    relations: parsed.single['character_relations.json'] as CharacterRelations,
    dates: parsed.single['dates.json'] as Dates,
    memorials: parsed.single['memorial_prompts.json'] as MemorialPrompts,
    costumes: parsed.single['costumes.json'] as Costumes,
    collab: {
      places: parsed.single['collab/places.json'] as CollabPlaces,
      scenes: parsed.single['collab/scenes.json'] as CollabScenes,
      costumes: parsed.single['collab/costumes.json'] as CollabCostumes,
      poses: parsed.single['collab/poses.json'] as CollabPoses,
      framings: parsed.single['collab/framings.json'] as CollabFramings,
      pairing: parsed.single['collab/pairing.json'] as CollabPairing,
    },
    venues: parsed.single['scenes/venues.json'] as Venues,
    sceneLines: parsed.single['scenes/lines.json'] as SceneLines,
    studyLines: parsed.single['learning/study_lines.json'] as StudyLines,
    homeLines: parsed.single['stage/home_lines.json'] as HomeLines,
    matchdayLines: parsed.single['stage/matchday_lines.json'] as MatchdayLines,
    gameplanKeys: parsed.single['gameplan_keys.json'] as GameplanKeys,
    matchHighlights: parsed.single['match_highlights.json'] as MatchHighlights,
  };
  // finance.json (T4-10): a market for every club, and only for clubs.
  const clubs = new Set(loaded.league.teams.map((t) => t.id));
  const marketIssues = [
    ...[...clubs].filter((id) => loaded.finance.markets[id] === undefined).map((id) => `no market for ${id}`),
    ...Object.keys(loaded.finance.markets).filter((id) => !clubs.has(id)).map((id) => `market for unknown club ${id}`),
  ].map((message) => ({ severity: 'error' as const, file: 'finance.json', where: 'markets', message }));
  // upgradeTo (T4-12, docs/04 §12 ⑤⑥): an ability one rarity up that shares a position.
  const ladder = ['UNCOMMON', 'RARE', 'ELITE', 'LEGENDARY'];
  const byId = new Map(loaded.abilities.map((a) => [a.id, a]));
  const lineIssues = loaded.abilities.flatMap((a) => {
    if (!a.upgradeTo) return [];
    const to = byId.get(a.upgradeTo);
    const msg = !to
      ? `upgradeTo unknown ability ${a.upgradeTo}`
      : ladder.indexOf(to.rarity) !== ladder.indexOf(a.rarity) + 1
        ? `upgradeTo ${to.id} is not one rarity up`
        : !to.positions.some((p) => a.positions.includes(p))
          ? `upgradeTo ${to.id} shares no position`
          : undefined;
    return msg ? [{ severity: 'error' as const, file: `abilities/${a.id}.json`, where: 'upgradeTo', message: msg }] : [];
  });
  // Characters (ADR-008): a club of the league or the user's, unique names; the departed club is not a club.
  const charIssues = [
    ...loaded.characters
      .filter((ch) => ch.team !== 'USER' && !clubs.has(ch.team))
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'team', message: `unknown club ${ch.team}` })),
    ...loaded.characters
      .filter((ch) => (ch.role === 'MAIN') !== (ch.team === 'USER'))
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'role', message: 'MAIN characters are the user club\'s, RIVAL ones another club\'s' })),
    // T6-08: a main character has a starting OVR; a rival's main character is a MAIN one; a rival's
    // position is not her own main character's (ADR-011); the user's club is not a rival's.
    ...loaded.characters
      .filter((ch) => ch.role === 'MAIN' && ch.looks.en === undefined)
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'looks.en', message: 'a MAIN character needs her looks in English (the memorial prompts)' })),
    // T7-28: the prompts never make her look young (every main is a 20-year-old adult, docs/02).
    ...loaded.characters
      .filter((ch) => ch.role === 'MAIN' && youthfulWord(ch.looks.en ?? '') !== undefined)
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'looks.en', message: `a word that makes her look young: ${youthfulWord(ch.looks.en ?? '')}` })),
    ...loaded.characters
      .filter((ch) => ch.jersey !== undefined && loaded.characters.some((o) => o.id !== ch.id && o.role === 'MAIN' && o.jersey === ch.jersey))
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'jersey', message: `number ${ch.jersey} is another main character's` })),
    ...loaded.characters
      .filter((ch) => ch.role === 'MAIN' && ch.ovr === undefined)
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'ovr', message: 'a MAIN character needs a starting OVR' })),
    ...loaded.characters
      .filter((ch) => ch.rivalOf !== undefined && !loaded.characters.some((m) => m.id === ch.rivalOf && m.role === 'MAIN'))
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'rivalOf', message: `${ch.rivalOf} is not a MAIN character` })),
    // A rival is not at the position of the main character she is the rival of (T7-12: the
    // fifteen mains share positions with the rivals of other clubs, ADR-011).
    ...loaded.characters
      .filter((ch) => ch.role === 'RIVAL' && loaded.characters.some((m) => m.id === ch.rivalOf && m.position === ch.position))
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'position', message: `${ch.position} is her main character's position` })),
    // Signature abilities (T7-12): a character's own is a signature ability of her position, and
    // each signature ability is exactly one character's; no upgrade line leads into or out of one.
    ...loaded.characters
      .filter((ch) => ch.ability !== undefined && !loaded.abilities.some((a) => a.id === ch.ability && a.signature && a.positions.includes(ch.position)))
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'ability', message: `${ch.ability} is not a signature ability of ${ch.position}` })),
    ...loaded.abilities
      .filter((a) => a.signature && loaded.characters.filter((ch) => ch.ability === a.id).length !== 1)
      .map((a) => ({ file: `abilities/${a.id}.json`, where: 'signature', message: 'a signature ability belongs to exactly one character' })),
    ...loaded.abilities
      .filter((a) => (a.signature && a.upgradeTo !== undefined) || (a.upgradeTo !== undefined && byId.get(a.upgradeTo)?.signature))
      .map((a) => ({ file: `abilities/${a.id}.json`, where: 'upgradeTo', message: 'no upgrade line into or out of a signature ability' })),
    ...loaded.characters
      .filter((ch) => ch.role === 'RIVAL' && loaded.league.teams.find((t) => t.id === ch.team)?.user)
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'team', message: 'a rival plays for another club' })),
    // Other stage weights (T7-25): MAIN characters, lighter than the lead.
    ...Object.entries(loaded.relationship.stageWeights)
      .filter(([id, w]) => !loaded.characters.some((m) => m.id === id && m.role === 'MAIN') || id === loaded.relationship.lead.character || w >= loaded.relationship.lead.stageWeight)
      .map(([id]) => ({ file: 'relationship.json', where: `stageWeights.${id}`, message: 'a MAIN character other than the lead, lighter than the lead' })),
    // The lead character (ADR-011): a MAIN one, and her opening event exists with her as A.
    // partner_lines.json (T9-01): each set is a French-speaking character's (or `default`).
    ...Object.keys(loaded.partnerLines.sets)
      .filter((id) => id !== 'default' && !loaded.characters.some((c) => c.id === id && c.nativeLang === 'fr'))
      .map((id) => ({ file: 'partner_lines.json', where: `sets.${id}`, message: `${id} is not a French-speaking character` })),
    ...(loaded.characters.some((m) => m.id === loaded.relationship.lead.character && m.role === 'MAIN')
      ? []
      : [{ file: 'relationship.json', where: 'lead.character', message: `${loaded.relationship.lead.character} is not a MAIN character` }]),
    ...(loaded.events.some((e) => e.id === loaded.relationship.lead.openingEvent && e.cast.some((x) => x.role === 'A' && 'char' in x && x.char === loaded.relationship.lead.character))
      ? []
      : [{ file: 'relationship.json', where: 'lead.openingEvent', message: `${loaded.relationship.lead.openingEvent} is not an event with the lead as A` }]),
    ...(clubs.has(loaded.expansion.departed.id)
      ? [{ file: 'expansion.json', where: 'departed.id', message: `${loaded.expansion.departed.id} is a club of league.json` }]
      : []),
    ...(isRealNickname(loaded.expansion.departed.nickname)
      ? [{ file: 'expansion.json', where: 'departed.nickname', message: 'a real team\'s nickname' }]
      : []),
    ...(loaded.expansion.start.min >= loaded.expansion.start.max ? [{ file: 'expansion.json', where: 'start.min', message: 'start.min must be under start.max' }] : []),
    // ADR-010: the main characters start at the young club's age (their content age is that age).
    ...loaded.characters
      .filter((ch) => ch.role === 'MAIN' && ch.age !== loaded.expansion.start.age)
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'age', message: `a main character is ${loaded.expansion.start.age} at the start` })),
  ].map((x) => ({ severity: 'error' as const, ...x }));
  // Every club's city in a climate zone (T6-04); every zone known.
  const climate = loaded.calendar.climate;
  const climateIssues = [
    ...loaded.league.teams
      .filter((t) => !climate.clubs[t.id])
      .map((t) => ({ file: 'calendar.json', where: `climate.clubs.${t.id}`, message: 'the club has no climate zone', severity: 'error' as const })),
    ...Object.entries(climate.clubs)
      .filter(([, z]) => !climate.zones[z])
      .map(([id, z]) => ({ file: 'calendar.json', where: `climate.clubs.${id}`, message: `unknown zone ${z}`, severity: 'error' as const })),
  ];
  const eventIssues = checkEvents(
    parsed.items.events.flatMap((p) => (p.data as unknown as EventPack).events.map((event) => ({ pack: p.data.id, event }))),
    loaded.characters,
  );
  // A talk is with the one on the stage, a main character (T6-19): its role A is one.
  const mains = new Set(loaded.characters.filter((ch) => ch.role === 'MAIN').map((ch) => ch.id));
  const talkIssues = loaded.events
    .filter((e) => e.trigger === 'TALK' || e.trigger === 'LEARNING')
    .filter((e) => {
      const a = e.cast.find((c) => c.role === 'A');
      return a !== undefined && ('char' in a ? !mains.has(a.char) : a.where.unique === false);
    })
    .map((e) => ({ severity: 'error' as const, file: 'events', where: e.id, message: 'a talk is with a main character on the stage: role A can never be cast' }));
  // The outings (T6-10): unique spots; the characters' liked and disliked spots exist.
  const spotIds = loaded.dates.spots.map((x) => x.id);
  // A message's invite (T15-04): the spot exists; an intimate spot's tier is within the event's fan service.
  const inviteIssues = loaded.events.flatMap((e) => {
    const inv = e.message?.invite;
    if (!inv) return [];
    if (inv.kind === 'OUTING')
      return spotIds.includes(inv.spot) ? [] : [{ severity: 'error' as const, file: 'events', where: `${e.id}.message.invite`, message: `unknown spot ${inv.spot}` }];
    const v = loaded.venues.venues.find((x) => x.id === inv.venue);
    if (!v) return [{ severity: 'error' as const, file: 'events', where: `${e.id}.message.invite`, message: `unknown intimate spot ${inv.venue}` }];
    return e.fanService < v.tier ? [{ severity: 'error' as const, file: 'events', where: `${e.id}.message.invite`, message: `an invite to ${v.id} needs fan service ${v.tier}` }] : [];
  });
  const dateIssues = [
    ...spotIds.filter((id, i) => spotIds.indexOf(id) !== i).map((id) => ({ file: 'dates.json', where: `spots.${id}`, message: 'the spot id is used twice' })),
    ...loaded.characters.flatMap((ch) =>
      [...(ch.dateLikes ?? []), ...(ch.dateDislikes ?? [])]
        .filter((id) => !spotIds.includes(id))
        .map((id) => ({ file: `characters/${ch.id}.json`, where: 'dateLikes', message: `unknown spot ${id}` })),
    ),
    // The topics' genres she likes (T15-08): every main character has 2–3, none twice.
    ...loaded.characters
      .filter((ch) => ch.role === 'MAIN' && !ch.topicLikes)
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'topicLikes', message: 'a main character needs 2–3 topic genres she likes' })),
    ...loaded.characters
      .filter((ch) => (ch.topicLikes ?? []).some((g, i, a) => a.indexOf(g) !== i))
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'topicLikes', message: 'a genre is liked twice' })),
    ...loaded.characters
      .filter((ch) => (ch.dateLikes ?? []).some((id) => (ch.dateDislikes ?? []).includes(id)))
      .map((ch) => ({ file: `characters/${ch.id}.json`, where: 'dateDislikes', message: 'a spot both liked and disliked' })),
    // The intimate spots (ADR-018): one facility room a level 1–4; the outside ones take no level; a taken-over spot exists; a place of the stage.
    ...loaded.venues.venues.flatMap((v) => [
      ...(v.place === 'FACILITY' && v.facilityLevel === undefined ? [{ file: 'scenes/venues.json', where: `venues.${v.id}`, message: 'a facility room needs its facilityLevel' }] : []),
      ...(v.place === 'OUTSIDE' && v.facilityLevel !== undefined ? [{ file: 'scenes/venues.json', where: `venues.${v.id}`, message: 'an outside spot takes no facilityLevel' }] : []),
      ...(v.spot !== undefined && !spotIds.includes(v.spot) ? [{ file: 'scenes/venues.json', where: `venues.${v.id}`, message: `unknown spot ${v.spot}` }] : []),
      ...(!(EVENT_LOCATIONS as readonly string[]).includes(v.location) ? [{ file: 'scenes/venues.json', where: `venues.${v.id}`, message: `unknown place ${v.location}` }] : []),
    ]),
    ...[1, 2, 3, 4]
      .filter((l) => loaded.venues.venues.filter((v) => v.facilityLevel === l).length !== 1)
      .map((l) => ({ file: 'scenes/venues.json', where: 'venues', message: `the recovery facility needs exactly one room at level ${l}` })),
    ...checkSceneLines(loaded.venues, loaded.sceneLines),
    ...checkStudyLines(loaded.studyLines, loaded.characters.filter((c) => c.role === 'MAIN').map((c) => c.id)),
    ...checkHomeLines(loaded.homeLines, loaded.characters.filter((c) => c.role === 'MAIN').map((c) => c.id)),
    ...checkMatchdayLines(loaded.matchdayLines),
    ...checkGameplanKeys(loaded.gameplanKeys),
    ...loaded.venues.venues.map((v) => v.id).filter((id, i, a) => a.indexOf(id) !== i).map((id) => ({ file: 'scenes/venues.json', where: `venues.${id}`, message: 'the spot is listed twice' })),
  ].map((x) => ({ severity: 'error' as const, ...x }));
  // The asset vocabulary (docs/12 §2): its places are the game's, its near places and moods its own.
  const av = parsed.single['assets/vocabulary.json'] as AssetVocabulary;
  const assetIssues = [
    ...EVENT_LOCATIONS.filter((l) => !av.bg.locations.includes(l)).map((l) => ({ where: 'bg.locations', message: `the place ${l} is missing` })),
    ...av.bg.locations.filter((l) => !(EVENT_LOCATIONS as readonly string[]).includes(l)).map((l) => ({ where: 'bg.locations', message: `${l} is not a place of the game` })),
    ...Object.entries(av.bg.near)
      .filter(([a, b]) => !av.bg.locations.includes(a) || !av.bg.locations.includes(b))
      .map(([a]) => ({ where: `bg.near.${a}`, message: 'unknown place' })),
    ...Object.entries(av.bgm.nearMoods)
      .filter(([a, b]) => !av.bgm.moods.includes(a) || b.some((m) => !av.bgm.moods.includes(m)))
      .map(([a]) => ({ where: `bgm.nearMoods.${a}`, message: 'unknown mood' })),
  ].map((x) => ({ severity: 'error' as const, file: 'assets/vocabulary.json', ...x }));
  // The feel of the moments (T18-01): every sound a synthesized effect or a jingle event.
  const feelIssues = checkFeel(parsed.single['ui/feel.json'] as Feel, av.jingle.events).map((x) => ({ severity: 'error' as const, ...x }));
  // costumes.json (T6-15): ids once each; an event outfit given by an event is one unlocked by events.
  const outfitIds = loaded.costumes.outfits.map((o) => o.id);
  const eventOutfits = new Set(loaded.costumes.outfits.filter((o) => o.unlock.type === 'EVENT').map((o) => o.id));
  const costumeIssues = [
    ...outfitIds.filter((id, i) => outfitIds.indexOf(id) !== i).map((id) => ({ file: 'costumes.json', where: `outfits.${id}`, message: 'the outfit id is used twice' })),
    ...loaded.events.flatMap((e) =>
      [...(e.effects ?? []), ...e.choices.flatMap((c) => c.effects ?? [])]
        .filter((x) => x.type === 'COSTUME' && !eventOutfits.has(x.outfit))
        .map((x) => ({ file: 'events', where: e.id, message: `the outfit ${x.type === 'COSTUME' ? x.outfit : ''} is not one events give (costumes.json, unlock EVENT)` })),
    ),
  ].map((x) => ({ severity: 'error' as const, ...x }));
  // glossary.ja.json (T7-04): ids and terms once each.
  const glossary = parsed.single['glossary.ja.json'] as Glossary | undefined;
  const termIds = glossary?.terms.map((x) => x.id) ?? [];
  const termNames = glossary?.terms.flatMap((x) => [x.term, ...(x.aliases ?? [])]) ?? [];
  const glossaryIssues = [
    ...termIds.filter((id, i) => termIds.indexOf(id) !== i).map((id) => ({ where: `terms.${id}`, message: 'the term id is used twice' })),
    ...termNames.filter((n, i) => termNames.indexOf(n) !== i).map((n) => ({ where: n, message: 'the term (or alias) is used twice' })),
  ].map((x) => ({ severity: 'error' as const, file: 'glossary.ja.json', ...x }));
  // The messages' words (T15-05): in a deck, in the text, mostly A1–A2.
  const messageWordIssues = checkMessageWords(
    parsed.items.events.flatMap((p) => (p.data as unknown as EventPack).events.map((event) => ({ pack: p.data.id, event }))),
    VOCAB_DECKS.map((f) => parsed.single[f] as VocabDeck | undefined),
  );
  const vocabIssues = [
    ...checkVocabDecks(VOCAB_DECKS.map((f) => ({ file: f, deck: parsed.single[f] as VocabDeck | undefined }))),
    ...checkParisDeck(
      parsed.single['vocab/paris.json'] as VocabDeck | undefined,
      (parsed.single['dates.json'] as Dates | undefined)?.spots.map((x) => x.id) ?? [],
      (parsed.single['learning.json'] as { paris?: { initialOpen: string[] } } | undefined)?.paris?.initialOpen ?? [],
    ),
  ];
  // The relation map (T22-02): main characters only, each pair once, everyone with two ties or more.
  const relationIssues = checkRelations(loaded.relations, [...mains].sort()).map((x) => ({ severity: 'error' as const, file: 'character_relations.json', ...x }));
  return { issues: [...checkContentRefs(pack), ...findUnusedContent(pack), ...marketIssues, ...lineIssues, ...charIssues, ...climateIssues, ...eventIssues, ...talkIssues, ...relationIssues, ...inviteIssues, ...assetIssues, ...feelIssues, ...dateIssues, ...costumeIssues, ...checkCollab(loaded.collab, loaded.characters.filter((ch) => ch.role === 'MAIN')), ...glossaryIssues, ...vocabIssues, ...messageWordIssues, ...(loaded.press ? checkPress(loaded.press).map((x) => ({ severity: 'error' as const, ...x })) : []), ...findOldSetting(files)], loaded };
}

/**
 * The press conference's questions (T15-09): ids once; exactly one answer fits; only `{opp}`,
 * `{player}`, `{score}`, and `{player}` only in a player question (which names her); French
 * typography (a space before ? ! : ;); enough for three different questions after every result.
 * @see docs/02 §10.12 の7
 */
export function checkPress(press: Press): { file: string; where: string; message: string }[] {
  const out: { file: string; where: string; message: string }[] = [];
  const add = (where: string, message: string) => out.push({ file: 'press.json', where, message });
  const ids = press.questions.map((q) => q.id);
  ids.filter((id, i) => ids.indexOf(id) !== i).forEach((id) => add(id, 'the id is used twice'));
  for (const q of press.questions) {
    const right = q.answers.filter((a) => a.right).length;
    if (right !== 1) add(q.id, `${right} answers fit (one must)`);
    const texts = [q.textFr, q.textJa, ...q.answers.flatMap((a) => [a.textFr, a.textJa])];
    for (const t of texts) {
      for (const m of t.matchAll(/\{([a-z]+)\}/g)) if (!(PRESS_SLOTS as readonly string[]).includes(m[1]!)) add(q.id, `unknown slot {${m[1]}}`);
      if (!q.player && t.includes('{player}')) add(q.id, '{player} in a question that is not about a player');
    }
    if (q.player && !q.textFr.includes('{player}')) add(q.id, 'a player question names {player}');
    for (const t of [q.textFr, ...q.answers.map((a) => a.textFr)]) if (/[^\s][?!;:](\s|$)/.test(t.replace(/\{[a-z]+\}/g, 'x'))) add(q.id, `French typography: a space before ? ! : ; in "${t}"`);
  }
  for (const r of ['WIN', 'LOSS', 'TIE'] as const) {
    const general = press.questions.filter((q) => !q.player && (q.when === r || q.when === 'ANY')).length;
    const player = press.questions.filter((q) => q.player && (q.when === r || q.when === 'ANY')).length;
    if (general < 3) add(r, `only ${general} questions without a player after ${r}`);
    if (player < 1) add(r, `no player question after ${r}`);
  }
  return out;
}
