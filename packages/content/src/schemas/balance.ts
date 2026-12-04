/**
 * `content/balance.json` — engine coefficients. The shape is exactly docs/03 §15;
 * adding a coefficient means updating this schema and §15 together.
 * @see docs/03_football_engine.md §15
 */
import { z } from 'zod';
import { VersionSchema, intRange } from './common.ts';
import { PlayFamilySchema } from './play.ts';

/** Any finite coefficient (may be negative, e.g. drifts and logit bases). */
const C = z.number().finite();

/** Position groups for fatigue and substitutions (docs/03 §11.8, §12.1). */
export type FatigueGroup = 'DL' | 'LB' | 'CB' | 'S' | 'WR' | 'RB' | 'TE' | 'OL' | 'QB';

/** Down-and-distance buckets with their own fit (4_X uses the 3rd-down bucket). @see docs/03 §11.1 */
export const DOWN_DISTANCE_FIT = [
  '1_10',
  '1_LONG',
  '2_SHORT',
  '2_MED',
  '2_LONG',
  '3_SHORT',
  '3_MED',
  '3_LONG',
  '3_XLONG',
] as const;
/** Field zones. @see docs/03 §11.1 */
export const FIELD_ZONES = ['BACKED_UP', 'OWN', 'MID', 'FRINGE', 'RED', 'GOAL'] as const;
/** Time and score situations. @see docs/03 §11.1 */
export const TIME_SITUATIONS = ['NORMAL', 'TWO_MIN', 'FOUR_MIN', 'DESPERATION'] as const;
/** Standard deviations must be positive. */
const Sigma = z.number().finite().positive();

export const BalanceSchema = z.strictObject({
  version: VersionSchema,
  /** Pass rush (docs/03 §6.2.2). */
  rush: z.strictObject({
    base: C,
    k: C,
    sigma: Sigma,
    minWin: C,
    maxWin: C,
    doubleTeamBonus: C,
    travelBase: C,
    travelK: C,
    travelMin: C,
    travelMax: C,
    freeRusherBase: C,
    freeRusherSpread: C,
    freeRusherSpdK: C,
    pocketK: C,
    bootBacksideDelay: C,
  }),
  /** Blitz pickup by a back or tight end (docs/03 §6.2.1). */
  pickup: z.strictObject({ base: C, k_awr: C, k_block: C }),
  /** Dropback seconds (docs/03 §6.2.3). */
  drop: z.strictObject({
    SG_QUICK: C,
    SG_3: C,
    SG_5: C,
    UC_3: C,
    UC_5: C,
    UC_7: C,
    PA_UC: C,
    PA_SG: C,
    BOOT: C,
  }),
  release: z.strictObject({
    base: C,
    k: C,
    winBonus: C,
    lossPenalty: C,
    lossDelay: C,
    offCushionShort: C,
  }),
  man: z.strictObject({
    k_rr: C,
    k_spd: C,
    k_quick: C,
    rubBonus: C,
    deepHelp: C,
    robberHelp: C,
    uncovered: C,
  }),
  /** Zone separation and attention (docs/03 §6.5.3–6.5.4). */
  zone: z.strictObject({
    Z0: C,
    Z1: C,
    k_rr: C,
    k_awr: C,
    maxLoad: C,
    flowWindow: C,
    areaThreshold: C,
    qualityBase: C,
    qualityK: C,
    patternCenter: C,
    patternScale: C,
    patternMax: C,
  }),
  /**
   * Defending the sticks on 3rd and 4th down (docs/03 §6.5.6, T1-24b): zone defenders sit at the
   * marker (separation − sepPenalty for routes caught within `markerWindow` yards of it) and rally on a
   * catch short of it (+ tackleShort to each tackle logit). Only from `minDown` with at least
   * `minDistance` yards to go.
   */
  stick: z.strictObject({
    minDown: z.number().int().min(1).max(4),
    minDistance: C,
    markerWindow: z.number().finite().min(0),
    sepPenalty: C,
    tackleShort: C,
  }),
  sep: z.strictObject({
    sigma: Sigma,
    driftShortMan: C,
    driftDeepK: C,
    driftDeepCap: C,
    driftZone: C,
    driftScramble: C,
    /** Added to every separation at the catch: calibrates the scale (T1-10c). */
    catchOffset: C,
    /** SD of extra spread at the catch point (0 = none, no random draw) (T1-10c). */
    catchSpread: z.number().finite().min(0),
  }),
  /** The quarterback's read (docs/03 §6.6). */
  qb: z.strictObject({
    thrBase: C,
    hurryWindow: C,
    readTimeBase: C,
    readTimeK: C,
    readTimeCenter: C,
    noiseBase: C,
    noiseK: C,
    aggressionK: C,
    gunslingerBonus: C,
    thirdDownPenalty: C,
    checkdownBonus: C,
    pressureThrowSlack: C,
    anticipationBase: C,
    anticipationK: C,
    anticipationMax: C,
  }),
  /** Moving in the pocket when the first pressure comes (docs/03 §6.7 step 0, T1-10b). */
  pocket: z.strictObject({ edgeBase: C, insideBase: C, k_pkt: C, edgeGain: C, insideGain: C }),
  /** Under pressure (docs/03 §6.7). */
  escape: z.strictObject({ base: C, k_mob: C, k_pkt: C, extraMin: C, extraMax: C }),
  throwAway: z.strictObject({ center: C, k: C, min: C, max: C }),
  sack: z.strictObject({ mean: C, sd: Sigma, min: C, max: C, finishBase: C, finishK: C }),
  strip: z.strictObject({ base: C, k_hit: C, k_car: C, defenseRecovery: C }),
  /** Range, ball speed, air time, separation at the catch (docs/03 §6.8.1–6.8.2). */
  air: z.strictObject({
    maxAirBase: C,
    maxAirK: C,
    speedBase: C,
    speedK: C,
    base: C,
    noise: C,
    goSepFull: C,
    longThrowStart: C,
    longThrowPen: C,
    longThrowThpScale: C,
    armK: C,
    closeBase: C,
    closeK: C,
    closeCenter: C,
  }),
  /** Ball quality (docs/03 §6.8.3). */
  throw: z.strictObject({
    qMeanBase: C,
    qMeanK: C,
    qSigma: Sigma,
    hurryPen: C,
    movePen: C,
    attrScale: C,
    chemistryK: C,
  }),
  /** Catch decision tree (docs/03 §6.8.4). */
  catch: z.strictObject({
    base: C,
    k_cth: C,
    k_q: C,
    contestPen: C,
    k_cit: C,
    qCenter: C,
    wildQ: C,
    dropQ: C,
    perfectQ: C,
    contestSep: C,
    wildIntBase: C,
    wildIntK: C,
    wildSepRef: C,
  }),
  pd: z.strictObject({
    base: C,
    k_sep: C,
    k_bsk: C,
    k_q: C,
    intBase: C,
    sepRef: C,
    intK: C,
    intBskCenter: C,
    intQK: C,
    intQRef: C,
  }),
  /** Yards after the catch (docs/03 §6.9). */
  yac: z.strictObject({
    /** Scales the yards before the tackle chain (T1-10c). */
    baseScale: C,
    sepK: C,
    sepFloor: C,
    perfectBonus: C,
    sd: Sigma,
    sidelineOob: C,
    sidelineOobTwoMin: C,
  }),
  tackle: z.strictObject({
    base: C,
    k: C,
    rally: C,
    missGain: C,
    missSd: Sigma,
    fallBase: C,
    fallK: C,
    fallSd: Sigma,
    breakawayMean: C,
    breakawaySpdK: C,
  }),
  pass: z.strictObject({ intReturnMean: C }),
  /** Play-action: run-fake bite of linebackers and safeties (docs/03 §6.10.1, T1-11). */
  pa: z.strictObject({
    biteBase: C,
    /** Per point of PAC − PRC. */
    k_fake: C,
    /** Per unit of (run success rate − runSetupCenter). */
    k_runSetup: C,
    runSetupCenter: z.number().finite().min(0).max(1),
    /** Pseudo-runs at runSetupCenter added to this game's runs (shrinks early-game swings). */
    runSetupPrior: z.number().finite().min(0),
    /** Logit on 1_10 and 2_SHORT (docs/03 §11.1). */
    goodSituation: C,
    /** Logit on every other down and distance. */
    badSituation: C,
    /** Share of a bitten zone defender's responsibility lost on the cells behind him (I, D). */
    zoneRespLoss: z.number().finite().min(0).max(1),
    /** Yards of separation a bitten man defender gives up. */
    manSepBonus: C,
  }),
  /** Screens: blockers against nearby defenders (docs/03 §6.10.2, T1-11). */
  screen: z.strictObject({
    /** Block check logit: blockBase + blockK × (IMB − BSH). */
    blockBase: C,
    blockK: C,
    /** Separation used for the catch check (nobody can play the ball). */
    catchSep: C,
    /** Mean yards before the first tackle when a nearby defender is free. */
    contactYards: C,
    /** Yards added to the route's YAC base when every nearby defender is blocked. */
    openGain: C,
    /** Tackle attempts before a breakaway (levels, docs/03 §6.9). */
    maxTacklers: z.number().int().min(1).max(5),
  }),
  /** Seconds from the snap to the whistle (docs/03 §10.1). */
  playTime: z.strictObject({
    complete: C,
    yacK: C,
    incomplete: intRange(1, 20),
    sack: intRange(1, 20),
    /** Runs: seconds + runK × yards gained (T1-13). */
    run: intRange(1, 20),
    runK: C,
    /** Punts, kick returns, field goals; onside kicks in whole seconds (T1-14, §10.1). */
    punt: intRange(1, 20),
    kickReturn: intRange(1, 20),
    fieldGoal: intRange(1, 20),
    onside: z.number().int().min(0).max(20),
  }),
  /** Run blocking (docs/03 §7.2–7.3). */
  runBlock: z.strictObject({
    base: C,
    k: C,
    doubleTeam: C,
    /** Zone double team: a lineman climbs to the second level (T1-12). */
    climbBase: C,
    /** Per point of (0.5 RBF + 0.5 AWR − 70). */
    climbK: C,
    /** The defense's read: expectK × (pass expectation − expectCenter) on every block (T1-24). */
    expectK: C,
    expectCenter: C,
    /** Draw: logit on blocks against defensive linemen at full pass expectation. */
    drawMax: C,
  }),
  /** Lanes, the runner and contact (docs/03 §7.4–7.6). */
  run: z.strictObject({
    ybcBase: C,
    ybcK: C,
    visionDiv: C,
    unblockedPen: C,
    /** Yards to first contact per point of ACC − 70, and their spread (T1-13). */
    accK: C,
    ybcSd: Sigma,
    /**
     * Yards added before the first contact when nobody is at the lane on the first level
     * (level2Gain) and also on the second (level3Gain). T1-13.
     */
    level2Gain: C,
    level3Gain: C,
    /** Lowest yards to first contact without / with penetration. */
    minYbc: C,
    penMinYbc: C,
    /** Lane quality per nearby block: + blockWin if won, − blockLoss if lost (× closeness). */
    blockWin: C,
    blockLoss: C,
    /** Blocks within this many gaps of a lane count (weight 1 − d / laneRadius). */
    laneRadius: C,
    /** An unblocked defender within this many gaps fits the lane. */
    fitRadius: C,
    /** fitQuality = clamp(((PRC + PUR) / 2 − fitCenter) / fitScale, 0, 1). */
    fitCenter: C,
    fitScale: C,
    /** Cutback bonus when a backside linebacker over-pursues (PUR − PRC ≥ overflowGap). */
    cutbackBonus: C,
    overflowGap: C,
    /** Penetration: penBase + penK × (ACC − 70), for a lost block on a lineman near the lane. */
    penBase: C,
    penK: C,
    /** A second defender this close at the same level may rally: rallyBase + rallyK × (PUR − 70). */
    rallyRadius: C,
    rallyBase: C,
    rallyK: C,
    /** Lanes at |position| ≥ outsideLane end out of bounds with oobOutside, others oobInside. */
    outsideLane: C,
    oobOutside: z.number().finite().min(0).max(1),
    oobInside: z.number().finite().min(0).max(1),
  }),
  /** QB sneak (docs/03 §7.8): base + k × (push − hold); success gains 1 + Exp(extraMean). */
  sneak: z.strictObject({ base: C, k: C, extraMean: C }),
  /**
   * Scramble runs (docs/03 §6.7): yards ~ N(base − spyPen [spy] − containK × extra edge rushers
   * beyond edgeCount + spdK × (SPD − 70), sd); the quarterback slides at first contact.
   */
  scramble: z.strictObject({
    base: C,
    spyPen: C,
    containK: C,
    edgeCount: C,
    spdK: C,
    sd: Sigma,
    oob: z.number().finite().min(0).max(1),
  }),
  /** Fumbles per contact and what follows (docs/03 §7.7). */
  fumble: z.strictObject({
    base: C,
    k_car: C,
    k_hit: C,
    /** Logit when a second tackler rallied (gang tackle). */
    gang: C,
    defenseRecovery: z.number().finite().min(0).max(1),
    returnMean: C,
    /** Share of defensive recoveries returned for a touchdown. */
    returnTd: z.number().finite().min(0).max(1),
  }),
  /** Field goals and PATs (docs/03 §8.3). */
  fg: z.strictObject({
    base: C,
    slope: C,
    rangeBase: C,
    rangeK: C,
    /** slope × (1 − slopeKpwK × (KPW − center)); accuracy kacK × (KAC − center). T1-14. */
    slopeKpwK: C,
    center: C,
    kacK: C,
    /** Logit per yard beyond the range. */
    outOfRangeK: C,
    /** Clutch: −clutchPen × (1 − CMP / 100). */
    clutchPen: C,
    block: z.number().finite().min(0).max(1),
  }),
  /** Punts (docs/03 §8.2). */
  punt: z.strictObject({
    grossBase: C,
    grossK: C,
    sigma: Sigma,
    /** Hang time: hangBase + hangK × (KPW − 70) + N(0, hangSd). T1-14. */
    hangBase: C,
    hangK: C,
    hangSd: Sigma,
    /** Pin attempts from the ball on this yard line (own frame) or beyond: aim pinShort yards short of the goal line. */
    pinFrom: C,
    pinShort: C,
    /** Pin landing spread: pinSdBase − pinSdK × (KAC − 70). */
    pinSdBase: C,
    pinSdK: C,
    /** Fair catch probability: fairBase + fairHangK × (hang − hangBase) + fairPinned if pinned. */
    fairBase: C,
    fairHangK: C,
    fairPinned: C,
    /** Return: returnBase + returnK × (RET − COV) − returnHangK × (hang − hangBase), sd returnSd. */
    returnBase: C,
    returnK: C,
    returnHangK: C,
    returnSd: Sigma,
    breakaway: z.number().finite().min(0).max(1),
    breakawayMean: C,
    muff: z.number().finite().min(0).max(1),
    /** Not fair-caught and not returned (downed, out of bounds): share of the rest. T1-14. */
    noReturn: z.number().finite().min(0).max(1),
    block: z.number().finite().min(0).max(1),
    /** A blocked punt: the receiving team takes over this many yards behind the snap. */
    blockBack: C,
  }),
  /** Kickoffs (docs/03 §8.1). Kickoff spots are rules (rules.json `kickoff`), not coefficients. */
  kickoff: z.strictObject({
    returnMean: C,
    returnK: C,
    /** T1-14 */
    returnSd: Sigma,
    /** Catch spot in the landing zone: N(catchMean, catchSd) clamped to 0 … catchMax. */
    catchMean: C,
    catchSd: Sigma,
    catchMax: C,
    /** Short of the landing zone: clamp(shortBase − shortK × (KAC − 70), shortMin, shortMax). */
    shortBase: C,
    shortK: C,
    shortMin: C,
    shortMax: C,
    /** A deep kick reaches the end zone: deepBase + deepK × (KPW − 70) (logit). */
    deepBase: C,
    deepK: C,
    breakaway: z.number().finite().min(0).max(1),
    breakawayMean: C,
  }),
  /** Declared onside kick (docs/03 §8.5): base + k × (KAC − 70) (logit). */
  onside: z.strictObject({ base: C, k: C }),
  /** Injuries per contact (T1-20, §12.3). */
  injury: z.strictObject({
    base: C,
    /** × (injBase − INJ / injDiv). */
    injBase: C,
    injDiv: C,
    /** × (1 + (fatigueBelow − energy) / fatigueDiv) below fatigueBelow. */
    fatigueBelow: C,
    fatigueDiv: C,
    /** Severity: share and weeks out (0 = this game only; 99 = season). */
    severity: z
      .array(z.strictObject({ share: z.number().finite().min(0).max(1), weeks: intRange(0, 99) }))
      .min(1),
  }),
  /**
   * Penalties (docs/03 §9). Base chances per player (or per team for delay of game); logit +
   * discipline −disciplineK × (DSC − 70), away crowd (false starts), hard count (offside).
   */
  penalty: z.strictObject({
    /** Offensive holding: a blocker who lost badly (rush win under lostBadlyTime s, or a lost run block at the point of attack). */
    holdingLostBadly: z.number().finite().min(0).max(1),
    holdingBase: z.number().finite().min(0).max(1),
    lostBadlyTime: C,
    disciplineK: C,
    /** The coach's discipline above 50 cuts the team's fouls by up to this share (docs/03 §11.7, T4-11). */
    coachDisciplineMax: z.number().min(0).max(0.9),
    /** Logit on false starts by the away offense (not at a neutral site). */
    crowd: C,
    /** Logit per point of the quarterback's AWR − 70 on offside (hard count). */
    hardCountK: C,
    falseStart: z.number().finite().min(0).max(1),
    offside: z.number().finite().min(0).max(1),
    delayOfGame: z.number().finite().min(0).max(1),
    /** A man defender who lost the release or gave up holdSep yards at the ready time. */
    defensiveHolding: z.number().finite().min(0).max(1),
    holdSep: C,
    /** A thrown deep pass with separation 0 … dpiSepMax at the catch. */
    dpi: z.number().finite().min(0).max(1),
    dpiSepMax: C,
    /** A contested catch (separation under catch.contestSep). */
    opi: z.number().finite().min(0).max(1),
    /** A quarterback hit while throwing, or a hurried throw. */
    roughing: z.number().finite().min(0).max(1),
  }),
  /** Pre-snap reads (docs/03 §5.5, T1-16). */
  presnap: z.strictObject({
    /** Coverage read: idBase + idAwrK (AWR − 70) + idRdpK (RDP − 70) − disguise. */
    idBase: C,
    idAwrK: C,
    idRdpK: C,
    /** Disguise: −(disguisePen + disguiseCoachK × (defPlaycalling − 50)). */
    disguisePen: C,
    disguiseCoachK: C,
    /** Blitz read: blitzIdBase + blitzIdK × (AWR − 70). */
    blitzIdBase: C,
    blitzIdK: C,
    /** Pickup logit when the blitz was read (protection slides). */
    hotPickupBonus: C,
    /**
     * After the snap (T2-16): a quarterback who read the coverage right reads each receiver
     * `knownReadTime` seconds faster and sees separation with `knownNoise` × the noise; one who
     * did not, `unknownReadTime` and `unknownNoise`. Centred so a league read rate leaves the
     * average where it was.
     */
    knownReadTime: C,
    unknownReadTime: C,
    knownNoise: z.number().positive(),
    unknownNoise: z.number().positive(),
    /** Lowest AWR allowed to audible (an ability can grant it). */
    audibleMinAwr: C,
    /** A run checks out when the shown box exceeds its blockers by this many or more. */
    audibleBoxMargin: C,
  }),
  /** Simplified expected points for decisions (docs/03 §11.6). T1-15. */
  ep: z.strictObject({
    base: C,
    ballOnK: C,
    downK: C,
    distanceK: C,
    /** Value of having a PAT to try. */
    patValue: C,
    /** Where the receiving team starts after a kickoff (for the value of kicking off). */
    kickoffStart: C,
    /** 3rd/4th down conversion by yards to go (1, 2, …; the last: that and longer), without a table. */
    conversion: z.array(z.number().min(0).max(1)).min(1),
    /** Net punt yards, without a table. */
    puntNet: C,
  }),
  /** Coach AI (docs/03 §11). Offensive play calling: T1-17. */
  ai: z.strictObject({
    k_match: C,
    repeatPenalty: C,
    /** estMatchup = matchScale × tag score + N(0, matchNoise × (1 − offPlaycalling / 100)). */
    matchScale: C,
    matchNoise: z.number().finite().min(0),
    /** Pseudo-calls per coverage (and per blitz / no blitz) in the opponent's tendency. */
    tendencyPrior: z.number().finite().min(0),
    /** shrunkEPA = Σ EPA / (n + epaPrior); weight × exp(adaptK × adaptability / 100 × shrunkEPA). */
    epaPrior: z.number().finite().min(0),
    adaptK: C,
    /** temperature = tempBase − tempK × offPlaycalling. */
    tempBase: C,
    tempK: C,
    /** Every fit (situation, field, time) is raised to this power (1 = the tables as written). */
    fitPower: C,
    /** Every pass play × passBias, so a balanced plan (50) gives the league's run/pass mix (calibration). */
    passBias: C,
    /** Chance of lining up in an alternate front (fronts.json `alternateOf`), by front id (T7-06). */
    altFrontShare: z.record(z.string(), z.number().finite().min(0).max(1)),
    /** Defense (T1-18): COVERAGE_FIT (coverage id × down & distance) and BLITZ_SIT of §11.3. */
    coverageFit: z.record(
      z.string(),
      z.strictObject(
        Object.fromEntries(DOWN_DISTANCE_FIT.map((b) => [b, C])) as Record<
          (typeof DOWN_DISTANCE_FIT)[number],
          typeof C
        >,
      ),
    ),
    blitzSit: z.strictObject(
      Object.fromEntries(DOWN_DISTANCE_FIT.map((b) => [b, C])) as Record<
        (typeof DOWN_DISTANCE_FIT)[number],
        typeof C
      >,
    ),
    /** League pass rate by down & distance: the prior of the pass estimate (passPriorN pseudo-plays). */
    passPrior: z.strictObject(
      Object.fromEntries(
        DOWN_DISTANCE_FIT.map((b) => [b, z.number().finite().min(0).max(1)]),
      ) as Record<(typeof DOWN_DISTANCE_FIT)[number], z.ZodNumber>,
    ),
    passPriorN: z.number().finite().min(0),
    /** Noise sd of the pass estimate × (1 − defPlaycalling / 100). */
    pPassNoise: z.number().finite().min(0),
    /** Single-high and zero shells × singleHighBoost when the pass estimate is under singleHighBelow. */
    singleHighBoost: C,
    singleHighBelow: C,
    /** Coverage lean (man / zone) and shell lean of the defensive plan. */
    leanBoost: C,
    /** Disguise chance: disguiseBase + disguiseK × defPlaycalling. */
    disguiseBase: C,
    disguiseK: C,
    /**
     * Game management (T1-19, §11.5). 4th down (T1-25): the choice with the highest expected
     * worth; going for it gets goBias by the plan's aggression and leadingGoBias when leading in
     * the 4th quarter (points of EP).
     */
    goBias: z.strictObject({ CAUTIOUS: C, STANDARD: C, AGGRESSIVE: C }),
    leadingGoBias: C,
    fgMinChance: z.number().finite().min(0).max(1),
    /** A low gameManagement deviates one step cautious: max(0, cautiousBase − cautiousK × GM). */
    cautiousBase: C,
    cautiousK: C,
    /** Possessions left ≈ clock / secondsPerPossession; needed = deficit / pointsPerPossession. */
    secondsPerPossession: C,
    pointsPerPossession: C,
    /** 4th-quarter margins after a touchdown that go for two; the league success estimate. */
    twoPointMargins: z.array(z.number().int()),
    twoPointEstimate: z.number().finite().min(0).max(1),
    /** Deep kickoff share: deepKickBase + deepKickK × (KPW − 70). */
    deepKickBase: C,
    deepKickK: C,
    /** Onside: 4th quarter, at most onsideSeconds left, behind by 1 … onsideMaxDeficit. */
    onsideSeconds: C,
    onsideMaxDeficit: C,
    /** Plays with a sideline route in the two-minute / four-minute offense. */
    sidelineTwoMin: C,
    sidelineFourMin: C,
    /** Timeouts: the defense in the last defenseTimeoutSeconds of the 4th; the offense in its two-minute drill. */
    defenseTimeoutSeconds: C,
    offenseTimeoutSeconds: C,
    /** Spike with the clock running and no timeouts at spikeSeconds or less. */
    spikeSeconds: C,
    /** At lastPlaySeconds or less: a field goal at lastKickMinChance, else a Hail Mary from hailMaryFrom. */
    lastPlaySeconds: C,
    lastKickMinChance: z.number().finite().min(0).max(1),
    hailMaryFrom: C,
    /** Seconds a kneel-down runs off. */
    kneelSeconds: C,
    /** Plays whose first read is a featured player. */
    featuredBonus: C,
    /** DEEP_SHOT weight by the plan's deep-shot frequency. */
    deepBias: z.strictObject({ LOW: C, STANDARD: C, HIGH: C }),
    /** SITUATION_FIT, FIELD_FIT, TIME_FIT of §11.2 (4th down uses the 3rd-down column). */
    situationFit: z.record(
      PlayFamilySchema,
      z.strictObject(
        Object.fromEntries(DOWN_DISTANCE_FIT.map((b) => [b, C])) as Record<
          (typeof DOWN_DISTANCE_FIT)[number],
          typeof C
        >,
      ),
    ),
    fieldFit: z.record(
      PlayFamilySchema,
      z.strictObject(
        Object.fromEntries(FIELD_ZONES.map((b) => [b, C])) as Record<
          (typeof FIELD_ZONES)[number],
          typeof C
        >,
      ),
    ),
    timeFit: z.record(
      PlayFamilySchema,
      z.strictObject(
        Object.fromEntries(TIME_SITUATIONS.map((b) => [b, C])) as Record<
          (typeof TIME_SITUATIONS)[number],
          typeof C
        >,
      ),
    ),
  }),
  /** In-game energy (docs/03 §12.1); the penalty starts below the thresholds. */
  fatigue: z.strictObject({
    physK: C,
    mentalK: C,
    physThreshold: C,
    mentalThreshold: C,
    sidelineRecovery: C,
    halftime: C,
    /** Energy cost per play by position group, and the heavier ones (T1-20, §12.1). */
    baseCost: z.strictObject(
      Object.fromEntries(
        ['DL', 'LB', 'CB', 'S', 'WR', 'RB', 'TE', 'OL', 'QB'].map((g) => [g, C]),
      ) as Record<FatigueGroup, typeof C>,
    ),
    special: z.strictObject({ passRush: C, deepCoverage: C, deepRoute: C, carry: C, scramble: C }),
    /** cost × (costBase − STA / costStaDiv); recovery × (recoveryBase + STA / recoveryStaDiv). */
    costBase: C,
    costStaDiv: C,
    recoveryBase: C,
    recoveryStaDiv: C,
    /** Substitution thresholds by group (§11.8), shifted by the rotation policy. */
    subThreshold: z.strictObject(
      Object.fromEntries(
        ['DL', 'LB', 'CB', 'S', 'WR', 'RB', 'TE', 'OL', 'QB'].map((g) => [g, C]),
      ) as Record<FatigueGroup, typeof C>,
    ),
    rotationShift: z.strictObject({ STARS: C, STANDARD: C, ROTATE: C }),
    /** A rested player comes back at threshold + returnMargin. */
    returnMargin: C,
  }),
  /** Effective attribute pipeline (docs/03 §5.2). */
  eff: z.strictObject({
    condition: z.strictObject({ GREAT: C, GOOD: C, NORMAL: C, POOR: C, AWFUL: C }),
    homeMental: C,
    /** Clutch = last `secondsLeft` of the 4th quarter within `maxMargin` points, or overtime. */
    clutch: z.strictObject({
      k: C,
      center: C,
      secondsLeft: z.number().int().positive(),
      maxMargin: z.number().int().min(0),
    }),
    positionFitK: C,
    /**
     * Talent spread (T1-24): the player part of the value (rating, condition, position fit,
     * scheme, chemistry, abilities) is moved toward `ratingCenter` by this factor; the
     * situation (fatigue, home field, clutch) is added at full size. @see docs/03 §5.2
     */
    spread: z.number().positive().max(1),
    ratingCenter: C,
    min: C,
    max: C,
  }),
  /**
   * The compressed field near the goal line (T1-14b). Compression = max(0, 1 − room / roomFull),
   * room = yards from the line of scrimmage to the end line. @see docs/03 §6.12
   */
  /**
   * Player chemistry (docs/04 §11, T2-09). Effects: QB–receiver accuracy (throw.chemistryK, at most
   * accMax), anticipation readyK × chem (at most readyMax s), perception noise × (1 − chem /
   * noiseDiv); adjacent OL blocking blockK × chem attribute points (at most blockMax); LB–LB run fit
   * fitK × chem; CB–S pattern match patternK × chem (at most patternMax). Growth per snap together
   * gain × (1 − value / gainCap); weekly decay apart; a new teammate starts at `initial`.
   */
  chemistry: z.strictObject({
    accMax: C,
    readyK: C,
    readyMax: C,
    noiseDiv: z.number().positive(),
    blockK: C,
    blockMax: C,
    fitK: C,
    patternK: C,
    patternMax: C,
    gain: C,
    gainCap: z.number().positive(),
    decay: C,
    initial: C,
    /**
     * The chemistry the effects are centred on (T2-15): above it a bonus, below it a penalty,
     * so the league's chemistry separates teams instead of lifting them all.
     */
    center: z.number().min(0).max(100),
  }),
  goalLine: z.strictObject({
    roomFull: z.number().positive(),
    /** Yards of separation at the catch lost at full compression. */
    sepPen: z.number().min(0),
    /** Lane quality lost at full compression (a crowded box). */
    lanePen: z.number().min(0),
    /** A throw lands at least this many yards inside the end line. */
    endLineMargin: z.number().min(0),
  }),
  /** Ability modifiers stacking on the same check / attribute are capped at ± these. @see docs/04 §7.3 */
  abilities: z.strictObject({
    maxLogitPerCheck: z.number().positive(),
    maxAttrBonus: z.number().positive(),
    /** An inherited ability (taught by a coach, `ID~`) works at this share of its effect (docs/04 §12 ⑦, T5-09). */
    inheritedScale: z.number().min(0).max(1),
  }),
  /** Whole seconds run off before the snap while the clock runs, per tempo. @see docs/03 §10.2 */
  clock: z.strictObject({
    hurry: intRange(1, 40),
    normal: intRange(1, 40),
    milk: intRange(1, 40),
    /** Seconds fewer when the clock restarts on the ready signal (early out of bounds). */
    oobRestartDiscount: z.number().int().min(0).max(40),
  }),
  /**
   * The expansion club's start (docs/02 §4.3, ADR-008; not used by the engine): its starting TSI
   * below the AI clubs' mean by difficulty, and at least `belowWorst` under the weakest AI club.
   */
  expansion: z
    .strictObject({
      tsiGap: z.strictObject({
        ROOKIE: z.number(),
        NORMAL: z.number(),
        VETERAN: z.number(),
        LEGEND: z.number(),
      }),
      belowWorst: z.number().min(0),
    })
    .optional(),
});

export type BalanceConfig = z.infer<typeof BalanceSchema>;
