/**
 * The game's own icons (ADR-015, T10-05): simple line drawings on a 24×24 grid, drawn for this
 * game (no outside icon set, nothing taken from another game). They take the text colour.
 * @see docs/06_ui_ux.md §3.1, docs/adr/ADR-015-iphone-ui.md
 */
import type { ReactNode } from 'react';

const C = (r: number, fill = false) => <circle cx={12} cy={12} r={r} fill={fill ? 'currentColor' : 'none'} />;

/** The drawings, by name. */
export const ICONS = {
  // the attributes (the display statistics)
  speed: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
  arm: (
    <>
      <path d="M4 19c2.5-8 8-13 15-14" />
      <path d="m14 3 5 2-2 5" />
    </>
  ),
  target: (
    <>
      {C(9)}
      {C(5)}
      {C(1.5, true)}
    </>
  ),
  eye: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      {C(3)}
    </>
  ),
  idea: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z" />,
  calm: <path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" />,
  swerve: (
    <>
      <path d="M4 20c4 0 4-6 8-6s4-6 8-6" />
      <path d="m16 5 4 3-3 4" />
    </>
  ),
  power: <path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12" />,
  ball: (
    <>
      <ellipse cx={12} cy={12} rx={9.5} ry={5.5} transform="rotate(-35 12 12)" />
      <path d="m9.5 14.5 5-5M10.5 11.5l2 2M12.5 9.5l2 2" />
    </>
  ),
  shield: <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />,
  route: (
    <>
      <path d="M6 21V11h8V4" />
      <path d="m11 7 3-3 3 3" />
    </>
  ),
  release: (
    <>
      <path d="M4 4v16M8 12h12" />
      <path d="m15 7 5 5-5 5" />
    </>
  ),
  press: (
    <>
      <path d="M20 4v16M4 12h12" />
      <path d="m9 7-5 5 5 5" />
    </>
  ),
  contest: (
    <>
      <path d="M8 21V6M16 21V6" />
      <path d="m5 9 3-3 3 3M13 9l3-3 3 3" />
    </>
  ),
  dash: <path d="m5 6 6 6-6 6M12 6l6 6-6 6" />,
  tackle: <path d="M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3" />,
  person: (
    <>
      <circle cx={12} cy={7} r={3.5} />
      <path d="M5 21c0-4 3-7 7-7s7 3 7 7" />
    </>
  ),
  zone: (
    <>
      <rect x={3} y={3} width={18} height={18} rx={2} />
      <path d="M3 12h18M12 3v18" />
    </>
  ),
  radar: (
    <>
      {C(9)}
      {C(4)}
      <path d="m12 12 6.5-6.5" />
    </>
  ),
  rush: (
    <>
      <path d="m4 4 11 11" />
      <path d="M15 8v7H8" />
      <circle cx={19} cy={19} r={2} />
    </>
  ),
  whistle: (
    <>
      <path d="M3 9h12v3a5 5 0 1 1-9.6 2H5a2 2 0 0 1-2-2z" />
      <path d="M15 9V6h5" />
    </>
  ),
  // the things of the game
  star: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />,
  up: <path d="M12 20V5M6 11l6-6 6 6" />,
  heart: <path d="M12 20s-8-5-8-11a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z" />,
  book: (
    <>
      <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" />
      <path d="M4 21V5M9 7h6" />
    </>
  ),
  link: (
    <>
      <rect x={2.5} y={8} width={11} height={8} rx={4} />
      <rect x={10.5} y={8} width={11} height={8} rx={4} />
    </>
  ),
  coin: (
    <>
      {C(9)}
      <path d="M9 9.5c0-1.4 1.3-2 3-2s3 .8 3 2-1.3 1.7-3 2.3-3 1-3 2.3 1.3 2.4 3 2.4 3-.7 3-2M12 5.5v2M12 16.5v2" />
    </>
  ),
  check: <path d="m5 12 5 5 9-10" />,
  cube: (
    <>
      <path d="M12 2 3 7v10l9 5 9-5V7z" />
      <path d="m3 7 9 5 9-5M12 12v10" />
    </>
  ),
  sparkle: <path d="M12 3c.8 4.2 2.8 6.2 7 7-4.2.8-6.2 2.8-7 7-.8-4.2-2.8-6.2-7-7 4.2-.8 6.2-2.8 7-7zM19 16c.3 1.5 1 2.2 2.5 2.5-1.5.3-2.2 1-2.5 2.5-.3-1.5-1-2.2-2.5-2.5 1.5-.3 2.2-1 2.5-2.5z" />,
  cup: (
    <>
      <path d="M4 9h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z" />
      <path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17M8 2.5c0 1.5 1.5 1.5 1.5 3M12 2.5c0 1.5 1.5 1.5 1.5 3" />
    </>
  ),
  bubble: <path d="M4 5h16v11H9l-5 4z" />,
  // the match viewer's speeds and the screens' main actions (T10-09)
  play: <path d="M7 4v16l13-8z" />,
  fast: <path d="M3 5v14l9-7zM12 5v14l9-7z" />,
  pause: <path d="M8 4v16M16 4v16" />,
  finish: (
    <>
      <path d="M5 21V3" />
      <path d="M5 4h13l-3 4 3 4H5" />
    </>
  ),
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  home: <path d="M3 11 12 3l9 8M5 9.5V21h5v-6h4v6h5V9.5" />,
  next: <path d="M5 12h14M13 6l6 6-6 6" />,
  save: (
    <>
      <path d="M5 3h11l3 3v15H5z" />
      <path d="M8 3v5h7V3M8 21v-7h8v7" />
    </>
  ),
  undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  clipboard: (
    <>
      <rect x={5} y={4} width={14} height={18} rx={2} />
      <path d="M9 4V2h6v2M9 11h6M9 15h6" />
    </>
  ),
  lock: (
    <>
      <rect x={5} y={10} width={14} height={11} rx={2} />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  // T15-03: a letter
  mail: (
    <>
      <rect x={3} y={6} width={18} height={13} rx={2} />
      <path d="M3.5 7l8.5 6.5L20.5 7" />
    </>
  ),
  // T12-12: the commands and the shared parts
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  walk: (
    <>
      <circle cx={13} cy={4.5} r={2} />
      <path d="m9 21 2.5-6.5L14 17v4M11.5 14.5 12 9l-4 2.5V15M12 9l3 3 3.5.5" />
    </>
  ),
  chevronRight: <path d="m9 5 7 7-7 7" />,
  chevronLeft: <path d="m15 5-7 7 7 7" />,
  back: <path d="M19 12H5m6-7-7 7 7 7" />,
  speaker: (
    <>
      <path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </>
  ),
  sort: <path d="M7 4v16m-3-3 3 3 3-3M17 20V4m-3 3 3-3 3 3" />,
  shirt: <path d="m8 3-5 3 2 5 3-1.5V21h8V9.5l3 1.5 2-5-5-3a4 4 0 0 1-8 0z" />,
  image: (
    <>
      <rect x={3} y={4} width={18} height={16} rx={3} />
      <circle cx={9} cy={10} r={2} />
      <path d="m21 16-5-5-9 9" />
    </>
  ),
  log: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  auto: (
    <>
      <path d="M4 12a8 8 0 0 1 13.7-5.6L20 9" />
      <path d="M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15" />
      <path d="M4 20v-5h5" />
    </>
  ),
  smile: (
    <>
      {C(9)}
      <path d="M8.5 14a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01" />
    </>
  ),
  meh: (
    <>
      {C(9)}
      <path d="M8.5 15h7M9 9.5h.01M15 9.5h.01" />
    </>
  ),
  frown: (
    <>
      {C(9)}
      <path d="M8.5 16a4.5 4.5 0 0 1 7 0M9 9.5h.01M15 9.5h.01" />
    </>
  ),
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  gear: (
    <>
      {C(3)}
      <path d="M12 2v3m0 14v3M2 12h3m14 0h3M4.9 4.9 7 7m10 10 2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" />
    </>
  ),
  calendar: (
    <>
      <rect x={3} y={5} width={18} height={16} rx={3} />
      <path d="M3 10h18M8 3v4m8-4v4" />
    </>
  ),
  help: (
    <>
      {C(9)}
      <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01" />
    </>
  ),
} as const satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

/**
 * An icon. With `label` it is read out as a picture; without, it is decoration beside a word.
 * @see docs/06_ui_ux.md §3.1
 */
export function Icon({ name, size = 20, label, className = '' }: { name: IconName; size?: number; label?: string; className?: string }) {
  return (
    <svg
      className={`icon icon-${name} ${className}`.trim()}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.3}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  );
}

/** The display statistics' icons (`content/ratings.json` displayStats keys); unknown keys get a star. */
export const STAT_ICON: Readonly<Record<string, IconName>> = {
  ARM: 'arm',
  ACCURACY: 'target',
  KICK_ACCURACY: 'target',
  PUNT_ACCURACY: 'target',
  VISION: 'eye',
  AWARENESS: 'idea',
  IQ: 'idea',
  POISE: 'calm',
  COMPOSURE: 'calm',
  MOBILITY: 'swerve',
  ELUSIVE: 'swerve',
  FOOTWORK: 'swerve',
  FINESSE_RUSH: 'swerve',
  SPEED: 'speed',
  BURST: 'speed',
  POWER: 'power',
  STRENGTH: 'power',
  POWER_RUSH: 'power',
  KICK_POWER: 'power',
  PUNT_POWER: 'power',
  HANDS: 'ball',
  CATCH: 'ball',
  BALL_SKILLS: 'ball',
  SECURITY: 'shield',
  PASS_PRO: 'shield',
  BLOCK: 'shield',
  RUN_BLOCK: 'shield',
  RUN_STOP: 'shield',
  ROUTE: 'route',
  RELEASE: 'release',
  PRESS: 'press',
  CONTEST: 'contest',
  RAC: 'dash',
  TACKLE: 'tackle',
  MAN: 'person',
  ZONE: 'zone',
  COVERAGE: 'zone',
  RANGE: 'radar',
  PASS_RUSH: 'rush',
  DISCIPLINE: 'whistle',
};

export const statIcon = (key: string): IconName => STAT_ICON[key] ?? 'star';

/** The 48 attributes' icons (docs/04 §2), by what they do; the same drawings as the display statistics. */
export const ATTR_ICON: Readonly<Record<string, IconName>> = {
  SPD: 'speed', ACC: 'speed', AGI: 'swerve', STR: 'power', JMP: 'contest', STA: 'heart', INJ: 'shield',
  AWR: 'idea', PRC: 'eye', CMP: 'calm', DSC: 'whistle',
  BCV: 'eye', ELU: 'swerve', BTK: 'power', CAR: 'shield',
  CTH: 'ball', CIT: 'contest', SRR: 'route', MRR: 'route', DRR: 'route', RLS: 'release',
  THP: 'arm', SAC: 'target', MAC: 'target', DAC: 'target', TUP: 'calm', TOR: 'swerve', PAC: 'arm', PKT: 'radar', DEC: 'idea', RDP: 'eye',
  PBP: 'shield', PBF: 'shield', RBP: 'shield', RBF: 'shield', IMB: 'power',
  TAK: 'tackle', HIT: 'tackle', PUR: 'dash', BSH: 'press', PMV: 'power', FMV: 'swerve', MCV: 'person', ZCV: 'zone', PRS: 'press', BSK: 'ball',
  KPW: 'power', KAC: 'target',
}; // prettier-ignore
export const attrIcon = (code: string): IconName => ATTR_ICON[code] ?? 'star';

/** The parts of speech's icons (the learning card, T10-06): thing, action, quality, manner; the rest a speech bubble. */
export const POS_ICON: Readonly<Record<string, IconName>> = {
  n: 'cube',
  pron: 'person',
  v: 'dash',
  adj: 'sparkle',
  adv: 'swerve',
};
export const posIcon = (pos: string): IconName => POS_ICON[pos] ?? 'bubble';
