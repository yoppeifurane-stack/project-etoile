/**
 * `content/league.json` — the league: divisions and teams (provisional names, docs/02 §2.1) with
 * what the simple roster generator (T1-26) and the AI coaches need: the roster's tendencies
 * (level and position-group offsets, attribute points), coach ratings and game plans.
 * Player generation proper (templates, OVR, abilities) is in core/players/generate.ts (T2-11).
 * @see docs/02_gdd.md §2.1, §5; docs/09_roadmap.md T1-26
 */
import { z } from 'zod';
import { IdSchema, NameSchema, VersionSchema } from './common.ts';

/** Groups the generator shifts: QB, RB (RB/FB), WR, TE, OL, DL, LB, DB (CB/S), K (K/P). */
export const ROSTER_GROUPS = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'DB', 'K'] as const;
export type RosterGroup = (typeof ROSTER_GROUPS)[number];

const Points = z.number().finite().min(-30).max(30);

export const LeagueTeamSchema = z.strictObject({
  /** Three capital letters, also the prefix of the player ids. */
  id: z.string().regex(/^[A-Z]{3}$/, 'team id must be three capital letters'),
  name: NameSchema,
  division: IdSchema,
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

export const LeagueSchema = z
  .strictObject({
    version: VersionSchema,
    name: NameSchema,
    divisions: z.array(IdSchema).min(1),
    teams: z.array(LeagueTeamSchema).min(2),
  })
  .superRefine((l, ctx) => {
    const ids = new Set<string>();
    l.teams.forEach((t, i) => {
      if (ids.has(t.id))
        ctx.addIssue({
          code: 'custom',
          path: ['teams', i, 'id'],
          message: `duplicate team ${t.id}`,
        });
      ids.add(t.id);
      if (!l.divisions.includes(t.division))
        ctx.addIssue({
          code: 'custom',
          path: ['teams', i, 'division'],
          message: `unknown division ${t.division}`,
        });
    });
    if (l.teams.length % 2 !== 0)
      ctx.addIssue({ code: 'custom', path: ['teams'], message: 'needs an even number of teams' });
  });

export type League = z.infer<typeof LeagueSchema>;
export type LeagueTeam = z.infer<typeof LeagueTeamSchema>;
