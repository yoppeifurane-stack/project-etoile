/**
 * The generated portrait v0 (docs/11 §6; T3-11): a flat bust-up SVG from parts, chosen
 * deterministically from the portrait seed and the appearance profile. Hair, eye and skin colours
 * are swapped in; the jersey takes the team colours and the number; the background is a team
 * colour gradient. The parts are parametric tables in this file: changing a table changes every
 * player's portrait (docs/11 §6.2).
 * @see docs/11_art_pipeline.md §6
 */
import { createRng } from '@etoile/engine';
import type { Appearance, EyeColor, HairColor, HairStyle } from './appearance.ts';

/** The part choices of one portrait (docs/11 §6.2). */
export interface PortraitParts {
  readonly face: number;
  readonly eyes: number;
  readonly brows: number;
  readonly nose: number;
  readonly mouth: number;
  readonly bangs: number;
}

export type Uniform = 'HOME' | 'AWAY' | 'PRACTICE';
export type Expression = 'NORMAL' | 'SMILE';

export interface PortraitInput {
  readonly seed: number;
  readonly appearance: Appearance;
  readonly colors: { readonly primary: string; readonly secondary: string };
  readonly jersey?: number;
  readonly uniform?: Uniform;
  readonly expression?: Expression;
  /** Overrides of the seed's part choices (docs/11 §6.3, later). */
  readonly parts?: Partial<PortraitParts>;
  /** The team-colour square behind her (default true). Off for a stage that lays its own light behind her (T11-03). */
  readonly backdrop?: boolean;
}

/** Face shapes: half width, jaw half width, top, cheek line, chin (6). */
const FACES: readonly (readonly [number, number, number, number, number])[] = [
  [21, 10, 36, 62, 88],
  [23, 14, 37, 62, 86],
  [20, 10, 34, 62, 91],
  [22, 7, 36, 58, 88],
  [22, 15, 37, 64, 87],
  [20, 9, 36, 60, 89],
];
/** Eyes: half width, height, outer tilt, heavy lashes (10). */
const EYES: readonly (readonly [number, number, number, boolean])[] = [
  [5, 3.4, -0.6, false],
  [5, 3.4, -0.6, true],
  [5.5, 3, -1.2, false],
  [5.5, 3, -1.2, true],
  [4.6, 3.8, 0, false],
  [4.6, 3.8, 0, true],
  [5.2, 2.6, -1.6, true],
  [4.8, 3.2, 0.6, false],
  [5.8, 3.4, -0.4, true],
  [4.4, 3, -0.8, false],
];
/** Brows: half width, thickness, arch, outer drop (6). */
const BROWS: readonly (readonly [number, number, number, number])[] = [
  [6, 1.6, 1.6, 0.6],
  [6.5, 2.2, 1.2, 0.4],
  [6, 1.2, 2.4, 1],
  [6.5, 1.8, 0.4, -0.4],
  [5.5, 2.4, 1.8, 1.2],
  [6.2, 1.4, 0.8, 0],
];
/** Noses (4). */
const NOSES: readonly string[] = [
  'M58 74 Q60 76 62 74',
  'M60 66 L58.5 73 Q60 74.5 62 73.5',
  'M57.5 73 Q60 75.5 62.5 73 M59 70 L58.5 72',
  'M58.6 74.2 Q60 75 61.4 74.2',
];
/** Mouths: half width, depth (normal), depth (smile), lip fullness (4 × 2 expressions). */
const MOUTHS: readonly (readonly [number, number, number, number])[] = [
  [5, 0.6, 3, 1.4],
  [6, 0.2, 3.6, 1.8],
  [4.4, 0.8, 2.6, 1.2],
  [5.6, -0.2, 3.2, 2.2],
];
/**
 * Bangs: the fringe edge at five points across the forehead (y at −1, −½, 0, ½, 1 × face width)
 * and the number of points cut into it (14).
 */
const BANGS: readonly (readonly [readonly number[], number])[] = [
  [[50, 50, 50, 50, 50], 0],
  [[52, 48, 44, 40, 38], 0],
  [[38, 40, 44, 48, 52], 0],
  [[50, 44, 40, 44, 50], 0],
  [[46, 46, 46, 46, 46], 0],
  [[42, 40, 38, 40, 42], 0],
  [[52, 50, 48, 50, 52], 0],
  [[48, 48, 48, 48, 48], 5],
  [[49, 49, 49, 49, 49], 8],
  [[54, 50, 42, 38, 36], 0],
  [[36, 38, 42, 50, 54], 0],
  [[47, 44, 47, 44, 47], 0],
  [[50, 47, 45, 43, 48], 3],
  [[48, 42, 40, 42, 48], 0],
];

const SKIN_HEX = [
  '#f6dcc7',
  '#efcfb3',
  '#e6bf9e',
  '#d9ab86',
  '#c99570',
  '#b57f5b',
  '#9c6847',
  '#835438',
  '#6a412b',
  '#4f3020',
];
const HAIR_HEX: Readonly<Record<HairColor, string>> = {
  BLACK: '#1d1a1a',
  DARK_BROWN: '#3b2a20',
  BROWN: '#5c3f2b',
  CHESTNUT: '#7a4a2c',
  AUBURN: '#8f3f26',
  RED: '#b5472b',
  COPPER: '#c46a35',
  DARK_BLONDE: '#a7824f',
  BLONDE: '#d8b56f',
  PLATINUM: '#ece2c6',
  ASH: '#9a9286',
  PINK: '#e48aa8',
};
const EYE_HEX: Readonly<Record<EyeColor, string>> = {
  DARK_BROWN: '#3a2416',
  BROWN: '#5b3a22',
  HAZEL: '#7a6234',
  AMBER: '#a8742a',
  GREEN: '#4f7a4a',
  BLUE: '#4a78a8',
  GRAY: '#7d8790',
};

/** Darkens a #rrggbb colour by `k` (0–1). */
function shade(hex: string, k: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * (1 - k)));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
const f1 = (x: number) => Math.round(x * 10) / 10;

/** The seed's part choices. @see docs/11 §6.2 */
export function portraitParts(seed: number): PortraitParts {
  const rng = createRng(BigInt(seed), 'portrait');
  return {
    face: rng.int(0, FACES.length - 1),
    eyes: rng.int(0, EYES.length - 1),
    brows: rng.int(0, BROWS.length - 1),
    nose: rng.int(0, NOSES.length - 1),
    mouth: rng.int(0, MOUTHS.length - 1),
    bangs: rng.int(0, BANGS.length - 1),
  };
}

/** A smooth path through points (Catmull-Rom as cubic Béziers). */
function smooth(points: readonly (readonly [number, number])[]): string {
  let d = '';
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f1(c1[0]!)} ${f1(c1[1]!)} ${f1(c2[0]!)} ${f1(c2[1]!)} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return d;
}

/** The hair behind the head, by style. */
function backHair(style: HairStyle, w: number, top: number, hair: string): string {
  const L = 60 - w - 3;
  const R = 60 + w + 3;
  const cap = `<ellipse cx="60" cy="${top + 18}" rx="${w + 3}" ry="22" fill="${hair}"/>`;
  switch (style) {
    case 'PIXIE':
      return cap;
    case 'BOB':
      return `<path d="M${L - 2} 60 C${L - 4} ${top - 10} ${R + 4} ${top - 10} ${R + 2} 60 L${R + 2} 86 Q60 96 ${L - 2} 86 Z" fill="${hair}"/>`;
    case 'STRAIGHT':
      return `<path d="M${L - 3} 62 C${L - 4} ${top - 10} ${R + 4} ${top - 10} ${R + 3} 62 L${R + 6} 122 L${L - 6} 122 Z" fill="${hair}"/>`;
    case 'WAVY':
      return `<path d="M${L - 3} 60 C${L - 5} ${top - 10} ${R + 5} ${top - 10} ${R + 3} 60 Q${R + 9} 76 ${R + 4} 90 Q${R + 10} 104 ${R + 5} 120 L${L - 5} 120 Q${L - 10} 104 ${L - 4} 90 Q${L - 9} 76 ${L - 3} 60 Z" fill="${hair}"/>`;
    case 'CURLY':
      return [
        cap,
        ...[
          [L, 46],
          [R, 46],
          [L - 3, 60],
          [R + 3, 60],
          [L - 1, 74],
          [R + 1, 74],
          [L + 6, 34],
          [R - 6, 34],
          [60, top - 2],
        ].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8" fill="${hair}"/>`),
      ].join('');
    case 'AFRO':
      return `<circle cx="60" cy="${top + 16}" r="${w + 15}" fill="${hair}"/>`;
    case 'PONYTAIL':
      return `${cap}<path d="M${R - 4} 50 Q${R + 12} 66 ${R + 4} 104 Q${R} 110 ${R - 3} 102 Q${R + 4} 70 ${R - 8} 54 Z" fill="${hair}"/>`;
    case 'HIGH_PONYTAIL':
      return `${cap}<path d="M60 ${top - 4} Q${R + 16} ${top} ${R + 8} 92 Q${R + 2} 98 ${R} 90 Q${R + 6} ${top + 14} 58 ${top + 4} Z" fill="${hair}"/><circle cx="60" cy="${top - 2}" r="4" fill="${shade(hair, 0.2)}"/>`;
    case 'BUN':
      return `${cap}<circle cx="60" cy="${top - 7}" r="9" fill="${hair}"/>`;
    case 'BRAID':
    case 'TWIN_BRAIDS':
      return cap;
    case 'TWIN_TAILS':
      // Low twin tails (T7-24): tied at the nape, hanging behind the shoulders.
      return `${cap}<path d="M${L - 1} 64 Q${L - 12} 84 ${L - 6} 114 Q${L - 2} 118 ${L} 112 Q${L - 5} 86 ${L + 4} 68 Z" fill="${hair}"/><path d="M${R + 1} 64 Q${R + 12} 84 ${R + 6} 114 Q${R + 2} 118 ${R} 112 Q${R + 5} 86 ${R - 4} 68 Z" fill="${hair}"/><circle cx="${L - 1}" cy="66" r="3.5" fill="${shade(hair, 0.2)}"/><circle cx="${R + 1}" cy="66" r="3.5" fill="${shade(hair, 0.2)}"/>`;
    case 'SIDE_SWEPT':
      return `<path d="M${L - 3} 60 C${L - 4} ${top - 10} ${R + 4} ${top - 10} ${R + 3} 60 L${R + 4} 82 Q${R - 2} 88 ${R - 4} 84 L${L - 2} 104 Q${L - 8} 96 ${L - 3} 60 Z" fill="${hair}"/>`;
  }
}

/** Hair in front of the jersey: braids over the shoulders. */
function frontHair(style: HairStyle, w: number, cy: number, hair: string): string {
  const braid = (x: number, lean: number) =>
    [0, 1, 2, 3, 4, 5, 6]
      .map(
        (i) =>
          `<ellipse cx="${f1(x + lean * i)}" cy="${cy + 8 + i * 7}" rx="${f1(4.4 - i * 0.25)}" ry="4.6" fill="${hair}" stroke="${shade(hair, 0.25)}" stroke-width="0.6"/>`,
      )
      .join('');
  if (style === 'BRAID') return braid(60 - w - 2, -0.6);
  if (style === 'TWIN_BRAIDS') return braid(60 - w - 2, -0.6) + braid(60 + w + 2, 0.6);
  return '';
}

/**
 * The portrait as an SVG document (120 × 140). The same input gives the same picture.
 * @see docs/11 §6.1, §6.2
 */
export function portraitSvg(input: PortraitInput): string {
  const a = input.appearance;
  const parts = { ...portraitParts(input.seed), ...input.parts };
  const [w, jw, top, cy, chin] = FACES[parts.face % FACES.length]!;
  const skin = SKIN_HEX[Math.min(10, Math.max(1, a.skinTone)) - 1]!;
  const skinShade = shade(skin, 0.14);
  const hair = HAIR_HEX[a.hairColor];
  const hairDark = shade(hair, 0.3);
  const eye = EYE_HEX[a.eyeColor];
  const { primary, secondary } = input.colors;
  const uniform = input.uniform ?? 'HOME';
  const jerseyFill = uniform === 'HOME' ? primary : uniform === 'AWAY' ? '#f4f4f2' : '#8d9399';
  const trim = uniform === 'AWAY' ? primary : secondary;
  const numberFill = uniform === 'HOME' ? secondary : uniform === 'AWAY' ? primary : '#f4f4f2';
  const has = (f: string) => a.features.includes(f as Appearance['features'][number]);
  const shoulder = a.build === 'HEAVY' ? 4 : a.build === 'STRONG' ? 2 : a.build === 'SLIM' ? -2 : 0;
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140" width="120" height="140">`,
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${primary}"/><stop offset="1" stop-color="${shade(primary, 0.45)}"/></linearGradient></defs>`,
    ...(input.backdrop === false
      ? []
      : [`<rect width="120" height="140" fill="url(#bg)"/>`, `<circle cx="60" cy="58" r="46" fill="#ffffff" opacity="0.08"/>`]),
    backHair(a.hairStyle, w, top, hair),
  );
  // Neck and the jersey with shoulder pads.
  out.push(
    `<path d="M52 ${chin - 8} L52 102 L68 102 L68 ${chin - 8} Z" fill="${skin}"/>`,
    `<path d="M52 ${chin - 2} Q60 ${chin + 6} 68 ${chin - 2} L68 ${chin + 4} Q60 ${chin + 10} 52 ${chin + 4} Z" fill="${skinShade}"/>`,
    `<path d="M${4 - shoulder} 140 C${6 - shoulder} ${110 - shoulder} ${24 - shoulder} 99 46 97 L74 97 C${96 + shoulder} 99 ${114 + shoulder} ${110 - shoulder} ${116 + shoulder} 140 Z" fill="${jerseyFill}"/>`,
    `<path d="M46 97 L60 112 L74 97 L70 97 L60 107 L50 97 Z" fill="${trim}"/>`,
    `<path d="M${10 - shoulder} 124 Q${14 - shoulder} 110 ${24 - shoulder} 104 M${110 + shoulder} 124 Q${106 + shoulder} 110 ${96 + shoulder} 104" stroke="${trim}" stroke-width="3" fill="none"/>`,
  );
  out.push(frontHair(a.hairStyle, w, cy, hair));
  if (input.jersey !== undefined)
    out.push(
      `<text x="60" y="133" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="17" fill="${numberFill}">${input.jersey}</text>`,
    );
  // Ears, face.
  out.push(
    `<ellipse cx="${60 - w}" cy="${cy + 4}" rx="3.4" ry="6" fill="${skinShade}"/>`,
    `<ellipse cx="${60 + w}" cy="${cy + 4}" rx="3.4" ry="6" fill="${skinShade}"/>`,
    `<path d="M60 ${top} C${60 + w * 0.6} ${top} ${60 + w} ${top + 10} ${60 + w} ${cy} C${60 + w} ${cy + 14} ${60 + jw} ${chin - 4} 60 ${chin} C${60 - jw} ${chin - 4} ${60 - w} ${cy + 14} ${60 - w} ${cy} C${60 - w} ${top + 10} ${60 - w * 0.6} ${top} 60 ${top} Z" fill="${skin}"/>`,
  );
  if (has('EARRINGS'))
    out.push(
      `<circle cx="${60 - w}" cy="${cy + 11}" r="1.6" fill="#e2c15a"/><circle cx="${60 + w}" cy="${cy + 11}" r="1.6" fill="#e2c15a"/>`,
    );
  if (has('EAR_CUFF'))
    out.push(
      `<circle cx="${60 + w + 1}" cy="${cy}" r="2" fill="none" stroke="#c9ccd1" stroke-width="1"/>`,
    );
  // Eyes.
  const [ew, eh, tilt, lashes] = EYES[parts.eyes % EYES.length]!;
  const smile = input.expression === 'SMILE';
  for (const [x, dir] of [
    [50, -1],
    [70, 1],
  ] as const) {
    const ox = x + dir * ew;
    const ix = x - dir * ew;
    const h = smile ? eh * 0.8 : eh;
    const y = 64;
    out.push(
      `<path d="M${ix} ${y} C${x - (dir * ew) / 2} ${y - h} ${x + (dir * ew) / 2} ${y - h} ${ox} ${y + tilt} C${x + (dir * ew) / 2} ${y + h * 0.6} ${x - (dir * ew) / 2} ${y + h * 0.6} ${ix} ${y} Z" fill="#ffffff"/>`,
      `<circle cx="${x}" cy="${f1(y - 0.2)}" r="${f1(h * 0.78)}" fill="${eye}"/>`,
      `<circle cx="${x}" cy="${f1(y - 0.2)}" r="${f1(h * 0.36)}" fill="#141414"/>`,
      `<circle cx="${x + 0.9}" cy="${f1(y - 1.2)}" r="0.7" fill="#ffffff"/>`,
      `<path d="M${ix} ${y} C${x - (dir * ew) / 2} ${y - h} ${x + (dir * ew) / 2} ${y - h} ${ox} ${y + tilt}" stroke="#2a1e1a" stroke-width="${lashes ? 1.6 : 1}" fill="none" stroke-linecap="round"/>`,
    );
    if (lashes)
      out.push(
        `<path d="M${ox} ${y + tilt} l${dir * 1.6} -1.4" stroke="#2a1e1a" stroke-width="1" stroke-linecap="round"/>`,
      );
    if (has('EYE_BLACK'))
      out.push(
        `<path d="M${x - 4} ${y + 6} L${x + 4} ${y + 6}" stroke="#151515" stroke-width="2.2" stroke-linecap="round"/>`,
      );
  }
  // Brows.
  const [bw, bt, arch, drop] = BROWS[parts.brows % BROWS.length]!;
  for (const [x, dir] of [
    [50, -1],
    [70, 1],
  ] as const)
    out.push(
      `<path d="M${x - dir * bw} 57.5 C${x - (dir * bw) / 3} ${57.5 - arch} ${x + (dir * bw) / 3} ${57.5 - arch} ${x + dir * bw} ${57.5 + drop}" stroke="${hairDark}" stroke-width="${bt}" fill="none" stroke-linecap="round"/>`,
    );
  // Nose, freckles, beauty mark, mouth.
  out.push(
    `<path d="${NOSES[parts.nose % NOSES.length]}" stroke="${shade(skin, 0.3)}" stroke-width="1.1" fill="none" stroke-linecap="round"/>`,
  );
  if (has('NOSE_STRIP'))
    out.push(`<rect x="56" y="69.5" width="8" height="2.6" rx="1" fill="#e9e3d6"/>`);
  if (has('FRECKLES'))
    for (const [x, y] of [
      [45, 71],
      [48, 73],
      [44, 74],
      [75, 71],
      [72, 73],
      [76, 74],
    ])
      out.push(`<circle cx="${x}" cy="${y}" r="0.7" fill="${shade(skin, 0.32)}"/>`);
  if (has('BEAUTY_MARK')) out.push(`<circle cx="73" cy="78" r="0.8" fill="#3a2a22"/>`);
  const [mw, depth, smileDepth, lip] = MOUTHS[parts.mouth % MOUTHS.length]!;
  const lipColor = shade(skin, 0.28);
  const my = 81;
  if (smile)
    out.push(
      `<path d="M${60 - mw} ${my} Q60 ${my + smileDepth * 2} ${60 + mw} ${my} Q60 ${my + smileDepth * 0.7} ${60 - mw} ${my} Z" fill="#ffffff" stroke="${lipColor}" stroke-width="${f1(lip * 0.6)}" stroke-linejoin="round"/>`,
    );
  else
    out.push(
      `<path d="M${60 - mw} ${my} Q60 ${my + depth + lip} ${60 + mw} ${my}" stroke="${lipColor}" stroke-width="${f1(lip)}" fill="none" stroke-linecap="round"/>`,
    );
  // Hair on top with the fringe.
  if (a.hairStyle !== 'AFRO' || parts.bangs % 2 === 0) {
    const [ys, cuts] = BANGS[parts.bangs % BANGS.length]!;
    const xs = [-1, -0.5, 0, 0.5, 1].map((k) => 60 + k * (w + 1));
    const edge = xs.map((x, i) => [x, ys[i]!] as const).reverse();
    let fringe = smooth(edge);
    if (cuts > 0) {
      const pts: string[] = [];
      for (let i = 0; i <= cuts * 2; i++) {
        const x = 60 + w + 1 - ((2 * (w + 1)) / (cuts * 2)) * i;
        const k = (x - 60) / (w + 1);
        const base = ys[2]! + (ys[k > 0 ? 4 : 0]! - ys[2]!) * Math.abs(k);
        pts.push(`L${f1(x)} ${f1(base + (i % 2 === 0 ? 0 : 3.2))}`);
      }
      fringe = ` ${pts.join(' ')}`;
    }
    out.push(
      `<path d="M${60 - w - 2} ${cy - 2} C${60 - w - 3} ${top - 14} ${60 + w + 3} ${top - 14} ${60 + w + 2} ${cy - 2} L${60 + w + 1} ${edge[0]![1]}${fringe} Z" fill="${hair}"/>`,
    );
  }
  if (has('HEADBAND'))
    out.push(
      `<path d="M${60 - w - 2} 44 Q60 ${top - 2} ${60 + w + 2} 44 L${60 + w + 2} 48 Q60 ${top + 2} ${60 - w - 2} 48 Z" fill="${secondary}"/>`,
    );
  if (has('HAIR_CLIP'))
    out.push(
      `<rect x="${60 - w + 2}" y="44" width="6" height="2.4" rx="1" fill="${secondary}" transform="rotate(-20 ${60 - w + 5} 45)"/>`,
    );
  if (has('GLASSES'))
    out.push(
      `<g fill="none" stroke="#2b2b2b" stroke-width="1.2"><rect x="43" y="59" width="14" height="10" rx="3.5"/><rect x="63" y="59" width="14" height="10" rx="3.5"/><path d="M57 63 Q60 61.5 63 63"/></g>`,
    );
  if (has('SPORT_GLASSES'))
    out.push(
      `<path d="M41 61 Q60 56 79 61 L77 68 Q68 71 62 66 Q60 65 58 66 Q52 71 43 68 Z" fill="#263238" opacity="0.55" stroke="#263238" stroke-width="0.8"/>`,
    );
  out.push('</svg>');
  return out.join('');
}
