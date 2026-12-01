/**
 * The 48 internal attributes (1–99) and their engine classes.
 * @see docs/04_players_abilities.md §2, §2.0
 */

/** In the order of docs/04 §2. */
export const ATTR_CODES = [
  // physical
  'SPD', 'ACC', 'AGI', 'STR', 'JMP', 'STA', 'INJ',
  // mental
  'AWR', 'PRC', 'CMP', 'DSC',
  // ball carrying
  'BCV', 'ELU', 'BTK', 'CAR',
  // receiving
  'CTH', 'CIT', 'SRR', 'MRR', 'DRR', 'RLS',
  // passing
  'THP', 'SAC', 'MAC', 'DAC', 'TUP', 'TOR', 'PAC', 'PKT', 'DEC', 'RDP',
  // blocking
  'PBP', 'PBF', 'RBP', 'RBF', 'IMB',
  // defense
  'TAK', 'HIT', 'PUR', 'BSH', 'PMV', 'FMV', 'MCV', 'ZCV', 'PRS', 'BSK',
  // kicking
  'KPW', 'KAC',
] as const; // prettier-ignore

export type AttrCode = (typeof ATTR_CODES)[number];
export type Attrs = Readonly<Record<AttrCode, number>>;

/** Fatigue applies `fatigue.physK` below `physThreshold` energy. @see docs/04 §2.0 */
export const PHYSICAL_ATTRS: ReadonlySet<AttrCode> = new Set([
  'SPD',
  'ACC',
  'AGI',
  'STR',
  'JMP',
  'STA',
  'INJ',
]);

/** Mental plus reading/decision attributes: fatigue, home field and clutch. @see docs/04 §2.0 */
export const MENTAL_ATTRS: ReadonlySet<AttrCode> = new Set([
  'AWR',
  'PRC',
  'CMP',
  'DSC',
  'DEC',
  'RDP',
  'PKT',
  'BCV',
]);

export const isPhysical = (a: AttrCode): boolean => PHYSICAL_ATTRS.has(a);
export const isMental = (a: AttrCode): boolean => MENTAL_ATTRS.has(a);

/** Every attribute at the same value (test and placeholder players). */
export function flatAttrs(value: number): Attrs {
  return Object.fromEntries(ATTR_CODES.map((c) => [c, value])) as Record<AttrCode, number>;
}
