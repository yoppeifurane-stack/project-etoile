/**
 * The goals' spine (T19-01, ADR-025 A, docs/02 §17.1): the owner's goal of the season, by tiers
 * (3 wins → a winning record → the playoffs → the division → the Étoile Bowl), the progress of
 * this season's, and the rewards that come with the season's change. A tier met moves to the next;
 * one missed is the same the next season (no penalty). Two playoffs in a row from the division's
 * tier make the goal the Bowl. Pure: the same seasons give the same goals.
 * @see docs/02_gdd.md §17.1
 */

/** The goals' tiers, in their order (content/goals.json). */
export const GOAL_TIERS = ['WINS3', 'WINNING', 'PLAYOFF', 'DIVISION', 'BOWL'] as const;
export type GoalTier = (typeof GOAL_TIERS)[number];

/** A tier's reward, given at the season's change (content/goals.json). */
export interface GoalReward {
  /** Next season's money from the owner ($M). */
  readonly cashM: number;
  /** The club's popularity. */
  readonly popularity: number;
}

/** The numbers (content/goals.json). */
export interface GoalsConfig {
  /** The tier of the first season. */
  readonly first: GoalTier;
  /** The wins of `WINS3`. */
  readonly wins: number;
  /** Seasons in the playoffs in a row that make the goal the Bowl (from the division's tier). */
  readonly bowlStreak: number;
  readonly rewards: Readonly<Record<GoalTier, GoalReward>>;
}

/** A season's goal as kept in the save: its tier, and how it ended (absent while it runs). */
export interface SeasonGoal {
  readonly year: number;
  readonly tier: GoalTier;
  readonly result?: 'MET' | 'MISSED';
  /** The club was in the playoffs that season (kept at the year's end). */
  readonly playoffs?: boolean;
}

/** What the season has done so far, for the progress. */
export interface GoalRecord {
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
  /** Regular-season games left. */
  readonly left: number;
  /** In the playoffs (known once the regular season is over). */
  readonly playoffs?: boolean;
  /** First in its division at the regular season's end. */
  readonly division?: boolean;
  /** Won the Étoile Bowl. */
  readonly bowl?: boolean;
  /** The regular season is over (a winning record or a berth is final). */
  readonly regularOver: boolean;
}

/** The season's progress: the count toward the goal, and whether it is met (or can no longer be). */
export interface GoalProgress {
  readonly tier: GoalTier;
  /** 「2/3勝」: the count and its target (the wins for WINS3 and WINNING). */
  readonly current: number;
  readonly target: number;
  readonly met: boolean;
  /** It can no longer be met this season. */
  readonly out: boolean;
}

const tierIndex = (t: GoalTier) => GOAL_TIERS.indexOf(t);

/**
 * The goal of the season after `prev` (its result and the playoffs of the seasons before it, the
 * latest last). Met: the next tier (up to the division); missed: the same. From the division's
 * tier, `bowlStreak` playoffs in a row make it the Bowl; the Bowl with the streak broken goes back
 * to the division.
 * @see docs/02 §17.1
 */
export function nextGoalTier(prev: SeasonGoal, history: readonly SeasonGoal[], cfg: GoalsConfig): GoalTier {
  const streak = [...history, prev].slice(-cfg.bowlStreak);
  const inARow = streak.length === cfg.bowlStreak && streak.every((g) => g.playoffs === true);
  const division = tierIndex('DIVISION');
  if (tierIndex(prev.tier) >= division) return inARow ? 'BOWL' : 'DIVISION';
  if (prev.result !== 'MET') return prev.tier;
  return GOAL_TIERS[Math.min(tierIndex(prev.tier) + 1, division)]!;
}

/**
 * The goal of a save with no goal kept yet (a save from before T19-01): by its seasons played,
 * the tiers in their order up to the division.
 * @see docs/02 §17.1
 */
export function goalForSeasonIndex(index: number, cfg: GoalsConfig): GoalTier {
  const from = tierIndex(cfg.first);
  return GOAL_TIERS[Math.min(from + Math.max(0, index), tierIndex('DIVISION'))]!;
}

/**
 * The season's progress toward its goal.
 * @see docs/02 §17.1
 */
export function goalProgress(tier: GoalTier, r: GoalRecord, cfg: GoalsConfig): GoalProgress {
  const played = r.wins + r.losses + r.ties;
  switch (tier) {
    case 'WINS3':
      return { tier, current: r.wins, target: cfg.wins, met: r.wins >= cfg.wins, out: r.wins + r.left < cfg.wins };
    case 'WINNING': {
      // More wins than losses at the regular season's end: the wins needed over the games played and left.
      const target = Math.floor((played + r.left) / 2) + 1;
      const met = r.regularOver ? r.wins > r.losses : r.wins > r.losses + r.left;
      const out = !met && (r.regularOver || r.wins + r.left <= r.losses);
      return { tier, current: r.wins, target, met, out };
    }
    case 'PLAYOFF':
      return { tier, current: r.playoffs ? 1 : 0, target: 1, met: r.playoffs === true, out: r.regularOver && r.playoffs !== true };
    case 'DIVISION':
      return { tier, current: r.division ? 1 : 0, target: 1, met: r.division === true, out: r.regularOver && r.division !== true };
    case 'BOWL':
      return { tier, current: r.bowl ? 1 : 0, target: 1, met: r.bowl === true, out: r.regularOver && r.playoffs !== true };
  }
}

/**
 * The reward of a season's goal: the tier's when met, nothing when missed (no penalty).
 * @see docs/02 §17.1
 */
export function goalReward(g: SeasonGoal, cfg: GoalsConfig): GoalReward | undefined {
  return g.result === 'MET' ? cfg.rewards[g.tier] : undefined;
}

/** The week's goal: the game (the opponent, home or away) and the practice's focus. */
export interface WeekGoal {
  readonly game?: { readonly opponent: string; readonly home: boolean; readonly days: number };
  readonly focus?: string;
}

/**
 * The week's goal from the week's schedule: the game not yet played and the practice's focus unit.
 * @see docs/02 §17.1
 */
export function weekGoal(game: { readonly opponent: string; readonly home: boolean; readonly played: boolean; readonly days: number } | undefined, focus: string | undefined): WeekGoal {
  return {
    ...(game && !game.played ? { game: { opponent: game.opponent, home: game.home, days: game.days } } : {}),
    ...(focus ? { focus } : {}),
  };
}
