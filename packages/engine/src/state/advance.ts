/**
 * advanceState: the previous state + one play's outcome → the next state (docs/03 §5.6 rows 1–11).
 * Pure: never modifies its input. All spots come from the rule set.
 * Clock, end of period, two-minute warning and overtime (rows 12–14) are T1-02.
 * @see docs/03_football_engine.md §2, §5.6
 */
import type { RuleSet } from '@etoile/content';
import { FIRST_DOWN10, GOAL10, TENTHS, opp, type GameState, type TeamSide } from './game-state.ts';
import type {
  FieldGoalOutcome,
  KickoffOutcome,
  PatOutcome,
  PenaltyOutcome,
  PlayOutcome,
  PuntOutcome,
  ScrimmageOutcome,
  TurnoverOutcome,
} from './outcome.ts';

const spot10 = (yards: number) => yards * TENTHS;

/** Distance for a new 1st down at `ballOn10`: 10 yd, or to the goal line when inside the 10. */
const firstDownDistance = (ballOn10: number) => Math.min(FIRST_DOWN10, GOAL10 - ballOn10);

/** Every result starts from the previous state with the play counted. */
const next = (gs: GameState): GameState => ({ ...gs, playNo: gs.playNo + 1 });

function addScore(gs: GameState, side: TeamSide, points: number): GameState {
  return { ...gs, score: { ...gs.score, [side]: gs.score[side] + points } };
}

/** 1st & 10 (or goal) for `side` at `ballOn10` in its own frame. */
function series(gs: GameState, side: TeamSide, ballOn10: number): GameState {
  const newDrive = side !== gs.possession || gs.phase !== 'SCRIMMAGE';
  return {
    ...gs,
    phase: 'SCRIMMAGE',
    possession: side,
    ballOn10,
    down: 1,
    distance10: firstDownDistance(ballOn10),
    driveNo: newDrive ? gs.driveNo + 1 : gs.driveNo,
  };
}

function touchdown(gs: GameState, side: TeamSide, rules: RuleSet): GameState {
  const ballOn10 = GOAL10 - spot10(rules.pat.kickSpot);
  const scored = addScore(gs, side, rules.scoring.touchdown);
  return {
    ...scored,
    phase: 'PAT',
    possession: side,
    ballOn10,
    down: 1,
    distance10: GOAL10 - ballOn10,
  };
}

function kickoffBy(gs: GameState, kicker: TeamSide, rules: RuleSet): GameState {
  return {
    ...gs,
    phase: 'KICKOFF',
    possession: kicker,
    ballOn10: spot10(rules.kickoff.spot),
    down: 1,
    distance10: FIRST_DOWN10,
  };
}

/** `scoredOn` was tackled in its own end zone: 2 for the other team, free kick from the 20. */
function safety(gs: GameState, scoredOn: TeamSide, rules: RuleSet): GameState {
  const scored = addScore(gs, opp(scoredOn), rules.scoring.safety);
  return {
    ...scored,
    phase: 'FREE_KICK',
    possession: scoredOn,
    ballOn10: spot10(rules.safetyFreeKickSpot),
    down: 1,
    distance10: FIRST_DOWN10,
  };
}

/** Rows 1–5: gain, touchdown, first down, downs, turnover on downs, safety. */
function scrimmage(gs: GameState, out: ScrimmageOutcome, rules: RuleSet): GameState {
  const ballOn10 = gs.ballOn10 + out.yards10;
  if (ballOn10 >= GOAL10) return touchdown(gs, gs.possession, rules);
  if (ballOn10 <= 0) return safety(gs, gs.possession, rules);
  const line10 = gs.ballOn10 + gs.distance10;
  if (ballOn10 >= line10) return series(gs, gs.possession, ballOn10);
  if (gs.down < 4) {
    return {
      ...gs,
      ballOn10,
      down: (gs.down + 1) as GameState['down'],
      distance10: line10 - ballOn10,
    };
  }
  return series(gs, opp(gs.possession), GOAL10 - ballOn10);
}

/** Row 6: the defense gains possession and returns. */
function turnover(gs: GameState, out: TurnoverOutcome, rules: RuleSet): GameState {
  const defense = opp(gs.possession);
  const end10 = out.at10 - out.return10; // offense frame
  if (end10 <= 0) return touchdown(gs, defense, rules);
  if (end10 >= GOAL10) return series(gs, defense, spot10(rules.turnoverTouchbackSpot));
  return series(gs, defense, GOAL10 - end10);
}

/** Row 7. A return ending in the receiving end zone is a touchback (§2.2). */
function punt(gs: GameState, out: PuntOutcome, rules: RuleSet): GameState {
  const kicker = gs.possession;
  const receiver = opp(kicker);
  const touchback = () => series(gs, receiver, spot10(rules.punt.touchbackSpot));
  switch (out.result) {
    case 'TOUCHBACK':
      return touchback();
    case 'RETURN':
      if (out.end10 <= 0) return touchdown(gs, receiver, rules);
      if (out.end10 >= GOAL10) return touchback();
      return series(gs, receiver, GOAL10 - out.end10);
    case 'KICKING_RECOVERS':
      if (out.end10 >= GOAL10) return touchdown(gs, kicker, rules);
      return series(gs, kicker, out.end10); // the kicking team's drive continues
  }
}

/** Row 8. A miss: the spot of the kick or the opponent's 20, whichever is better for them. */
function fieldGoal(gs: GameState, out: FieldGoalOutcome, rules: RuleSet): GameState {
  if (out.good)
    return kickoffBy(addScore(gs, gs.possession, rules.scoring.fieldGoal), gs.possession, rules);
  const kickSpot10 = gs.ballOn10 - spot10(rules.fieldGoal.snapDepth);
  const ballOn10 = Math.max(GOAL10 - kickSpot10, spot10(rules.fieldGoal.missMinSpot));
  return series(gs, opp(gs.possession), ballOn10);
}

/** Row 9. The team that scored the touchdown kicks off afterwards. */
function pat(gs: GameState, out: PatOutcome, rules: RuleSet): GameState {
  const scorer = gs.possession;
  let after = gs;
  if (out.good) {
    const points = out.attempt === 'KICK' ? rules.scoring.patKick : rules.scoring.twoPoint;
    after = addScore(after, scorer, points);
  } else if (out.defenseReturn) {
    after = addScore(after, opp(scorer), rules.scoring.twoPoint);
  }
  return kickoffBy(after, scorer, rules);
}

/** Row 10 (kickoff and free kick). A return ending in the receiving end zone is a touchback (§2.2). */
function kickoff(gs: GameState, out: KickoffOutcome, rules: RuleSet): GameState {
  const kicker = gs.possession;
  const receiver = opp(kicker);
  const touchback = () => series(gs, receiver, spot10(rules.kickoff.touchbackSpot));
  switch (out.result) {
    case 'TOUCHBACK':
      return touchback();
    case 'SHORT':
      return series(gs, receiver, spot10(rules.kickoff.shortSpot));
    case 'RETURN':
      if (out.end10 >= GOAL10) return touchdown(gs, receiver, rules);
      if (out.end10 <= 0) return touchback();
      return series(gs, receiver, out.end10);
    case 'ONSIDE_RECOVERED':
      if (out.end10 >= GOAL10) return touchdown(gs, kicker, rules);
      return series(gs, kicker, out.end10);
  }
}

/** The last spot before the goal line a spot foul in the end zone can give (the 1). */
const ONE_YARD_LINE10 = GOAL10 - TENTHS;

/**
 * Row 11. From the previous spot, half the distance to the goal at most; DPI is a spot foul.
 * Offensive fouls replay the down. Defensive fouls give a first down when the line is reached
 * or the foul carries one. @see docs/03 §2.2, §9
 */
function penalty(gs: GameState, out: PenaltyOutcome): GameState {
  const line10 = gs.ballOn10 + gs.distance10;
  if (out.by === 'OFFENSE') {
    const yards10 = Math.min(out.yards10, Math.floor(gs.ballOn10 / 2));
    const ballOn10 = gs.ballOn10 - yards10;
    return { ...gs, ballOn10, distance10: line10 - ballOn10 };
  }
  const toGoal10 = GOAL10 - gs.ballOn10;
  const ballOn10 =
    out.spot10 !== undefined
      ? Math.min(out.spot10, ONE_YARD_LINE10)
      : gs.ballOn10 + Math.min(out.yards10, Math.floor(toGoal10 / 2));
  if (out.autoFirstDown || ballOn10 >= line10) return series(gs, gs.possession, ballOn10);
  return { ...gs, ballOn10, distance10: line10 - ballOn10 };
}

const PHASE_OF: Record<PlayOutcome['type'], readonly GameState['phase'][]> = {
  SCRIMMAGE: ['SCRIMMAGE'],
  TURNOVER: ['SCRIMMAGE'],
  PUNT: ['SCRIMMAGE'],
  FIELD_GOAL: ['SCRIMMAGE'],
  PENALTY: ['SCRIMMAGE'],
  PAT: ['PAT'],
  KICKOFF: ['KICKOFF', 'FREE_KICK'],
};

/**
 * The next state after one play. Throws when the outcome cannot happen in the current phase
 * (a programming error in the caller).
 * @see docs/03 §5.6 rows 1–11
 */
export function advanceState(gs: GameState, out: PlayOutcome, rules: RuleSet): GameState {
  if (!PHASE_OF[out.type].includes(gs.phase)) {
    throw new Error(`a ${out.type} outcome cannot happen in phase ${gs.phase}`);
  }
  const base = next(gs);
  switch (out.type) {
    case 'SCRIMMAGE':
      return scrimmage(base, out, rules);
    case 'TURNOVER':
      return turnover(base, out, rules);
    case 'PUNT':
      return punt(base, out, rules);
    case 'FIELD_GOAL':
      return fieldGoal(base, out, rules);
    case 'PAT':
      return pat(base, out, rules);
    case 'KICKOFF':
      return kickoff(base, out, rules);
    case 'PENALTY':
      return penalty(base, out);
  }
}
