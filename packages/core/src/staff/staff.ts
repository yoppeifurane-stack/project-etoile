/**
 * The club's staff (T4-11): generated coaches and scouts, their salary, what reaches the match
 * engine (the coach ratings of docs/03 §11.7, with the analytics department), the coaches' growth
 * factor, the scouts' weekly points and retired players who become coaches (D-06). Pure; the
 * numbers are content/staff.json.
 * @see docs/02_gdd.md §8.6, §6.2, §6.7, §7.2, docs/03_football_engine.md §11.7
 */
import type { Staff, StaffRole } from '@etoile/content';
import type { CoachRatings, Rng } from '@etoile/engine';

/** A staff member's ratings (0–100). Coaches use the first six, scouts `scouting`. */
export interface StaffRatings {
  readonly offPlaycalling: number;
  readonly defPlaycalling: number;
  readonly adaptability: number;
  readonly gameManagement: number;
  readonly discipline: number;
  readonly development: number;
  readonly scouting: number;
  /** A scout's group (QB, OL …) or region (FR, QC …) of specialty: points × `specialist`. */
  readonly specialty?: string;
}

export interface NewStaff {
  readonly firstName: string;
  readonly lastName: string;
  readonly age: number;
  readonly role: StaffRole;
  readonly ratings: StaffRatings;
  readonly personality: string;
  readonly years: number;
  readonly salary: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The rating that counts for a role: HC the mean of six, OC/DC their calling and development. */
export function overallOf(role: StaffRole, r: StaffRatings): number {
  const mean = (xs: number[]) => Math.round(xs.reduce((t, x) => t + x, 0) / xs.length);
  if (role === 'HC') return mean([r.offPlaycalling, r.defPlaycalling, r.adaptability, r.gameManagement, r.discipline, r.development]);
  if (role === 'OC') return mean([r.offPlaycalling, r.offPlaycalling, r.development]);
  if (role === 'DC') return mean([r.defPlaycalling, r.defPlaycalling, r.development]);
  return r.scouting;
}

/** A year's salary by the role's rating [$M]. @see docs/02 §8.3 */
export function staffSalary(role: StaffRole, overall: number, s: Staff): number {
  const G = s.generate;
  const P = s.salary[role];
  const x = clamp((overall - G.minRating) / (G.maxRating - G.minRating), 0, 1);
  let k = 1;
  for (let i = 0; i < Math.round(s.salary.curve); i++) k *= x;
  return Math.round((P.min + (P.max - P.min) * k) * 100) / 100;
}

/**
 * A new staff member around `level` (the club's coach level, or the market's draw).
 * @see docs/02 §8.6
 */
export function generateStaff(
  role: StaffRole,
  level: number,
  rng: Rng,
  s: Staff,
  o: { readonly personalities: readonly string[]; readonly specialties: readonly string[] },
): NewStaff {
  const G = s.generate;
  const draw = () => Math.round(clamp(rng.normal(level, G.sd), G.minRating, G.maxRating));
  const ratings: StaffRatings = {
    offPlaycalling: draw(),
    defPlaycalling: draw(),
    adaptability: draw(),
    gameManagement: draw(),
    discipline: draw(),
    development: draw(),
    scouting: draw(),
    ...(role === 'SCOUT' ? { specialty: rng.pick(o.specialties) } : {}),
  };
  const [a0, a1] = G.age[role];
  return {
    firstName: rng.pick(s.names.first),
    lastName: rng.pick(s.names.last),
    age: rng.int(a0, a1),
    role,
    ratings,
    personality: rng.pick(o.personalities),
    years: rng.int(G.years[0], G.years[1]),
    salary: staffSalary(role, overallOf(role, ratings), s),
  };
}

/**
 * The match engine's coach ratings (docs/03 §11.7): the HC's, with the OC's offensive and the
 * DC's defensive calling; the analytics department adds to the calling (its in-game estimate,
 * docs/02 §8.5). Missing coaches count as 50.
 */
export function coachRatingsOf(
  staff: { readonly HC?: StaffRatings; readonly OC?: StaffRatings; readonly DC?: StaffRatings },
  analyticsLevel: number,
  s: Staff,
): CoachRatings {
  const bonus = s.effect.analyticsBonus[clamp(analyticsLevel, 1, 5) - 1] ?? 0;
  const hc = staff.HC;
  const r = (x: number | undefined) => Math.round(clamp(x ?? 50, 0, 100));
  return {
    offPlaycalling: r((staff.OC?.offPlaycalling ?? hc?.offPlaycalling ?? 50) + bonus),
    defPlaycalling: r((staff.DC?.defPlaycalling ?? hc?.defPlaycalling ?? 50) + bonus),
    adaptability: r(hc?.adaptability),
    gameManagement: r(hc?.gameManagement),
    discipline: r(hc?.discipline),
  };
}

/** The coaches' growth factor (docs/02 §6.2 コーチ係数 0.8〜1.3) from a development rating. */
export function growthFactorOf(development: number, s: Staff): number {
  const E = s.effect;
  return clamp(1 + E.developmentK * (development - E.developmentBase), E.developmentMin, E.developmentMax);
}

/** A scout's weekly points: 10 + ability × 0.2, × `specialist` on the specialty. @see docs/02 §7.2 */
export function scoutPointsOf(
  scouting: number,
  onSpecialty: boolean,
  d: { readonly scouting: { readonly base: number; readonly perAbility: number } },
  s: Staff,
): number {
  return (d.scouting.base + scouting * d.scouting.perAbility) * (onSpecialty ? s.effect.specialist : 1);
}

/** The coach role a retired player takes: offence to OC, defence to DC, the others scout. */
export function formerRole(position: string): StaffRole {
  if (['QB', 'RB', 'FB', 'WR', 'TE', 'OT', 'OG', 'C'].includes(position)) return 'OC';
  if (['DE', 'DT', 'OLB', 'ILB', 'CB', 'S', 'FS', 'SS'].includes(position)) return 'DC';
  return 'SCOUT';
}

/**
 * A retired player as a staff candidate, if she qualifies (a sharp mind or a coaching
 * personality): ratings from her AWR and PRC; she teaches each of her abilities one rarity down
 * (L → E, E → R, R → U; D-06). @see docs/02 §6.7, docs/04 §12 ⑦
 */
export function formerPlayerStaff(
  p: {
    readonly position: string;
    readonly awr: number;
    readonly prc: number;
    readonly personality: string;
    readonly abilities: readonly { readonly id: string; readonly rarity: string; readonly signature?: boolean | undefined }[];
  },
  rng: Rng,
  s: Staff,
  specialties: readonly string[],
): { readonly role: StaffRole; readonly ratings: StaffRatings; readonly teachable: readonly { readonly id: string; readonly rarity: string }[] } | undefined {
  const F = s.former;
  const mind = (p.awr + p.prc) / 2;
  if (mind < F.minMind && !F.personalities.includes(p.personality as (typeof F.personalities)[number])) return undefined;
  const role = formerRole(p.position);
  const level = mind * F.mindToRating;
  const G = s.generate;
  const draw = () => Math.round(clamp(rng.normal(level, G.sd), G.minRating, G.maxRating));
  const ratings: StaffRatings = {
    offPlaycalling: draw(),
    defPlaycalling: draw(),
    adaptability: draw(),
    gameManagement: draw(),
    discipline: draw(),
    development: draw(),
    scouting: draw(),
    ...(role === 'SCOUT' ? { specialty: rng.pick(specialties) } : {}),
  };
  // A main character's own ability (T7-12) is hers alone: not taught.
  const teachable = p.abilities.flatMap((a) => {
    if (a.signature) return [];
    const to = F.teachRarity[a.rarity as keyof typeof F.teachRarity];
    return to ? [{ id: a.id, rarity: to }] : [];
  });
  return { role, ratings, teachable };
}
