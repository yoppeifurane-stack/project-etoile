/**
 * `content/league.json` — the league (ADR-004): 2 conferences × 4 divisions × 4 teams, the 8 main
 * clubs (one of them the user's team) and 24 generated clubs, with what the roster generator and
 * the AI coaches need: the roster's tendencies (level and position-group offsets), coach ratings
 * and game plans; and for the UI the city, nickname, colours and personality.
 * Player generation proper (templates, OVR, abilities) is in core/players/generate.ts (T2-11).
 * @see docs/02_gdd.md §4.1, §5; docs/adr/ADR-004-32-team-league.md; docs/09_roadmap.md T2-18
 */
import { z } from 'zod';
import { IdSchema, NameSchema, VersionSchema } from './common.ts';

/** Groups the generator shifts: QB, RB (RB/FB), WR, TE, OL, DL, LB, DB (CB/S), K (K/P). */
export const ROSTER_GROUPS = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'DB', 'K'] as const;
export type RosterGroup = (typeof ROSTER_GROUPS)[number];

/**
 * The eight personalities of the main clubs, the types of the generated ones (ADR-004):
 * a veteran powerhouse, a defensive tradition, a passing team, a running team, stars and
 * popularity, balanced, a young rebuilding team, an attacking (blitzing) defense.
 */
export const CLUB_TYPES = [
  'POWERHOUSE', 'DEFENSE', 'AIR', 'GROUND', 'STAR', 'BALANCED', 'REBUILD', 'BLITZ',
] as const; // prettier-ignore
export type ClubType = (typeof CLUB_TYPES)[number];

/** The shape of the league (ADR-004). */
export const LEAGUE_SHAPE = { conferences: 2, divisions: 4, teams: 4, main: 8 } as const;

/**
 * Nicknames of real professional teams (T3-00, D-01): NFL, WNBA, NWSL, PWHL (women's hockey),
 * PLL (lacrosse), women's tackle football (WFA and others), NBA, MLB and NHL, and a few close
 * former ones. No club may use one, singular or plural. Not exhaustive: D-01 checks again before
 * any release.
 */
export const REAL_TEAM_NICKNAMES: readonly string[] = [
  // NFL
  '49ers', 'Bears', 'Bengals', 'Bills', 'Broncos', 'Browns', 'Buccaneers', 'Cardinals', 'Chargers',
  'Chiefs', 'Colts', 'Commanders', 'Cowboys', 'Dolphins', 'Eagles', 'Falcons', 'Giants', 'Jaguars',
  'Jets', 'Lions', 'Packers', 'Panthers', 'Patriots', 'Raiders', 'Rams', 'Ravens', 'Saints',
  'Seahawks', 'Steelers', 'Texans', 'Titans', 'Vikings',
  // WNBA
  'Aces', 'Dream', 'Fever', 'Liberty', 'Lynx', 'Mercury', 'Mystics', 'Sky', 'Sparks', 'Storm',
  'Sun', 'Wings', 'Valkyries', 'Tempo', 'Fire', 'Monarchs', 'Comets', 'Shock', 'Sting',
  // NWSL
  'Courage', 'Current', 'Dash', 'Gotham', 'Pride', 'Red Stars', 'Reign', 'Royals', 'Spirit',
  'Thorns', 'Wave', 'Bay', 'Angel City', 'Legacy', 'Summit',
  // PWHL and former women's hockey
  'Fleet', 'Frost', 'Sirens', 'Charge', 'Sceptres', 'Victoire', 'Torrent', 'Goldeneyes',
  'Furies', 'Riveters', 'Whale', 'Beauts', 'Pride',
  // PLL
  'Archers', 'Atlas', 'Cannons', 'Chaos', 'Outlaws', 'Redwoods', 'Waterdogs', 'Whipsnakes',
  // women's tackle football
  'Renegades', 'Vixen', 'Divas', 'Passion', 'Dark Angels', 'War', 'Inferno', 'Glory', 'Slam',
  'Falconz', 'Majestics', 'Energy', 'Impact', 'Elite', 'Blaze', 'Spartans',
  // NBA
  'Hawks', 'Celtics', 'Nets', 'Hornets', 'Bulls', 'Cavaliers', 'Mavericks', 'Nuggets', 'Pistons',
  'Warriors', 'Rockets', 'Pacers', 'Clippers', 'Lakers', 'Grizzlies', 'Heat', 'Bucks',
  'Timberwolves', 'Pelicans', 'Knicks', 'Thunder', 'Magic', '76ers', 'Suns', 'Trail Blazers',
  'Kings', 'Spurs', 'Raptors', 'Jazz', 'Wizards',
  // MLB
  'Diamondbacks', 'Braves', 'Orioles', 'Red Sox', 'Cubs', 'White Sox', 'Reds', 'Guardians',
  'Rockies', 'Tigers', 'Astros', 'Angels', 'Dodgers', 'Marlins', 'Brewers', 'Twins', 'Mets',
  'Yankees', 'Athletics', 'Phillies', 'Pirates', 'Padres', 'Mariners', 'Rays', 'Rangers',
  'Blue Jays', 'Nationals',
  // NHL
  'Ducks', 'Bruins', 'Sabres', 'Flames', 'Hurricanes', 'Blackhawks', 'Avalanche', 'Blue Jackets',
  'Stars', 'Red Wings', 'Oilers', 'Wild', 'Canadiens', 'Predators', 'Devils', 'Islanders',
  'Senators', 'Flyers', 'Penguins', 'Sharks', 'Kraken', 'Blues', 'Lightning', 'Maple Leafs',
  'Canucks', 'Golden Knights', 'Capitals', 'Jets', 'Mammoth',
]; // prettier-ignore

/** Whether `nickname` is (the singular or plural of) a real team's nickname. */
export function isRealNickname(nickname: string): boolean {
  const n = nickname.toLowerCase();
  return REAL_TEAM_NICKNAMES.some((r) => {
    const x = r.toLowerCase();
    return n === x || n === `${x}s` || `${n}s` === x || n === `${x}es`;
  });
}

const Points = z.number().finite().min(-30).max(30);
const HexColor = z.string().regex(/^#[0-9A-F]{6}$/, 'colour must be #RRGGBB (capital hex)');

export const LeagueTeamSchema = z.strictObject({
  /** Three capital letters, also the prefix of the player ids. */
  id: z.string().regex(/^[A-Z]{3}$/, 'team id must be three capital letters'),
  /** City and nickname (the display name). */
  name: NameSchema,
  city: NameSchema,
  nickname: NameSchema,
  division: IdSchema,
  /** One of the 8 main clubs (ADR-004). */
  main: z.boolean(),
  /** The user's team (one main club; its name is provisional, D-01). */
  user: z.boolean().optional(),
  personality: z.enum(CLUB_TYPES),
  colors: z.strictObject({
    primary: HexColor,
    secondary: HexColor,
    accent: HexColor.optional(),
  }),
  roster: z.strictObject({
    /** Starters' average attribute. */
    level: z.number().min(40).max(95),
    /** Attribute points by group. */
    groups: z.partialRecord(z.enum(ROSTER_GROUPS), Points),
    /** Backups are this many points below the starters. */
    depthGap: z.number().min(0).max(30),
  }),
  /** Coach ratings 0–100 (all five: offPlaycalling … discipline). */
  coach: z.number().min(0).max(100),
  plan: z.strictObject({
    passRatio: z.number().min(30).max(70),
    deepShots: z.enum(['LOW', 'STANDARD', 'HIGH']),
    aggression: z.enum(['CAUTIOUS', 'STANDARD', 'AGGRESSIVE']),
    blitzRate: z.number().min(0).max(0.5),
    coverageLean: z.enum(['MAN', 'BALANCED', 'ZONE']),
    baseFront: z.enum(['BASE_43', 'BASE_34']),
  }),
});

const DivisionSchema = z.strictObject({ id: IdSchema, name: NameSchema });
const ConferenceSchema = z.strictObject({
  id: IdSchema,
  name: NameSchema,
  divisions: z.array(DivisionSchema),
});

/** sRGB #RRGGBB → CIE L*a*b* (D65). */
function lab(hex: string): readonly [number, number, number] {
  const ch = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [ch(1), ch(3), ch(5)];
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const zz = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(zz))];
}

/** CIE76 colour difference ΔE*ab between two #RRGGBB colours. */
export function colorDistance(a: string, b: string): number {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/** Below this ΔE two colours read as the same (ADR-004: colours that do not clash). */
export const COLOR_CLASH_DELTA = 20;

/** Two clubs clash when both their colours match (in either order). @see ADR-004 */
export function colorsClash(
  a: { readonly primary: string; readonly secondary: string },
  b: { readonly primary: string; readonly secondary: string },
): boolean {
  const near = (x: string, y: string) => colorDistance(x, y) < COLOR_CLASH_DELTA;
  return (
    (near(a.primary, b.primary) && near(a.secondary, b.secondary)) ||
    (near(a.primary, b.secondary) && near(a.secondary, b.primary))
  );
}

export const LeagueSchema = z
  .strictObject({
    version: VersionSchema,
    name: NameSchema,
    /** Draft rounds (ADR-004: 7; 6–7 by the balance of players). */
    draftRounds: z.number().int().min(1).max(10),
    conferences: z.array(ConferenceSchema),
    teams: z.array(LeagueTeamSchema),
  })
  .superRefine((l, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const S = LEAGUE_SHAPE;
    if (l.conferences.length !== S.conferences)
      issue(['conferences'], `needs ${S.conferences} conferences`);
    const divisions = new Set<string>();
    l.conferences.forEach((c, i) => {
      if (c.divisions.length !== S.divisions)
        issue(['conferences', i, 'divisions'], `needs ${S.divisions} divisions`);
      c.divisions.forEach((d, j) => {
        if (divisions.has(d.id))
          issue(['conferences', i, 'divisions', j, 'id'], `duplicate division ${d.id}`);
        divisions.add(d.id);
      });
    });
    const ids = new Set<string>();
    const names = new Set<string>();
    const count = new Map<string, number>();
    l.teams.forEach((t, i) => {
      if (ids.has(t.id)) issue(['teams', i, 'id'], `duplicate team ${t.id}`);
      ids.add(t.id);
      if (names.has(t.nickname))
        issue(['teams', i, 'nickname'], `duplicate nickname ${t.nickname}`);
      names.add(t.nickname);
      if (t.name !== `${t.city} ${t.nickname}`)
        issue(['teams', i, 'name'], 'name must be "<city> <nickname>"');
      if (!divisions.has(t.division))
        issue(['teams', i, 'division'], `unknown division ${t.division}`);
      count.set(t.division, (count.get(t.division) ?? 0) + 1);
      if (t.user && !t.main) issue(['teams', i, 'user'], 'the user team must be a main club');
      if (isRealNickname(t.nickname))
        issue(['teams', i, 'nickname'], `"${t.nickname}" is a real team's nickname`);
      if (colorDistance(t.colors.primary, t.colors.secondary) < COLOR_CLASH_DELTA)
        issue(['teams', i, 'colors'], 'primary and secondary are too close');
      for (let j = 0; j < i; j++)
        if (colorsClash(t.colors, l.teams[j]!.colors))
          issue(['teams', i, 'colors'], `colours clash with ${l.teams[j]!.id}`);
    });
    for (const d of divisions)
      if ((count.get(d) ?? 0) !== S.teams) issue(['teams'], `division ${d} needs ${S.teams} teams`);
    if (l.teams.filter((t) => t.main).length !== S.main)
      issue(['teams'], `needs ${S.main} main clubs`);
    if (l.teams.filter((t) => t.user).length !== 1) issue(['teams'], 'needs exactly one user team');
  });

export type League = z.infer<typeof LeagueSchema>;
export type LeagueTeam = z.infer<typeof LeagueTeamSchema>;

/** Every division id, conference by conference. */
export function divisionIds(l: League): string[] {
  return l.conferences.flatMap((c) => c.divisions.map((d) => d.id));
}

/** The conference of a division. */
export function conferenceOf(l: League, division: string): string {
  const c = l.conferences.find((x) => x.divisions.some((d) => d.id === division));
  if (!c) throw new Error(`unknown division ${division}`);
  return c.id;
}
