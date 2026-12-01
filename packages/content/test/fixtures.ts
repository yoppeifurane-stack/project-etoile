/**
 * Valid sample content used by the schema tests.
 * The balance and the Smash play are copied from the design docs on purpose:
 * if the docs and the schemas drift apart, these tests fail.
 */

/** docs/03 §15 (kickoff spots live in rules.json, §2.4). */
export function balanceExample() {
  return {
    version: '0.1.0',
    rush: {
      base: 2.9,
      k: 0.045,
      sigma: 0.55,
      minWin: 0.9,
      maxWin: 7.0,
      doubleTeamBonus: 1.0,
      travelBase: 0.55,
      travelK: 0.003,
      travelMin: 0.4,
      travelMax: 0.7,
      freeRusherBase: 1.6,
      freeRusherSpread: 0.4,
      freeRusherSpdK: 0.005,
      pocketK: 0.008,
      bootBacksideDelay: 0.6,
    },
    pickup: { base: 0.8, k_awr: 0.05, k_block: 0.04 },
    drop: {
      SG_QUICK: 0.9,
      SG_3: 1.4,
      SG_5: 1.9,
      UC_3: 1.3,
      UC_5: 1.9,
      UC_7: 2.5,
      PA_UC: 2.4,
      PA_SG: 2.0,
      BOOT: 2.2,
    },
    release: {
      base: 0.3,
      k: 0.06,
      winBonus: 0.5,
      lossPenalty: 0.9,
      lossDelay: 0.3,
      offCushionShort: 0.3,
    },
    man: {
      k_rr: 0.07,
      k_spd: 0.05,
      k_quick: 0.02,
      rubBonus: 0.8,
      deepHelp: 0.8,
      robberHelp: 0.5,
      uncovered: 6.0,
    },
    zone: {
      Z0: 2.3,
      Z1: 1.4,
      k_rr: 0.04,
      k_awr: 0.03,
      maxLoad: 1.6,
      flowWindow: 0.8,
      areaThreshold: 0.5,
      qualityBase: 0.6,
      qualityK: 0.004,
      patternCenter: 50,
      patternScale: 100,
      patternMax: 0.49,
    },
    sep: {
      sigma: 0.55,
      driftShortMan: -0.4,
      driftDeepK: 0.05,
      driftDeepCap: 1.5,
      driftZone: -0.6,
      driftScramble: 0.4,
      catchOffset: 1.7,
      catchSpread: 0,
    },
    qb: {
      thrBase: 1.2,
      hurryWindow: 0.4,
      readTimeBase: 0.62,
      readTimeK: 0.004,
      readTimeCenter: 50,
      noiseBase: 0.2,
      noiseK: 0.012,
      aggressionK: 0.4,
      gunslingerBonus: 0.2,
      thirdDownPenalty: 0.6,
      checkdownBonus: 0.3,
      pressureThrowSlack: 0.8,
      anticipationBase: 0.1,
      anticipationK: 0.004,
      anticipationMax: 0.35,
    },
    pocket: { edgeBase: 0.0, insideBase: -1.0, k_pkt: 0.04, edgeGain: 0.4, insideGain: 0.25 },
    escape: { base: -0.9, k_mob: 0.05, k_pkt: 0.02, extraMin: 0.8, extraMax: 1.5 },
    throwAway: { center: 40, k: 0.6, min: 0.001, max: 0.45 },
    sack: { mean: -7, sd: 2, min: -15, max: -1, finishBase: 0.4, finishK: 0.04 },
    strip: { base: -2.6, k_hit: 0.04, k_car: 0.04, defenseRecovery: 0.55 },
    air: {
      maxAirBase: 35,
      maxAirK: 0.33,
      speedBase: 17,
      speedK: 0.12,
      base: 0.25,
      noise: 1,
      goSepFull: 3,
      longThrowStart: 40,
      longThrowPen: 0.5,
      longThrowThpScale: 120,
      armK: 0.01,
      closeBase: 0.9,
      closeK: 0.006,
      closeCenter: 50,
    },
    throw: {
      qMeanBase: 0.35,
      qMeanK: 0.012,
      qSigma: 0.3,
      hurryPen: 14,
      movePen: 10,
      attrScale: 120,
      chemistryK: 0.06,
    },
    catch: {
      base: 1.7,
      k_cth: 0.035,
      k_q: 2.0,
      contestPen: 0.5,
      k_cit: 0.03,
      qCenter: 0.35,
      wildQ: -0.25,
      dropQ: 0.15,
      perfectQ: 0.55,
      contestSep: 1.0,
      wildIntBase: 0.06,
      wildIntK: 0.1,
      wildSepRef: 1.5,
    },
    pd: {
      base: -0.6,
      k_sep: 1.1,
      k_bsk: 0.03,
      k_q: 1.2,
      intBase: 0.14,
      sepRef: 1.5,
      intK: 0.004,
      intBskCenter: 60,
      intQK: 0.25,
      intQRef: 0.15,
    },
    yac: {
      baseScale: 1,
      sepK: 0.6,
      sepFloor: 0.5,
      perfectBonus: 1.0,
      sd: 1.5,
      sidelineOob: 0.45,
      sidelineOobTwoMin: 0.75,
    },
    tackle: {
      base: 1.1,
      k: 0.045,
      rally: 0.4,
      missGain: 4,
      missSd: 2,
      fallBase: 1.2,
      fallK: 0.03,
      fallSd: 0.8,
      breakawayMean: 12,
      breakawaySpdK: 0.2,
    },
    pass: { intReturnMean: 7 },
    pa: {
      biteBase: 0.2,
      k_fake: 0.04,
      k_runSetup: 2.0,
      runSetupCenter: 0.45,
      runSetupPrior: 8,
      goodSituation: 0.3,
      badSituation: -0.4,
      zoneRespLoss: 0.5,
      manSepBonus: 1.0,
    },
    screen: {
      blockBase: 1.5,
      blockK: 0.04,
      catchSep: 3.0,
      contactYards: 0.0,
      openGain: 3.5,
      maxTacklers: 3,
    },
    playTime: {
      complete: 3.5,
      yacK: 0.15,
      incomplete: { min: 4, max: 6 },
      sack: { min: 4, max: 6 },
      run: { min: 4, max: 6 },
      runK: 0.1,
    },
    runBlock: {
      base: 0.35,
      k: 0.05,
      doubleTeam: 0.9,
      climbBase: 0.85,
      climbK: 0.04,
      drawMax: 0.6,
    },
    run: {
      ybcBase: 0.2,
      ybcK: 2.0,
      visionDiv: 40,
      unblockedPen: 1.2,
      accK: 0.03,
      ybcSd: 1.0,
      level2Gain: 2.5,
      level3Gain: 4,
      minYbc: -1,
      penMinYbc: -5,
      blockWin: 0.6,
      blockLoss: 0.9,
      laneRadius: 2,
      fitRadius: 1,
      fitCenter: 40,
      fitScale: 50,
      cutbackBonus: 0.5,
      overflowGap: 10,
      penBase: -0.4,
      penK: 0.05,
      rallyRadius: 1.5,
      rallyBase: 0.0,
      rallyK: 0.04,
      outsideLane: 3,
      oobOutside: 0.25,
      oobInside: 0.03,
    },
    sneak: { base: 1.39, k: 0.04, extraMean: 0.7 },
    scramble: { base: 6, spyPen: 2, containK: 1, edgeCount: 2, spdK: 0.05, sd: 3, oob: 0.3 },
    fumble: {
      base: -4.8,
      k_car: 0.05,
      k_hit: 0.03,
      gang: 0.3,
      defenseRecovery: 0.5,
      returnMean: 2,
      returnTd: 0.05,
    },
    fg: { base: 3.9, slope: 0.123, rangeBase: 40, rangeK: 0.25 },
    punt: { grossBase: 45, grossK: 0.15, sigma: 4.5 },
    kickoff: { returnMean: 22, returnK: 0.12 },
    injury: { base: 0.006 },
    penalty: { holdingLostBadly: 0.18, holdingBase: 0.004 },
    ai: { k_match: 0.02, repeatPenalty: 0.6 },
    fatigue: {
      physK: 0.35,
      mentalK: 0.15,
      physThreshold: 70,
      mentalThreshold: 60,
      sidelineRecovery: 2.5,
      halftime: 25,
    },
    eff: {
      condition: { GREAT: 4, GOOD: 2, NORMAL: 0, POOR: -2, AWFUL: -4 },
      homeMental: 1,
      clutch: { k: 0.06, center: 70, secondsLeft: 300, maxMargin: 8 },
      positionFitK: 0.12,
      min: 1,
      max: 110,
    },
    abilities: { maxLogitPerCheck: 1.0, maxAttrBonus: 15 },
    clock: {
      hurry: { min: 12, max: 16 },
      normal: { min: 28, max: 36 },
      milk: { min: 37, max: 40 },
      oobRestartDiscount: 8,
    },
  };
}

/** docs/03 §2.4 */
export function rulesExample() {
  return {
    version: '0.1.0',
    game: { periods: 4, periodSeconds: 900 },
    downs: { count: 4, toGain: 10 },
    scoring: { touchdown: 6, patKick: 1, twoPoint: 2, fieldGoal: 3, safety: 2 },
    pat: { kickSpot: 15, twoPointSpot: 2 },
    kickoff: {
      spot: 35,
      touchbackSpot: 35,
      landingZoneDepth: 20,
      shortSpot: 40,
      onsideAnytime: true,
    },
    fieldGoal: { snapDepth: 7, missMinSpot: 20 },
    safetyFreeKickSpot: 20,
    punt: { touchbackSpot: 20, fairCatch: true },
    turnoverTouchbackSpot: 20,
    timeouts: { perHalf: 3, perOvertime: 2 },
    twoMinuteWarning: { seconds: 120, periods: [2, 4] },
    playClock: { normal: 40, afterStoppage: 25 },
    outOfBoundsFullStop: [
      { period: 2, underSeconds: 120 },
      { period: 4, underSeconds: 300 },
    ],
    overtime: {
      regular: { periodSeconds: 600, maxPeriods: 1, guaranteePossession: true, tiesAllowed: true },
      playoff: { periodSeconds: 900, guaranteePossession: true, tiesAllowed: false },
    },
  };
}

/** docs/03 §16, verbatim. */
export function smashExample() {
  return {
    id: 'SG_DBL_SMASH',
    name: 'Smash',
    nameJa: 'スマッシュ',
    formation: 'SHOTGUN',
    personnel: '11',
    kind: 'PASS',
    family: 'INTERMEDIATE',
    drop: 'SG_3',
    protection: 'SLIDE_6',
    routes: {
      X: { route: 'HITCH' },
      SL: { route: 'CORNER' },
      Y: { route: 'CORNER' },
      Z: { route: 'HITCH' },
      RB: { route: 'CHECK', blitzCheck: true },
    },
    progression: ['SL', 'X', 'Y', 'Z', 'RB'],
    aiTags: ['vsCover2', '3rdMedium'],
    baseWeight: 3,
  };
}

export function insideZoneExample() {
  return {
    id: 'I_FORM_IZ',
    name: 'Inside Zone',
    nameJa: 'インサイドゾーン',
    formation: 'I_FORM',
    personnel: '21',
    kind: 'RUN',
    family: 'RUN_INSIDE',
    run: { concept: 'IZ', carrier: 'RB' },
    aiTags: [],
    baseWeight: 4,
  };
}

/** docs/03 §3.4 Shotgun Doubles, 11 personnel. */
export function shotgunExample() {
  return {
    id: 'SHOTGUN',
    name: 'Shotgun Doubles',
    nameJa: 'ショットガン・ダブルス',
    qb: 'SHOTGUN',
    variants: {
      '11': {
        QB: 'BF',
        RB: 'BF',
        X: 'WL',
        SL: 'SL',
        Y: 'INLINE_R',
        Z: 'WR',
        LT: 'OL',
        LG: 'OL',
        C: 'OL',
        RG: 'OL',
        RT: 'OL',
      },
    },
  };
}

/** docs/03 §6.1 (three routes). */
export function routesExample() {
  return {
    version: '0.1.0',
    routes: [
      {
        id: 'SLANT',
        name: 'Slant',
        nameJa: 'スラント',
        depth: 5,
        readyTime: 1.0,
        lateral: { dir: 'IN', cols: { min: 1, max: 1 } },
        class: 'SHORT',
        baseMan: 1.3,
        zoneBonus: 0,
        yacBase: 4.5,
        sideline: false,
      },
      {
        id: 'GO',
        name: 'Go / Fade',
        nameJa: 'ゴー／フェード',
        depth: 30,
        readyTime: 2.4,
        lateral: { dir: 'NONE' },
        class: 'DEEP',
        baseMan: 0.6,
        zoneBonus: -0.3,
        yacBase: 3.0,
        sideline: false,
        catchDepth: { min: 25, max: 40 },
      },
      {
        id: 'BUBBLE',
        name: 'Bubble Screen',
        nameJa: 'バブルスクリーン',
        depth: -1,
        readyTime: 0.6,
        lateral: { dir: 'OUT' },
        class: 'SCREEN',
        baseMan: null,
        zoneBonus: null,
        yacBase: 5.0,
        sideline: true,
        screenOl: 0,
      },
    ],
  };
}

/** docs/03 §6.5.1–6.5.2 (subset: Cover 3). */
export function coveragesExample() {
  return {
    version: '0.1.0',
    roles: [
      {
        id: 'D3',
        nameJa: '外側ディープ1/3',
        kind: 'DEEP_ZONE',
        cells: [
          { col: 'W', depth: 'D', resp: 1.0 },
          { col: 'S', depth: 'D', resp: 0.5 },
          { col: 'W', depth: 'I', resp: 0.4 },
        ],
      },
      {
        id: 'D3M',
        nameJa: '中央ディープ1/3',
        kind: 'DEEP_ZONE',
        cells: [
          { col: 'MD', depth: 'D', resp: 1.0 },
          { col: 'S', depth: 'D', resp: 0.5 },
          { col: 'S_FAR', depth: 'D', resp: 0.5 },
        ],
      },
      {
        id: 'CF',
        nameJa: 'カール・フラット',
        kind: 'UNDER_ZONE',
        cells: [
          { col: 'W', depth: 'S', resp: 1.0 },
          { col: 'S', depth: 'S', resp: 0.6 },
          { col: 'S', depth: 'I', resp: 0.5 },
        ],
      },
      {
        id: 'HK',
        nameJa: 'フック・カール',
        kind: 'UNDER_ZONE',
        cells: [
          { col: 'MD', depth: 'S', resp: 1.0 },
          { col: 'S', depth: 'S', resp: 0.5 },
          { col: 'MD', depth: 'I', resp: 0.6 },
          { col: 'S', depth: 'I', resp: 0.4 },
        ],
      },
      { id: 'MAN', nameJa: 'マン', kind: 'MAN', cells: [] },
      { id: 'RUSH', nameJa: 'ラッシュ', kind: 'RUSH', cells: [] },
    ],
    coverages: [
      {
        id: 'C3',
        name: 'Cover 3',
        nameJa: 'カバー3',
        shell: 'SINGLE_HIGH',
        under: 'ZONE',
        typicalRush: { min: 4, max: 4 },
        zones: [
          { role: 'D3', side: 'L' },
          { role: 'D3M', side: 'M' },
          { role: 'D3', side: 'R' },
          { role: 'CF', side: 'L' },
          { role: 'CF', side: 'R' },
          { role: 'HK', side: 'L' },
          { role: 'HK', side: 'R' },
        ],
      },
    ],
  };
}

/** docs/03 §7.1 (subset). */
export function runConceptsExample() {
  return {
    version: '0.1.0',
    concepts: [
      {
        id: 'IZ',
        name: 'Inside Zone',
        nameJa: 'インサイドゾーン',
        scheme: 'ZONE',
        targetGaps: [
          { side: 'STRONG', gap: 'A' },
          { side: 'STRONG', gap: 'B' },
        ],
        laneBase: { main: 0.3, bounce: -0.2, cutback: 0.0 },
      },
      {
        id: 'COUNTER',
        name: 'Counter',
        nameJa: 'カウンター',
        scheme: 'GAP',
        targetGaps: [
          { side: 'WEAK', gap: 'B' },
          { side: 'WEAK', gap: 'C' },
        ],
        laneBase: { main: 0.3, bounce: -0.1, cutback: -0.3 },
        pullers: ['BACKSIDE_G', 'BACKSIDE_T'],
      },
    ],
  };
}

/** docs/03 §3.5 4-3 front. */
export function frontsExample() {
  return {
    version: '0.1.0',
    fronts: [
      {
        id: 'BASE_43',
        name: '4-3',
        nameJa: '4-3',
        box: 7,
        expectsPersonnel: ['21', '12'],
        slots: [
          { slot: 'DE_L', position: 'DE', inBox: true, fit: { side: 'WEAK', gap: 'EDGE' } },
          { slot: 'DT_L', position: 'DT', inBox: true, fit: { side: 'WEAK', gap: 'B' } },
          { slot: 'DT_R', position: 'DT', inBox: true, fit: { side: 'STRONG', gap: 'A' } },
          { slot: 'DE_R', position: 'DE', inBox: true, fit: { side: 'STRONG', gap: 'C' } },
          { slot: 'OLB_L', position: 'LB', inBox: true, fit: { side: 'WEAK', gap: 'C' } },
          { slot: 'MLB', position: 'LB', inBox: true, fit: { side: 'WEAK', gap: 'A' } },
          { slot: 'OLB_R', position: 'LB', inBox: true, fit: { side: 'STRONG', gap: 'B' } },
          { slot: 'CB1', position: 'CB', inBox: false },
          { slot: 'CB2', position: 'CB', inBox: false },
          { slot: 'FS', position: 'S', inBox: false },
          { slot: 'SS', position: 'S', inBox: false },
        ],
      },
    ],
  };
}

/** Base 4-3 Cover 3, no blitz. */
export function defCallExample() {
  return {
    id: 'BASE43_C3',
    name: '4-3 Cover 3',
    nameJa: '4-3 カバー3',
    front: 'BASE_43',
    coverage: 'C3',
    assignments: {
      DE_L: { role: 'RUSH' },
      DT_L: { role: 'RUSH' },
      DT_R: { role: 'RUSH' },
      DE_R: { role: 'RUSH' },
      OLB_L: { role: 'HK', side: 'L' },
      MLB: { role: 'HK', side: 'R' },
      OLB_R: { role: 'CF', side: 'R' },
      CB1: { role: 'D3', side: 'L' },
      CB2: { role: 'D3', side: 'R' },
      FS: { role: 'D3M', side: 'M' },
      SS: { role: 'CF', side: 'L' },
    },
    aiTags: ['base'],
    baseWeight: 5,
  };
}
