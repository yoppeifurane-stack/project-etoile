/**
 * The 24 generated clubs of the league (ADR-004, T2-18): fixed cities by division (geography),
 * a nickname from the word list, colours from the palette that clash with no other club, a
 * personality (each of the 8 types three times, spread over the conferences) and a roster level
 * that keeps the divisions' averages close. Generated once (`pnpm league-gen`) and kept in
 * content/league.json, so names and history stay put.
 * @see docs/adr/ADR-004-32-team-league.md, docs/02_gdd.md §4.1
 */
import {
  colorDistance,
  colorsClash,
  COLOR_CLASH_DELTA,
  isRealNickname,
  CLUB_TYPES,
  type League,
  type LeagueTeam,
  type ClubType,
} from '../../packages/content/src/index.ts';
import { createRng, type Rng } from '../../packages/engine/src/index.ts';

/**
 * The Paris move (ADR-020, T14-01): divisions changed after the draw. The draw still runs on the
 * divisions it was made with (`DRAWN_IN`), so names, colours, personalities and levels stay the
 * same; only the division a club plays in moves (`MOVED_TO`).
 */
export const DRAWN_IN: Readonly<Record<string, string>> = { PCE: 'LUN_W', CHI: 'SOL_E' };
export const MOVED_TO: Readonly<Record<string, string>> = { OKC: 'LUN_W' };

/** Cities of the generated divisions (the main clubs filled Soleil East and Lune West at the draw). */
export const GENERATED_DIVISIONS: Readonly<Record<string, readonly (readonly [string, string])[]>> =
  {
    SOL_N: [['PHI', 'Philadelphia'], ['PIT', 'Pittsburgh'], ['CLE', 'Cleveland'], ['DET', 'Detroit']],
    SOL_S: [['ATL', 'Atlanta'], ['CHA', 'Charlotte'], ['NAS', 'Nashville'], ['ORL', 'Orlando']],
    SOL_W: [['MIN', 'Minneapolis'], ['MIL', 'Milwaukee'], ['STL', 'St. Louis'], ['IND', 'Indianapolis']],
    LUN_N: [['POR', 'Portland'], ['DEN', 'Denver'], ['SLC', 'Salt Lake City'], ['SAC', 'Sacramento']],
    LUN_S: [['HOU', 'Houston'], ['SAN', 'San Antonio'], ['AUS', 'Austin'], ['NOL', 'New Orleans']],
    LUN_E: [['KCY', 'Kansas City'], ['OKC', 'Oklahoma City'], ['MEM', 'Memphis'], ['OMA', 'Omaha']],
  }; // prettier-ignore

/**
 * Nicknames to draw from: none is the nickname of a real professional team we know of (NFL,
 * WNBA, NWSL, PWHL, PLL, women's football, NBA, MLB, NHL; T3-00 replaced the close ones in
 * place, so the draws and the other club traits stay the same). D-01 checks again before any
 * release.
 */
export const NICKNAMES: readonly string[] = [
  'Evergreens', 'Duchesses', 'Harpies', 'Banshees', 'Sprinters', 'Amazons', 'Huntresses', 'Corsairs',
  'Tigresses', 'Empresses', 'Sentinels', 'Ironclads', 'Nightingales', 'Mockingbirds', 'Kestrels',
  'Larks', 'Egrets', 'Gearheads', 'Cobras', 'Scorpions', 'Thunderbirds', 'Wildfire', 'Paladins',
  'Heralds', 'Muses', 'Graces', 'Oracles', 'Valiants', 'Lancers', 'Talons', 'Marauders',
]; // prettier-ignore

/** Club colours to combine (#RRGGBB). */
export const PALETTE: readonly string[] = [
  '#7B1E3A', '#E87722', '#F2C14E', '#2E8B57', '#4B9CD3', '#003B5C', '#C4D600', '#00A3AD',
  '#B3A369', '#FFB81C', '#002D72', '#E4002B', '#7A9A01', '#9E1B32', '#00843D', '#41B6E6',
  '#F4A6B8', '#FF6F61', '#4E3629', '#C0C0C0', '#2C2A29', '#FFFFFF', '#E0D6C4', '#B87333',
  '#3A5DAE', '#D50032', '#0F4C81', '#FFD100', '#7F7F7F', '#004D40', '#9C27B0', '#1D1160',
]; // prettier-ignore

type Template = Pick<LeagueTeam, 'coach' | 'plan'> & {
  readonly level: number;
  readonly groups: LeagueTeam['roster']['groups'];
  readonly depthGap: number;
};

/** The personalities as the main clubs play them (the blitzing type is the old Las Vegas club). */
export const TEMPLATES: Readonly<Record<ClubType, Template>> = {
  POWERHOUSE: { level: 74, groups: { QB: 3, OL: 1 }, depthGap: 6, coach: 60, plan: { passRatio: 52, deepShots: 'STANDARD', aggression: 'STANDARD', blitzRate: 0.22, coverageLean: 'BALANCED', baseFront: 'BASE_43' } },
  DEFENSE: { level: 71, groups: { DB: 3, LB: 2, QB: -2 }, depthGap: 6, coach: 55, plan: { passRatio: 47, deepShots: 'LOW', aggression: 'CAUTIOUS', blitzRate: 0.1, coverageLean: 'ZONE', baseFront: 'BASE_43' } },
  AIR: { level: 70, groups: { WR: 4, QB: 1, OL: -2, DL: -1 }, depthGap: 7, coach: 50, plan: { passRatio: 62, deepShots: 'HIGH', aggression: 'STANDARD', blitzRate: 0.22, coverageLean: 'BALANCED', baseFront: 'BASE_43' } },
  GROUND: { level: 70, groups: { OL: 4, RB: 3, WR: -2 }, depthGap: 6, coach: 50, plan: { passRatio: 40, deepShots: 'LOW', aggression: 'STANDARD', blitzRate: 0.22, coverageLean: 'BALANCED', baseFront: 'BASE_34' } },
  STAR: { level: 72, groups: { QB: 4, WR: 3, DL: -1 }, depthGap: 8, coach: 55, plan: { passRatio: 57, deepShots: 'HIGH', aggression: 'AGGRESSIVE', blitzRate: 0.22, coverageLean: 'BALANCED', baseFront: 'BASE_43' } },
  BALANCED: { level: 71, groups: {}, depthGap: 6, coach: 50, plan: { passRatio: 50, deepShots: 'STANDARD', aggression: 'STANDARD', blitzRate: 0.22, coverageLean: 'BALANCED', baseFront: 'BASE_43' } },
  REBUILD: { level: 67, groups: { QB: -2 }, depthGap: 4, coach: 45, plan: { passRatio: 50, deepShots: 'STANDARD', aggression: 'AGGRESSIVE', blitzRate: 0.22, coverageLean: 'BALANCED', baseFront: 'BASE_43' } },
  BLITZ: { level: 70, groups: { DL: 3, LB: 3, DB: -1 }, depthGap: 6, coach: 50, plan: { passRatio: 50, deepShots: 'STANDARD', aggression: 'STANDARD', blitzRate: 0.42, coverageLean: 'MAN', baseFront: 'BASE_34' } },
}; // prettier-ignore

/** The seed of the committed clubs. */
export const LEAGUE_GEN_SEED = 20261202n;

const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[rng.int(0, xs.length - 1)]!;

/**
 * The 24 generated clubs, deterministic in `seed`, given the league with its main clubs (the
 * generated ones in it, if any, are ignored).
 */
export function generateClubs(league: League, seed: bigint = LEAGUE_GEN_SEED): LeagueTeam[] {
  const rng = createRng(seed, 'league-gen');
  const main = league.teams
    .filter((t) => t.main)
    .map((t) => (DRAWN_IN[t.id] ? { ...t, division: DRAWN_IN[t.id]! } : t));
  const conferenceOf = new Map(
    league.conferences.flatMap((c) => c.divisions.map((d) => [d.id, c.id] as const)),
  );
  const divisions = Object.keys(GENERATED_DIVISIONS);

  // Personalities: each type three times, its copies alternating between the conferences.
  const conferences = league.conferences.map((c) => c.id);
  const byConference = new Map<string, ClubType[]>(conferences.map((c) => [c, []]));
  CLUB_TYPES.forEach((p, i) => {
    for (let k = 0; k < 3; k++) byConference.get(conferences[(i + k) % 2]!)!.push(p);
  });

  // Levels: the template's, ±2, then the strongest first into the division with the lowest sum.
  const sums = new Map<string, number>(divisions.map((d) => [d, 0]));
  const slots = new Map<string, { personality: ClubType; level: number }[]>(
    divisions.map((d) => [d, []]),
  );
  for (const conf of conferences) {
    // The noise comes in ± pairs, so the conferences keep the templates' total.
    const noise: number[] = [];
    for (let k = 0; k < byConference.get(conf)!.length / 2; k++) {
      const x = rng.int(0, 2);
      noise.push(x, -x);
    }
    const items = byConference
      .get(conf)!
      .map((p, k) => ({ personality: p, level: TEMPLATES[p].level + noise[k]! }))
      .sort((a, b) => b.level - a.level || (a.personality < b.personality ? -1 : 1));
    const own = divisions.filter((d) => conferenceOf.get(d) === conf);
    for (const it of items) {
      const d = own
        .filter((x) => slots.get(x)!.length < 4)
        .sort((a, b) => sums.get(a)! - sums.get(b)! || (a < b ? -1 : 1))[0]!;
      slots.get(d)!.push(it);
      sums.set(d, sums.get(d)! + it.level);
    }
  }

  const used = new Set(main.map((t) => t.nickname));
  const colors: LeagueTeam['colors'][] = main.map((t) => t.colors);
  const out: LeagueTeam[] = [];
  for (const d of divisions) {
    const its = slots.get(d)!;
    GENERATED_DIVISIONS[d]!.forEach(([id, city], k) => {
      const free = NICKNAMES.filter((n) => !used.has(n) && !isRealNickname(n));
      const nickname = pick(rng, free);
      used.add(nickname);
      let c: LeagueTeam['colors'] | null = null;
      for (let tries = 0; tries < 10_000 && !c; tries++) {
        const primary = pick(rng, PALETTE);
        const secondary = pick(rng, PALETTE);
        if (colorDistance(primary, secondary) < 1.5 * COLOR_CLASH_DELTA) continue;
        const cand = { primary, secondary };
        // No clash anywhere, and no near primary in the same conference.
        const conf = conferenceOf.get(d);
        const samePrimary = [...main, ...out]
          .filter((x) => conferenceOf.get(x.division) === conf)
          .some((x) => colorDistance(x.colors.primary, primary) < COLOR_CLASH_DELTA);
        if (!samePrimary && colors.every((x) => !colorsClash(cand, x))) c = cand;
      }
      if (!c) throw new Error(`no colours left for ${id}`);
      colors.push(c);
      const it = its[k]!;
      const t = TEMPLATES[it.personality];
      out.push({
        id,
        name: `${city} ${nickname}`,
        city,
        nickname,
        division: d,
        main: false,
        personality: it.personality,
        colors: c,
        roster: { level: it.level, groups: { ...t.groups }, depthGap: t.depthGap },
        coach: t.coach,
        plan: { ...t.plan },
      });
    });
  }
  return out.map((t) => (MOVED_TO[t.id] ? { ...t, division: MOVED_TO[t.id]! } : t));
}
