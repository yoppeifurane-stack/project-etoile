/**
 * `content/economy.json` — money (T4-05 and later): the salary cap, market value, asking salary,
 * negotiation, rookie scale and the starting contracts of a new league.
 * @see docs/02_gdd.md §8.1, §8.4, §7.3
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';
import { PERSONALITIES } from './generation.ts';
import { PositionSchema } from './ratings.ts';

const Share = z.number().min(0).max(1);

export const EconomySchema = z.strictObject({
  version: VersionSchema,
  cap: z.strictObject({
    /** The first season's salary cap [$M] and its yearly growth. */
    first: z.number().positive(),
    growth: z.number().min(0),
    /** Cap floor = cap × floor (the shortfall is a fine). */
    floor: Share,
  }),
  minSalary: z.number().positive(),
  /** value(OVR) = base + scale × ((OVR − pivot)/span)^power [$M] (docs/02 §8.4). */
  value: z.strictObject({
    base: z.number().min(0),
    scale: z.number().min(0),
    pivot: z.number(),
    span: z.number().positive(),
    power: z.number().positive(),
  }),
  position: z.record(PositionSchema, z.number().min(0)),
  /** Age bands: up to `maxAge` this factor (the last band holds after). */
  age: z.array(z.strictObject({ maxAge: z.number().int(), factor: z.number().min(0) })).min(1),
  /** Each held ability of these rarities adds to the ask. */
  ability: z.record(z.enum(['UNCOMMON', 'RARE', 'ELITE', 'LEGENDARY']), z.number().min(0)),
  /** Popularity 0–100 → + up to this share. */
  popularityMax: z.number().min(0),
  /** Personality × on the ask (GENIUS asks more, COOL weighs money …). */
  personality: z.record(z.enum(PERSONALITIES), z.number().min(0)),
  /** Morale below `low` raises the ask by `lowAdd`. */
  morale: z.strictObject({ low: z.number(), lowAdd: z.number().min(0) }),
  negotiation: z.strictObject({
    accept: z.number().positive(),
    counter: z.number().positive(),
    rounds: z.number().int().min(1),
    rejectMorale: z.number(),
    /** Years the player wants by age band (the same bands as `age`). */
    years: z
      .array(z.strictObject({ maxAge: z.number().int(), years: z.number().int().min(1).max(5) }))
      .min(1),
    /** Score × per year away from the wanted length. */
    yearsPenalty: z.number().min(0),
    /** Score + per guarantee point above `guaranteeBase` (and − below). */
    guaranteeBase: z.number().min(0).max(100),
    guaranteeWeight: z.number().min(0),
    maxYears: z.number().int().min(1),
  }),
  /** A counter-offer goes this share of the way from the offer to the ask. */
  counterShare: Share,
  rookie: z.strictObject({
    /** Salary of the first pick and of the last pick of the draft. */
    first: z.number().positive(),
    last: z.number().positive(),
    /** The scale halves its way to the last pick's every this many picks (T4-14; was a straight line). */
    halfLife: z.number().positive(),
    years: z.number().int().min(1),
  }),
  /** Contracts of a new league: years left 1..maxYears, salary = ask × factor (scaled to the cap). */
  start: z.strictObject({
    maxYears: z.number().int().min(1),
    payrollShare: Share,
    guarantee: z.number().int().min(0).max(100),
  }),
  /** Roster rules (docs/02 §9.1): by position group (OL, DL, LB …). */
  roster: z.strictObject({
    max: z.number().int().positive(),
    offseasonMax: z.number().int().positive(),
    practiceSquad: z.number().int().min(0),
    minimum: z.record(z.string(), z.number().int().min(0)),
    ideal: z.record(z.string(), z.number().int().min(0)),
  }),
  /** Free agency (docs/02 §7.4). */
  fa: z.strictObject({
    /** Offer score = Σ weight × part (money = salary ÷ ask, up to moneyCap). */
    weights: z.strictObject({
      money: Share,
      win: Share,
      time: Share,
      facilities: Share,
      ties: Share,
    }),
    moneyCap: z.number().positive(),
    /** The player takes no offer below this share of the ask. */
    minRatio: z.number().positive(),
    /** The second turn's ask is lower by a share in this range. */
    drop: z.tuple([Share, Share]),
    /** AI clubs: offers a turn, the lowest OVR they offer to, salary × ask in this range. */
    aiOffers: z.number().int().min(0),
    aiMinOvr: z.number().int(),
    aiOverAsk: z.tuple([z.number().positive(), z.number().positive()]),
    /** The most an AI offer goes over the ask (T4-15: below moneyCap, so the user's top offer wins on money). */
    aiMaxOverAsk: z.number().min(1),
    /** The facilities part until T4-10 builds facilities. */
    facilities: Share,
  }),
  /** Trades (docs/02 §7.5). */
  trade: z.strictObject({
    /** The AI accepts when what it receives ≥ what it gives × this (by difficulty, docs/02 §14). */
    threshold: z.record(z.enum(['ROOKIE', 'NORMAL', 'VETERAN', 'LEGEND']), z.number().positive()),
    /** Contract years counted in a player's value, and the weight of the surplus (worth − salary). */
    years: z.number().int().min(1),
    surplusWeight: z.number().min(0),
    /** Position demand: × when the club needs the group, × when it has more than the ideal. */
    needUp: z.number().positive(),
    needDown: z.number().positive(),
    /** Team mode from last season's win share: contend from `contend`, rebuild up to `rebuild`. */
    mode: z.strictObject({ contend: Share, rebuild: Share }),
    contend: z.strictObject({ young: z.number().positive(), old: z.number().positive() }),
    rebuild: z.strictObject({
      young: z.number().positive(),
      old: z.number().positive(),
      potential: z.number().positive(),
    }),
    youngAge: z.number().int(),
    oldAge: z.number().int(),
    /** Anti-abuse: trades a season per AI club, the evaluation worsens per refused offer this turn, untouchable stars, extra players. */
    maxPerSeason: z.number().int().min(0),
    repeatPenalty: z.number().min(0),
    untouchables: z.number().int().min(0),
    /** At most this many more players than it gives (3-for-1 is refused). */
    maxExtraPlayers: z.number().int().min(0),
    /** AI proposals: chance per club a turn; the value offered at least this × the player's. */
    proposalChance: Share,
    proposalMin: z.number().positive(),
    /** OVR the wanted player must add over the club's starter at the position. */
    proposalUpgrade: z.number().nonnegative(),
    /**
     * AI–AI trades (T4-16, ADR-007): on `turns` each AI club tries one deal with chance `buy` by
     * mode; it wants a player of a seller (modes `sellers`) at least `upgrade` OVR over its
     * starter at the position (the best `candidates`), and pays with its young depth (age ≤
     * youngAge, behind the group's minimum) and picks, at most `maxAssets`. Both clubs must say yes.
     */
    ai: z.strictObject({
      turns: z.array(z.string()),
      buy: z.record(z.string(), z.number().min(0).max(1)),
      sellers: z.array(z.string()),
      upgrade: z.number().nonnegative(),
      candidates: z.number().int().min(1),
      maxAssets: z.number().int().min(1),
      youngAge: z.number().int(),
    }),
  }),
  /** The AI GM (T4-09, docs/02 §7.6). */
  gm: z.strictObject({
    /** Mode: last season's win share, moved by `shift` toward contend (starters' mean age ≥ oldAge) or rebuild (≤ youngAge). */
    mode: z.strictObject({ oldAge: z.number(), youngAge: z.number(), shift: z.number().min(0) }),
    /** Re-signing: OVR at least minOvr; ask over the market value × overpay only for the core (top `coreRank` of the group); a rebuilding club lets players of rebuildMaxAge+ go. */
    resign: z.strictObject({
      minOvr: z.number(),
      overpay: z.number().min(1),
      rebuildMaxAge: z.number().int(),
      coreRank: z.number().int().min(1),
    }),
    /** FA: a contender adds ageBonus OVR points to players of contendAge+, a rebuilding club to rebuildAge or younger. */
    fa: z.strictObject({
      contendAge: z.number().int(),
      rebuildAge: z.number().int(),
      ageBonus: z.number().min(0),
    }),
    /** Undrafted rookies the AI signs at O7. */
    udfa: z.strictObject({ years: z.number().int().min(1) }),
    /** Who can be on the practice squad (D-17). */
    practiceSquad: z.strictObject({ maxAge: z.number().int() }),
    /**
     * A street free agent (T4-16): when a club is below a group's minimum and no free agent of the
     * group is left in the league, a player of `position[group]` is made at OVR `ovr`, age `age`.
     */
    street: z.strictObject({
      ovr: z.number(),
      age: z.number().int(),
      position: z.record(z.string(), z.string()),
    }),
    /** The O8 cutdown: OVR + youth points by mode for players of youthAge or younger. */
    cutdown: z.strictObject({
      youth: z.record(z.string(), z.number()),
      youthAge: z.number().int(),
    }),
    /** First-round rookies' fifth-year option: the AI takes it at minOvr+; salary = max(rookie salary, ask × share). */
    option: z.strictObject({ minOvr: z.number(), share: z.number().positive() }),
    /**
     * The clubs' colours (T4-15, ADR-007): a style (FA-, draft-led or balanced) by personality or
     * by lot, and the GM's eye (acumen −1..1): the SD of its misjudgement of players' OVR, smaller
     * for the style's own market (`ownMarket` ×). By mode and style: the payroll it aims at (share
     * of the cap), its FA offers (× the ask) and the youth points of the cutdown.
     */
    profile: z.strictObject({
      styleOf: z.record(z.string(), z.enum(['FA', 'DRAFT', 'BALANCED'])),
      styleWeights: z.strictObject({
        FA: z.number().min(0),
        DRAFT: z.number().min(0),
        BALANCED: z.number().min(0),
      }),
      eye: z.strictObject({
        best: z.number().min(0),
        worst: z.number().min(0),
        ownMarket: z.number().positive(),
      }),
      payroll: z.record(z.string(), z.number().positive()),
      payrollStyle: z.record(z.string(), z.number()),
      faBid: z.record(z.string(), z.number().positive()),
      faBidStyle: z.record(z.string(), z.number().positive()),
      youthStyle: z.record(z.string(), z.number()),
      /**
       * The front office's quality (D-21, T6-02; the GM's acumen −1…1 drives it): the practice and
       * coaching's growth × (1 + growth·q), the payroll used + payroll·q of the cap, and the
       * re-signing price × (1 − resign·q) (a good front signs its core early and well), the yearly
       * decline × (1 − decline·q) (its conditioning and medical work).
       */
      front: z.strictObject({
        growth: z.number().min(0),
        payroll: z.number().min(0),
        resign: z.number().min(0).max(0.5),
        decline: z.number().min(0).max(1),
      }),
    }),
    /**
     * The contend–rebuild cycle (T4-15), decided at O1: a contender stays while it wins
     * (win share ≥ contend.keep) for up to contend.maxYears, then rebuilds if it is old or losing,
     * else is middle; a rebuild lasts rebuild.minYears at least and opens its window when the
     * team is young or winning, or after rebuild.maxYears; a middle club goes for it at
     * middle.contend+ and rebuilds at middle.rebuild- or when old. A rebuild that wins rebuild.middle+
     * (or has lasted maxYears) becomes middle; rebuild.win+ or a young team goes straight to contend.
     */
    cycle: z.strictObject({
      contend: z.strictObject({ keep: z.number(), maxYears: z.number().int().min(1) }),
      rebuild: z.strictObject({
        minYears: z.number().int().min(1),
        maxYears: z.number().int().min(1),
        win: z.number(),
        middle: z.number(),
      }),
      middle: z.strictObject({ contend: z.number(), rebuild: z.number() }),
      oldAge: z.number(),
      youngAge: z.number(),
    }),
  }),
});
export type Economy = z.infer<typeof EconomySchema>;

/** Position group of the roster rules (docs/02 §9.1). */
export function rosterGroup(position: string): string {
  if (position === 'OT' || position === 'OG' || position === 'C') return 'OL';
  if (position === 'DE' || position === 'DT') return 'DL';
  if (position === 'OLB' || position === 'ILB') return 'LB';
  if (position === 'FB') return 'RB';
  return position;
}
