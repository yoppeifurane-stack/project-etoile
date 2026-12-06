/**
 * The prompt helper (docs/11 §5.2; T3-13): the text the user copies into an outside image
 * generator. The game only writes the text; it never sends it anywhere (CLAUDE.md rule 8).
 * Every prompt says "adult woman" and an age of 20 or more (docs/11 §8), even with a user
 * template that leaves it out. The words are prompt vocabulary (output, not UI text), kept here in
 * English and Japanese.
 * @see docs/11_art_pipeline.md §5.2, §8
 */
import type { Appearance } from '../portrait/appearance.ts';
import type { ExpressionCode, OutfitCode } from './filename.ts';

export type PromptLang = 'en' | 'ja';
export type PromptSlot = 'MAIN' | 'ICON' | 'CARD' | 'STAND';

/** A template (art.db `prompt_templates`); the built-in ones have negative ids. */
export interface PromptTemplate {
  readonly id: number;
  readonly name: string;
  /** null = every slot. */
  readonly slot: PromptSlot | null;
  readonly lang: PromptLang;
  readonly body: string;
  readonly isDefault: boolean;
}

/** docs/11 §5.2 (the English one as written there). */
export const DEFAULT_TEMPLATES: readonly PromptTemplate[] = [
  {
    id: -1,
    name: 'Standard (English)',
    slot: null,
    lang: 'en',
    isDefault: true,
    body: [
      '{team_style}',
      'adult woman, {age} years old, professional American football {position_en},',
      '{hair_length} {hair_style} {hair_color} hair, {eye_color} eyes, {skin_tone} skin, {build} build, {features},',
      'wearing {team_name} {uniform_type} uniform in {color_primary} and {color_secondary}, {uniform_note}, jersey number {number}, {helmet},',
      '{expression}, {personality_hint}, {memo},',
      '{framing}',
    ].join('\n'),
  },
  {
    id: -2,
    name: '標準（日本語）',
    slot: null,
    lang: 'ja',
    isDefault: true,
    body: [
      '{team_style}',
      '成人女性、{age}歳、プロのアメリカンフットボール選手（{position}）、',
      '{hair_length}の{hair_style}、{hair_color}の髪、{eye_color}の目、{skin_tone}の肌、{build}体型、{features}、',
      '{team_name}の{uniform_type}（{color_primary}と{color_secondary}）、{uniform_note}、背番号{number}、{helmet}、',
      '{expression}、{personality_hint}、{memo}、',
      '{framing}',
    ].join('\n'),
  },
];

type Words = Readonly<Record<string, string>>;
type Vocab = Readonly<Record<PromptLang, Words>>;

const POSITION: Vocab = {
  en: {
    QB: 'quarterback', RB: 'running back', FB: 'fullback', WR: 'wide receiver', TE: 'tight end',
    OL: 'offensive lineman', DT: 'defensive tackle', DE: 'defensive end', OLB: 'outside linebacker',
    ILB: 'inside linebacker', CB: 'cornerback', S: 'safety', K: 'kicker', P: 'punter',
  },
  ja: {
    QB: 'クォーターバック', RB: 'ランニングバック', FB: 'フルバック', WR: 'ワイドレシーバー',
    TE: 'タイトエンド', OL: 'オフェンスライン', DT: 'ディフェンシブタックル', DE: 'ディフェンシブエンド',
    OLB: 'アウトサイドラインバッカー', ILB: 'インサイドラインバッカー', CB: 'コーナーバック',
    S: 'セーフティ', K: 'キッカー', P: 'パンター',
  },
}; // prettier-ignore

const HAIR_COLOR: Vocab = {
  en: {
    BLACK: 'black', DARK_BROWN: 'dark brown', BROWN: 'brown', CHESTNUT: 'chestnut', AUBURN: 'auburn',
    RED: 'red', COPPER: 'copper', DARK_BLONDE: 'dark blonde', BLONDE: 'blonde',
    PLATINUM: 'platinum blonde', ASH: 'ash gray', PINK: 'pastel pink',
  },
  ja: {
    BLACK: '黒', DARK_BROWN: 'ダークブラウン', BROWN: 'ブラウン', CHESTNUT: '栗色', AUBURN: '赤褐色',
    RED: '赤', COPPER: '銅色', DARK_BLONDE: 'ダークブロンド', BLONDE: 'ブロンド',
    PLATINUM: 'プラチナブロンド', ASH: 'アッシュグレー', PINK: 'パステルピンク',
  },
}; // prettier-ignore

const HAIR_STYLE: Vocab = {
  en: {
    PIXIE: 'pixie cut', BOB: 'bob', STRAIGHT: 'straight', WAVY: 'wavy', CURLY: 'curly', AFRO: 'afro',
    PONYTAIL: 'ponytail', HIGH_PONYTAIL: 'high ponytail', BUN: 'bun', BRAID: 'single braid',
    TWIN_BRAIDS: 'twin braids', SIDE_SWEPT: 'side-swept', TWIN_TAILS: 'low twin tails',
  },
  ja: {
    PIXIE: 'ベリーショート', BOB: 'ボブ', STRAIGHT: 'ストレート', WAVY: 'ウェーブ', CURLY: 'カール',
    AFRO: 'アフロ', PONYTAIL: 'ポニーテール', HIGH_PONYTAIL: 'ハイポニーテール', BUN: 'お団子',
    BRAID: '三つ編み', TWIN_BRAIDS: '二つ結びの三つ編み', SIDE_SWEPT: '流し前髪', TWIN_TAILS: '低い二つ結び',
  },
}; // prettier-ignore

const HAIR_LENGTH: Vocab = {
  en: { SHORT: 'short', MEDIUM: 'medium-length', LONG: 'long' },
  ja: { SHORT: 'ショート', MEDIUM: 'ミディアム', LONG: 'ロング' },
};

const EYE: Vocab = {
  en: {
    DARK_BROWN: 'dark brown', BROWN: 'brown', HAZEL: 'hazel', AMBER: 'amber', GREEN: 'green',
    BLUE: 'blue', GRAY: 'gray',
  },
  ja: {
    DARK_BROWN: 'こげ茶', BROWN: '茶色', HAZEL: 'ヘーゼル', AMBER: '琥珀色', GREEN: '緑',
    BLUE: '青', GRAY: 'グレー',
  },
}; // prettier-ignore

const SKIN: Readonly<Record<PromptLang, readonly string[]>> = {
  en: ['very fair', 'fair', 'light', 'light-medium', 'medium', 'olive', 'tan', 'brown', 'dark brown', 'deep dark'],
  ja: ['とても色白', '色白', '明るい色', 'やや明るい色', '中間色', 'オリーブ色', '小麦色', '褐色', '濃い褐色', 'とても濃い褐色'],
}; // prettier-ignore

const BUILD: Vocab = {
  en: { SLIM: 'slim athletic', ATHLETIC: 'athletic', STRONG: 'strong muscular', HEAVY: 'powerful heavy' },
  ja: { SLIM: 'しなやかな', ATHLETIC: '引き締まった', STRONG: '筋肉質の', HEAVY: 'がっしりした' },
}; // prettier-ignore

const FEATURE: Vocab = {
  en: {
    GLASSES: 'glasses', SPORT_GLASSES: 'sports goggles', EARRINGS: 'small earrings',
    HEADBAND: 'headband', EYE_BLACK: 'eye black', NOSE_STRIP: 'nasal strip', HAIR_CLIP: 'hair clip',
    EAR_CUFF: 'ear cuff', FRECKLES: 'freckles', BEAUTY_MARK: 'beauty mark',
  },
  ja: {
    GLASSES: '眼鏡', SPORT_GLASSES: 'スポーツゴーグル', EARRINGS: '小さなピアス',
    HEADBAND: 'ヘッドバンド', EYE_BLACK: 'アイブラック', NOSE_STRIP: '鼻のテープ', HAIR_CLIP: 'ヘアクリップ',
    EAR_CUFF: 'イヤーカフ', FRECKLES: 'そばかす', BEAUTY_MARK: 'ほくろ',
  },
}; // prettier-ignore

const EXPRESSION: Vocab = {
  en: {
    NORMAL: 'calm natural expression', SMILE: 'warm smile', SERIOUS: 'serious focused look',
    FRUSTRATED: 'frustrated expression, biting her lip', SHY: 'shy, slightly blushing',
    SURPRISED: 'surprised expression',
  },
  ja: {
    NORMAL: '自然で落ち着いた表情', SMILE: '柔らかな笑顔', SERIOUS: '真剣で集中した表情',
    FRUSTRATED: '悔しそうに唇をかむ表情', SHY: '少し照れた表情', SURPRISED: '驚いた表情',
  },
}; // prettier-ignore

/** docs/11 §5.2 {personality_hint}. */
const PERSONALITY: Vocab = {
  en: {
    LEADER: 'confident, composed', FIERY: 'fierce, passionate', COOL: 'cool, calm',
    EASYGOING: 'relaxed, friendly', HARDWORKER: 'determined, earnest', GENIUS: 'sharp, thoughtful',
    MOODMAKER: 'bright smile, energetic', SENSITIVE: 'gentle, delicate',
  },
  ja: {
    LEADER: '自信に満ちた落ち着き', FIERY: '闘志あふれる', COOL: 'クールで冷静',
    EASYGOING: 'おおらかで親しみやすい', HARDWORKER: 'ひたむきで真面目', GENIUS: '鋭く思慮深い',
    MOODMAKER: '明るく元気', SENSITIVE: '繊細でやさしい',
  },
}; // prettier-ignore

const UNIFORM: Readonly<Record<PromptLang, Readonly<Record<OutfitCode, string>>>> = {
  en: { UNIFORM_HOME: 'home', UNIFORM_AWAY: 'away', PRACTICE: 'practice', CASUAL: 'casual team' },
  ja: { UNIFORM_HOME: 'ホームのユニフォーム', UNIFORM_AWAY: 'アウェイのユニフォーム', PRACTICE: '練習着', CASUAL: 'チームのカジュアルウェア' },
}; // prettier-ignore

/** docs/11 §5.2 {framing}: the composition each slot needs. */
const FRAMING: Readonly<Record<PromptLang, Readonly<Record<PromptSlot, string>>>> = {
  en: {
    MAIN: 'upper body portrait, face clearly visible, simple background',
    ICON: 'close-up of the face, centered, simple background, square',
    CARD: 'upper body portrait, 3:4',
    STAND: 'knee-up standing pose, plain single-color background',
  },
  ja: {
    MAIN: '上半身のポートレート、顔がはっきり見える、シンプルな背景',
    ICON: '顔のアップ、中央、シンプルな背景、正方形',
    CARD: '上半身のポートレート、縦横比3:4',
    STAND: '膝上の立ちポーズ、単色の背景',
  },
};

const HELMET: Readonly<Record<PromptLang, readonly [string, string]>> = {
  en: ['holding her helmet', 'no helmet'],
  ja: ['ヘルメットを手に持つ', 'ヘルメットなし'],
};

/** Named colours for the prompt (a generator understands a name better than a code). */
const COLORS: readonly (readonly [string, string, string])[] = [
  ['#000000', 'black', '黒'], ['#ffffff', 'white', '白'], ['#808080', 'gray', 'グレー'],
  ['#c0c0c0', 'silver', 'シルバー'], ['#1f2a44', 'navy blue', 'ネイビー'], ['#1e5bc6', 'royal blue', 'ロイヤルブルー'],
  ['#5fa8e8', 'sky blue', 'スカイブルー'], ['#0f7b7b', 'teal', 'ティール'], ['#1e7d32', 'green', '緑'],
  ['#0b3d2e', 'dark green', '深緑'], ['#7cb342', 'lime green', '黄緑'], ['#f2c94c', 'gold', 'ゴールド'],
  ['#ffd600', 'yellow', '黄色'], ['#f57c00', 'orange', 'オレンジ'], ['#c62828', 'red', '赤'],
  ['#7b1f2b', 'maroon', 'えんじ'], ['#e91e63', 'pink', 'ピンク'], ['#5b2a86', 'purple', '紫'],
  ['#9575cd', 'lavender', 'ラベンダー'], ['#6d4c41', 'brown', '茶色'], ['#d7c4a3', 'tan', 'ベージュ'],
]; // prettier-ignore

const rgb = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1]!, 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
};

/** The nearest named colour of a hex code. */
export function colorName(hex: string, lang: PromptLang): string {
  const [r, g, b] = rgb(hex);
  let best = COLORS[0]!;
  let bestD = Infinity;
  for (const c of COLORS) {
    const [cr, cg, cb] = rgb(c[0]);
    const [dr, dg, db] = [r - cr, g - cg, b - cb];
    const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (d < bestD) [best, bestD] = [c, d];
  }
  return lang === 'en' ? best[1] : best[2];
}

/** The minimum age a prompt states (docs/11 §8). */
export const PROMPT_MIN_AGE = 20;

export interface PromptInput {
  readonly lang: PromptLang;
  readonly slot: PromptSlot;
  readonly expression?: ExpressionCode | undefined;
  readonly outfit?: OutfitCode | undefined;
  /** Holding the helmet (true) or none. */
  readonly helmet?: boolean | undefined;
  readonly teamStyle: string;
  readonly uniformNote: string;
  readonly teamName: string;
  readonly colors: { readonly primary: string; readonly secondary: string };
  readonly age: number;
  readonly position: string;
  readonly jersey?: number | undefined;
  readonly appearance: Appearance;
  readonly memo?: string | undefined;
  readonly personality?: string | undefined;
}

/** The default uniform description (docs/11 §5.2 tip: plain with the colours, no logos). */
export function defaultUniformNote(
  colors: { readonly primary: string; readonly secondary: string },
  lang: PromptLang,
): string {
  const p = colorName(colors.primary, lang);
  const s = colorName(colors.secondary, lang);
  return lang === 'en'
    ? `plain ${p} jersey with ${s} trim, no logos or text`
    : `無地の${p}のジャージに${s}のライン、ロゴや文字なし`;
}

/** The template variables of a player (docs/11 §5.2 table). */
export function promptVars(i: PromptInput): Record<string, string> {
  const L = i.lang;
  const a = i.appearance;
  const word = (v: Vocab, k: string) => v[L][k] ?? k;
  const sep = L === 'en' ? ', ' : '、';
  return {
    team_style: i.teamStyle.trim(),
    age: String(Math.max(PROMPT_MIN_AGE, Math.round(i.age))),
    position: word(POSITION, i.position),
    position_en: POSITION.en[i.position] ?? i.position,
    hair_length: word(HAIR_LENGTH, a.hairLength),
    hair_style: word(HAIR_STYLE, a.hairStyle),
    hair_color: word(HAIR_COLOR, a.hairColor),
    eye_color: word(EYE, a.eyeColor),
    skin_tone: SKIN[L][Math.min(10, Math.max(1, a.skinTone)) - 1]!,
    build: word(BUILD, a.build),
    features: a.features.map((f) => word(FEATURE, f)).join(sep),
    team_name: i.teamName,
    uniform_type: UNIFORM[L][i.outfit ?? 'UNIFORM_HOME'],
    color_primary: colorName(i.colors.primary, L),
    color_secondary: colorName(i.colors.secondary, L),
    uniform_note: i.uniformNote.trim() || defaultUniformNote(i.colors, L),
    number: i.jersey !== undefined ? String(i.jersey) : '',
    helmet: HELMET[L][i.helmet ? 0 : 1],
    expression: word(EXPRESSION, i.expression ?? 'NORMAL'),
    personality_hint: i.personality ? word(PERSONALITY, i.personality) : '',
    memo: (i.memo ?? '').trim(),
    framing: FRAMING[L][i.slot],
  };
}

/**
 * The template filled in: unknown variables stay as written, empty ones disappear with their
 * comma, and the adult statement is added when the template has none (docs/11 §8).
 */
export function fillTemplate(
  body: string,
  vars: Readonly<Record<string, string>>,
  lang: PromptLang,
): string {
  const filled = body.replace(/\{([a-z_]+)\}/g, (m, k: string) => vars[k] ?? m);
  const lines = filled
    .split('\n')
    .map((line) =>
      line
        // Empty items: ", ," or "、、", and labels left without a value ("背番号、").
        .replace(/(^|[,、])\s*(背番号|jersey number)\s*(?=[,、]|$)/g, '$1')
        .replace(/([,、])(\s*[,、])+/g, '$1')
        .replace(/^\s*[,、]\s*/, '')
        .replace(/\s+([,、])/g, '$1')
        .trim(),
    )
    .filter((line) => line !== '' && !/^[,、]+$/.test(line));
  const text = lines.join('\n');
  const age = vars['age'] ?? String(PROMPT_MIN_AGE);
  const hasAdult = lang === 'en' ? /adult woman/i.test(text) : /成人女性/.test(text);
  const hasAge = new RegExp(`\\b${age}\\b`).test(text);
  if (hasAdult && hasAge) return text;
  const lead = lang === 'en' ? `adult woman, ${age} years old,` : `成人女性、${age}歳、`;
  return `${lead}\n${text}`;
}

/** The prompt of a player for a slot with a template. @see docs/11 §5.2 */
export function buildPrompt(template: PromptTemplate, input: PromptInput): string {
  return fillTemplate(template.body, promptVars({ ...input, lang: template.lang }), template.lang);
}

/**
 * The team sheet (docs/11 §5.2): colours with names and codes, the uniform description and the
 * common style, to keep beside the image generator.
 */
export function teamSheet(
  t: {
    readonly teamName: string;
    readonly colors: { readonly primary: string; readonly secondary: string };
    readonly teamStyle: string;
    readonly uniformNote: string;
  },
  lang: PromptLang,
): string {
  const col = (hex: string) => `${colorName(hex, lang)} (${hex})`;
  const note = t.uniformNote.trim() || defaultUniformNote(t.colors, lang);
  return lang === 'en'
    ? [
        `Team: ${t.teamName}`,
        `Primary color: ${col(t.colors.primary)}`,
        `Secondary color: ${col(t.colors.secondary)}`,
        `Uniform: ${note}`,
        `Common style: ${t.teamStyle.trim() || '-'}`,
        'All players are adult women (20 or older).',
      ].join('\n')
    : [
        `チーム：${t.teamName}`,
        `メインカラー：${col(t.colors.primary)}`,
        `サブカラー：${col(t.colors.secondary)}`,
        `ユニフォーム：${note}`,
        `共通スタイル：${t.teamStyle.trim() || '—'}`,
        '選手は全員成人女性（20歳以上）。',
      ].join('\n');
}

/** A position's English name for the prompts (docs/11 §5.1). */
export function positionEn(position: string): string {
  return POSITION.en[position] ?? position;
}
