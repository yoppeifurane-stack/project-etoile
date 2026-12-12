/**
 * Messages between the UI thread and the simulation worker (docs/07 §3.3, T3-01). The worker runs
 * core and engine; it cannot call Tauri IPC itself, so its database calls go to the UI thread,
 * which runs them on the SqlExecutor (Tauri `invoke`) and sends the answer back.
 * @see docs/07_tech_architecture.md §3.3
 */
import type { CollabCard, CollabCards, CollabRequestKeys, CollabSheetData } from '../worker/collab.ts';
import type { FacilityKind, FeelEvent, FocusUnit, Intensity, Menu, PartnerLineSet, StaffRole } from '@etoile/content';
import type { Answer, DayAction, DayKind, DaySlot, Difficulty, Location, Offer, PracticePlan, TimeOfDay, TradeVerdict, Weather } from '@etoile/core';
import type {
  DefensePlan,
  OffensePlan,
  PlaybookEntry,
  Position,
  Slot,
  TeamSnapshot,
} from '@etoile/engine';
import type {
  Advice,
  Appearance,
  ArtSlot,
  DefensePreview,
  OffensePreview,
  PlayerArt,
} from '@etoile/core';
import type {
  SaveSummary,
  SavedDrive,
  SavedPlayerStats,
  SavedTeamStats,
  SqlRow,
  SqlStatement,
  SqlValue,
  PlayerProfileView,
  VisualSettings,
  VisualSlotInput,
  VisualSlotVersion,
} from '@etoile/persistence';

/** UI → worker: a job. */
export type WorkerJob =
  | { readonly kind: 'demoMatch'; readonly seed: string }
  | {
      /** A new game written into the open (empty) database (T3-03). */
      readonly kind: 'newGame';
      /** The master seed (decimal or 0x…, docs/03 §1). */
      readonly masterSeed: string;
      readonly difficulty: Difficulty;
      readonly nickname?: string;
      /** The first turn: O1 (late February, the app; T6-03) or O7 (camp; the tools and older tests). */
      readonly start?: 'O1' | 'O7';
      /** ISO time of creation (the UI's clock). */
      readonly now: string;
      /** The character layer's settings chosen at the start (T6-12; absent: the defaults). */
      readonly settings?: { readonly fanService: number; readonly romance: number; readonly display: 'FULL' | 'MINIMAL'; readonly partners?: 'ONE' | 'MANY' };
    }
  | { readonly kind: 'dashboard' }
  | { readonly kind: 'renameClub'; readonly nickname: string }
  | { readonly kind: 'calendar' }
  | { readonly kind: 'stage' }
  | { readonly kind: 'album' }
  | { readonly kind: 'memorials' }
  /** The learning partner (T12-07): `character` is learning.db's choice (undefined: not read yet). */
  | { readonly kind: 'partner'; readonly character?: string | null }
  | { readonly kind: 'studyData'; readonly character?: string }
  | { readonly kind: 'wardrobe'; readonly player: string }
  | { readonly kind: 'setDress'; readonly player: string; readonly outfit: string | null }
  | { readonly kind: 'buyCostume'; readonly ref: string; readonly player: string; readonly outfit: string; readonly amount: number }
  | { readonly kind: 'setLearningPartner'; readonly character: string | null; readonly player?: string }
  /** The three cards of a collab ticket (T12-08): the recent requests come from learning.db. */
  /** A collab request's prompt (T12-09), from its stored keys. */
  | ({ readonly kind: 'collabSheet' } & CollabRequestKeys)
  | { readonly kind: 'collabLabels'; readonly requests: readonly CollabRequestKeys[] }
  | { readonly kind: 'collabCards'; readonly partner: string; readonly seed: string; readonly recent: readonly { readonly guest: string; readonly scene: string }[] }
  | { readonly kind: 'partnerSession' }
  | { readonly kind: 'setMemorialImage'; readonly id: number; readonly hash: string }
  | { readonly kind: 'setStageMemorial'; readonly id: number | null }
  | { readonly kind: 'characters' }
  /** The resource screen's knacks (T22-04): the user club's knack levels. */
  | { readonly kind: 'knackSummary' }
  | { readonly kind: 'advanceDay'; readonly action?: DayAction }
  | { readonly kind: 'nextStop' }
  /** A study day's end (T23-03): the rest of the day's slots to French, on to the next day. */
  | { readonly kind: 'studyDay' }
  /** A talk or a session with a player (T6-09): an event, or the plain one and the slot on. */
  | { readonly kind: 'setTailwind'; /** Graded right answers drawn from learning.db for the week. */ readonly answers: number; readonly pct: number }
  | { readonly kind: 'stageAction'; readonly action: 'TALK' | 'COACHING' | 'OUTING'; readonly partner?: string; readonly spot?: string; readonly promise?: number; /** The genre of the topic used (T15-08). */ readonly genre?: string; /** A short talk without topics (T19-04). */ readonly short?: boolean }
  /** The choice of the event on the stage (none: the event has no choice). */
  | { readonly kind: 'chooseEvent'; readonly choice?: string }
  /** Going to an intimate spot with the main who invited the GM (ADR-018, docs/02 §11.13). */
  | { readonly kind: 'visitVenue'; readonly venue: string; readonly partner: string; readonly promise?: number }
  /** The choice of the intimate spot's scene (T13-02); none = the declining one. */
  | { readonly kind: 'chooseVenue'; readonly choice?: string }
  | { readonly kind: 'venuePhoto'; readonly hash: string }
  /** Opens a locked scene or a letter once its answers are given (T15-03). */
  | { readonly kind: 'openScene'; readonly id: number }
  /** The letters kept (T15-03). */
  | { readonly kind: 'letters' }
  /** The topics' genres each of the club's characters likes (T15-08): player id → genres. */
  | { readonly kind: 'topicLikes' }
  /** The press conference (T15-09): the chosen answers (content index per question), or skipped. */
  | { readonly kind: 'answerPress'; readonly matchId: number; readonly answers: readonly number[] }
  | { readonly kind: 'skipPress'; readonly matchId: number }
  /** The season goal's ceremony seen (T19-01). */
  | { readonly kind: 'goalSeen'; readonly year: number }
  /** A chapter's ceremony seen (T19-02). */
  | { readonly kind: 'chapterSeen'; readonly chapter: string }
  | { readonly kind: 'drawMessage'; readonly n: number }
  | { readonly kind: 'answerMessage'; readonly id: number; readonly reply: number }
  | { readonly kind: 'sceneCatalog' }
  | { readonly kind: 'replayEvent'; readonly id: string }
  /** Points a player's knacks at an ability (none: her nearest epiphany; T6-11). */
  | { readonly kind: 'setKnackFocus'; readonly playerId: string; readonly ability?: string }
  | { readonly kind: 'setSetting'; readonly key: 'passGameDays' | 'pressQuestions' | 'skipGuide' | 'fanService' | 'romance' | 'display' | 'partners' | 'difficulty'; readonly value: string }
  /** An item left to Hélène or taken back (T21-05); answers the stage (its settings). */
  | { readonly kind: 'setDelegate'; readonly item: DelegateItem; readonly on: boolean }
  /** A decision card's choice (T21-06). */
  | { readonly kind: 'decide'; readonly playerId: number; readonly choice: DecisionChoiceId }
  /** The tutorial (T7-04, docs/02 §15): the state, a guide read, the guides again. */
  | { readonly kind: 'tutorial' }
  | { readonly kind: 'tutorialSeen'; readonly screen: string }
  | { readonly kind: 'tutorialReset' }
  | { readonly kind: 'roster' }
  | { readonly kind: 'depth' }
  | { readonly kind: 'autoDepth' }
  | { readonly kind: 'saveDepth'; readonly depth: DepthChart }
  | { readonly kind: 'playbook' }
  | { readonly kind: 'gameplan' }
  | { readonly kind: 'matchKeys' }
  | { readonly kind: 'chooseMatchKey'; readonly key: string | null }
  | { readonly kind: 'practice' }
  | { readonly kind: 'learningUses' }
  | LearningSpendJob
  | { readonly kind: 'contracts' }
  | { readonly kind: 'freeAgents' }
  | { readonly kind: 'faOffer'; readonly player: number; readonly offer: Offer }
  | { readonly kind: 'faWithdraw'; readonly player: number }
  | { readonly kind: 'trade'; readonly partner?: string }
  | { readonly kind: 'scouting' }
  | { readonly kind: 'saveScouts'; readonly scouts: readonly { readonly slot: number; readonly target: ScoutTarget }[] }
  | { readonly kind: 'saveBoard'; readonly players: readonly number[] }
  | { readonly kind: 'draft' }
  | { readonly kind: 'draftAdvance' }
  | { readonly kind: 'draftPick'; readonly player: number }
  | ({ readonly kind: 'tradeEvaluate' } & TradeOffer)
  | ({ readonly kind: 'tradePropose' } & TradeOffer)
  | { readonly kind: 'tradeRespond'; readonly trade: number; readonly accept: boolean }
  | { readonly kind: 'negotiate'; readonly player: number; readonly offer: Offer }
  | { readonly kind: 'releasePlayer'; readonly player: number }
  | { readonly kind: 'setPractice'; readonly player: number; readonly on: boolean }
  | { readonly kind: 'exerciseOption'; readonly player: number }
  | { readonly kind: 'finance' }
  | { readonly kind: 'league' }
  | { readonly kind: 'clubPlayers'; readonly team: string }
  | { readonly kind: 'history'; readonly team?: string }
  | { readonly kind: 'staff' }
  | { readonly kind: 'hireStaff'; readonly staff: number }
  | { readonly kind: 'fireStaff'; readonly staff: number }
  | { readonly kind: 'extendStaff'; readonly staff: number }
  | { readonly kind: 'upgradeFacility'; readonly facility: FacilityKind }
  /** The next level of the recovery facility (ADR-018). */
  | { readonly kind: 'upgradeRecovery' }
  | { readonly kind: 'setScoutingBudget'; readonly budget: number }
  | {
      readonly kind: 'savePractice';
      readonly plan: PracticePlan;
      /** `menu: null` = back to the coach's. */
      readonly menus: readonly { readonly id: number; readonly menu: Menu | null; readonly target?: string }[];
    }
  | { readonly kind: 'gameplanPreview'; readonly plan: GameplanPlan }
  | { readonly kind: 'saveGameplan'; readonly plan: GameplanPlan; readonly forOpponent: boolean }
  | {
      readonly kind: 'savePlaybook';
      readonly side: 'offense' | 'defense';
      readonly entries: Readonly<Record<string, PlaybookEntry>>;
    }
  /** Plays the user's next game to halftime (T3-09c). */
  | { readonly kind: 'matchStart' }
  /** Plays the second half (with the halftime plan) and saves the game and the week (T3-09c). */
  | { readonly kind: 'matchFinish'; readonly plan?: GameplanPlan }
  /** The user's season schedule with the results (T3-10). */
  | { readonly kind: 'schedule' }
  /** Plays the rest of the turn and moves on (T4-01); `auto` also simulates the user's game. */
  | { readonly kind: 'advanceTurn'; readonly auto?: boolean }
  /** A played game's result (docs/06 §4.9; T3-10). */
  | { readonly kind: 'matchReport'; readonly matchId: number }
  /** A player's imported pictures and their history (docs/11 §4.1, §9.1; T3-12). */
  | { readonly kind: 'visual'; readonly player: string }
  /** New versions of slots, made active (docs/11 §4.1 ⑤). */
  | {
      readonly kind: 'saveVisual';
      readonly player: string;
      readonly slots: readonly VisualSlotInput[];
    }
  /** An older version made active again. */
  | {
      readonly kind: 'restoreVisual';
      readonly player: string;
      readonly slot: ArtSlot;
      readonly version: number;
    }
  /** Back to the generated portrait (the history stays). */
  | { readonly kind: 'clearVisual'; readonly player: string }
  /** An edited appearance profile (docs/11 §5.1; T3-13). */
  | {
      readonly kind: 'saveAppearance';
      readonly player: string;
      readonly appearance: Appearance;
      readonly memo: string;
    }
  /** The club's visual status (docs/11 §9.2; T3-13). */
  | { readonly kind: 'visualStatus' }
  /** The team style and uniform description (docs/11 §9.4). */
  | { readonly kind: 'saveVisualSettings'; readonly settings: VisualSettings }
  /** Bulk import (docs/11 §4.2): slots for several players at once. */
  | {
      readonly kind: 'bulkVisual';
      readonly items: readonly (VisualSlotInput & { readonly player: string })[];
    }
  /** A missing picture given again (docs/11 §7.2). */
  | { readonly kind: 'replaceAsset'; readonly from: string; readonly to: string };

/** An offensive play as the playbook shows it (docs/06 §4.5, T3-07). */
export interface PlaybookPlay {
  readonly id: string;
  readonly nameJa: string;
  readonly formation: string;
  readonly personnel: string;
  readonly kind: 'PASS' | 'RUN';
  readonly family: string;
  /** Slot → route id (passes). */
  readonly routes: Readonly<Record<string, string>>;
  readonly progression: readonly string[];
  readonly run?: { readonly concept: string; readonly carrier: string };
  readonly aiTags: readonly string[];
  readonly baseWeight: number;
}

/** A defensive call as the playbook shows it. */
export interface PlaybookCall {
  readonly id: string;
  readonly nameJa: string;
  readonly front: string;
  readonly coverage: string;
  readonly blitz: boolean;
  readonly assignments: Readonly<Record<string, { readonly role: string; readonly side?: string }>>;
  readonly aiTags: readonly string[];
  readonly baseWeight: number;
}

export interface PlaybookData {
  readonly formations: readonly {
    readonly id: string;
    readonly nameJa: string;
    readonly qb: string;
    /** Personnel → slot → alignment. */
    readonly variants: Readonly<Record<string, Readonly<Record<string, string>>>>;
  }[];
  readonly fronts: readonly { readonly id: string; readonly nameJa: string }[];
  readonly coverages: Readonly<Record<string, string>>;
  readonly routes: Readonly<
    Record<
      string,
      {
        readonly nameJa: string;
        readonly depth: number;
        readonly dir: string;
        readonly cols?: number;
        readonly cls: string;
      }
    >
  >;
  readonly runConcepts: Readonly<
    Record<
      string,
      {
        readonly nameJa: string;
        readonly gaps: readonly { readonly side: string; readonly gap: string }[];
        readonly pullers: readonly string[];
      }
    >
  >;
  readonly roles: Readonly<
    Record<
      string,
      {
        readonly nameJa: string;
        readonly kind: string;
        readonly cells: readonly {
          readonly col: string;
          readonly depth: string;
          readonly resp: number;
        }[];
      }
    >
  >;
  readonly offense: readonly PlaybookPlay[];
  readonly defense: readonly PlaybookCall[];
  /** The team's entries (plays not listed keep their base weight, on). */
  readonly entries: {
    readonly offense: Readonly<Record<string, PlaybookEntry>>;
    readonly defense: Readonly<Record<string, PlaybookEntry>>;
  };
}

/** A complete game plan (docs/02 §9.4, T3-08b). */
export interface GameplanPlan {
  readonly plan: OffensePlan;
  readonly defensePlan: DefensePlan;
  readonly rotation: NonNullable<TeamSnapshot['rotation']>;
}

/** A player as the game plan's pickers show him. */
export interface GameplanPlayer {
  readonly id: string;
  readonly name: string;
  readonly jersey?: number;
  readonly position: Position;
  readonly ovr: number;
  readonly spd: number;
  readonly abilities: readonly {
    readonly nameJa: string;
    readonly rarity: string;
    readonly description: string;
  }[];
}

/** The game plan screen and the opponent's scouting (docs/06 §4.6–4.7). */
export interface GameplanData {
  readonly plan: GameplanPlan;
  /** The plan shown is the one saved for this opponent. */
  readonly forOpponent: boolean;
  readonly players: readonly GameplanPlayer[];
  /** The user's plan's expected calls. */
  readonly preview: { readonly offense: OffensePreview; readonly defense: DefensePreview };
  readonly opponent?: {
    readonly club: ClubRef;
    readonly turnCode: string;
    readonly venue: 'HOME' | 'AWAY';
    /** Its key players (best OVR first) and its receivers and quarterback. */
    readonly players: readonly GameplanPlayer[];
    readonly keyPlayers: readonly string[];
    readonly wr1?: string;
    readonly qb?: string;
    readonly offense: OffensePreview;
    readonly defense: DefensePreview;
    readonly passRatio: number;
  };
  readonly advice: readonly Advice[];
  /** Coverage id → name. */
  readonly coverages: Readonly<Record<string, string>>;
}

/** A card of 「今日の鍵」 (T20-01): the coach's plan or a named key, and what its plan is expected to call. */
export interface MatchKeyCard {
  /** `COACH` or a key's id (`content/gameplan_keys.json`). */
  readonly id: string;
  readonly lean: 'RUN' | 'PASS' | 'DEFENSE';
  /** Expected with this plan (the game plan screen's own preview): runs among the calls, blitzes, deep shots. */
  readonly runPct: number;
  readonly blitzPct: number;
  readonly deepShots: 'LOW' | 'STANDARD' | 'HIGH';
}

/** 「今日の鍵」 before watching a game (T20-01, docs/02 §17.4). */
export interface MatchKeysData {
  readonly opponent: ClubRef;
  /** The opponent's tendency (its scouting): runs among its calls, its blitzes, its most called coverage. */
  readonly tendency: { readonly runPct: number; readonly blitzPct: number; readonly coverage?: string };
  /** 「こちらの強み」: the unit with the best mean OVR. */
  readonly strength: 'RUN' | 'PASS' | 'DEFENSE';
  readonly cards: readonly MatchKeyCard[];
  /** The card chosen for this game, if one was. */
  readonly chosen?: string;
  /** The opponent's ace, if it has a rival character (T22-03). */
  readonly rival?: RivalAce;
}

/** A face for the match screen (T12-06): the generated portrait, an imported picture, the number. */
export interface MatchFace {
  readonly portrait: { readonly seed: number; readonly appearance: Appearance };
  readonly art?: PlayerArt;
  readonly jersey?: number;
}

/** The opponent's ace (T22-03, docs/02 §17.8): a rival club's own character, by face. */
export interface RivalAce extends MatchFace {
  /** Her content key. */
  readonly id: string;
  readonly playerId: string;
  readonly name: string;
  readonly position: string;
  readonly club: ClubRef;
}

/**
 * The game's MVP (T12-06, docs/06 §5.6): the winner's player with the most EPA (the user's club on a
 * tie), her kind of game and its numbers.
 */
export interface MatchMvp extends MatchFace {
  readonly playerId: number;
  readonly name: string;
  readonly position: string;
  readonly side: 'HOME' | 'AWAY';
  readonly kind: 'PASS' | 'RUSH' | 'REC' | 'DEF' | 'KICK';
  /** The numbers of her line (pass: cmp, att, yds, td, int; …). */
  readonly line: Readonly<Record<string, number>>;
  /** A main character's line as the MVP (T20-04, `matchday_lines.json` mvp); else the generic line. */
  readonly say?: string;
  /** A main character of the user club (her picture dressed for the game, T20-04). */
  readonly main?: boolean;
  /** The main character's content key (her voices, T21-04). */
  readonly contentKey?: string;
}

/** Slot → player ids, starter first (docs/08 depth_charts). */
export type DepthChart = Readonly<Partial<Record<Slot, readonly string[]>>>;

/** A player as the depth chart shows him (T3-06). */
export interface DepthPlayer {
  readonly id: string;
  readonly name: string;
  readonly jersey?: number;
  readonly position: Position;
  readonly ovr: number;
  /** OVR at every position. */
  readonly ovrAt: Readonly<Record<Position, number>>;
  /** OVR minus the engine's fit penalty at every position: how the automatic chart ranks. */
  readonly scoreAt: Readonly<Record<Position, number>>;
  /** Proficiency 0–100 by position. */
  readonly fit: Readonly<Partial<Record<Position, number>>>;
  /** Returner score (speed, acceleration, elusiveness, vision). */
  readonly returner: number;
}

export interface DepthData {
  readonly club: ClubRef;
  readonly players: readonly DepthPlayer[];
  readonly depth: DepthChart;
}

/** A special ability as the card shows it (docs/06 §4.3–4.4). */
export interface AbilityView {
  readonly id: string;
  readonly name: string;
  readonly nameJa: string;
  readonly rarity: string;
  readonly category: string;
  readonly description: string;
  readonly counters: readonly { readonly nameJa: string; readonly effect: string }[];
}

/** A rated value with its rank letter (docs/04 §1). */
export interface Rated {
  readonly key: string;
  readonly value: number;
  readonly rank: string;
}

/** A player of the roster with everything the card and the detail show (T3-05). */
export interface RosterPlayer {
  readonly id: string;
  readonly name: string;
  /** The generated portrait (docs/11 §6; T3-11). */
  readonly portrait: { readonly seed: number; readonly appearance: Appearance };
  /** Imported pictures (docs/11 §1: shown before the generated portrait; T3-12). */
  readonly art?: PlayerArt;
  readonly jersey?: number;
  readonly position: string;
  readonly age: number;
  readonly ovr: number;
  readonly stars: number;
  /** The OVR's rank letter (the team cards, T12-14). */
  readonly ovrRank: string;
  /** The potential grade (S–E): only a main character's (the others' stays hidden, docs/04 §1). */
  readonly potential?: string;
  /** A unique character: a main one (her card's gold rim) and her affinity level 1–5 (the hearts). */
  readonly character?: { readonly main: boolean; readonly level: number; /** Her content key (the pair word book, T15-07). */ readonly key?: string };
  readonly archetype: string;
  /** The six display stats (three for K, P) with their Japanese names. */
  readonly stats: readonly (Rated & { readonly ja: string })[];
  readonly abilities: readonly AbilityView[];
  /**
   * Abilities she is nearest to learning by epiphany (level of the related attributes against the
   * threshold) and her promotion lines (T4-12, docs/06 §4.4 「閃き候補・昇格ライン」).
   */
  readonly growth: {
    readonly candidates: readonly { readonly nameJa: string; readonly rarity: string; readonly level: number; readonly minLevel: number }[];
    /** Knacks (T6-11): by ability, the level; what she can learn (the knacks' choices) and the one chosen. */
    /** Knacks: level, and points to the next level (none at the top; T7-01). */
    readonly knacks: readonly { readonly id: string; readonly nameJa: string; readonly level: number; readonly toNext?: number }[];
    readonly knackChoices: readonly { readonly id: string; readonly nameJa: string }[];
    readonly knackFocus?: string;
    readonly lines: readonly {
      readonly from: string;
      readonly to: string;
      readonly kind: 'PROMOTION' | 'AWAKENING';
      readonly level: number;
      readonly minLevel: number;
      readonly games: number;
      readonly minGames: number;
    }[];
  };
  readonly condition: string;
  readonly morale: number;
  readonly fatigue: number;
  readonly heightCm: number;
  readonly weightKg: number;
  readonly handedness: string;
  readonly region: string;
  readonly nativeLang: string;
  /** The 48 attributes in docs/04 §2 order. */
  readonly attrs: readonly Rated[];
  /** Positions the player can play (proficiency > 0), own first, with the OVR there. */
  readonly fit: readonly {
    readonly position: string;
    readonly proficiency: number;
    readonly ovr: number;
  }[];
  /** Scheme fit 0–100 (50 = as on the default plans) and its biggest reasons (docs/04 §6.2). */
  readonly schemeFit?: {
    readonly fit: number;
    readonly families: readonly { readonly family: string; readonly contribution: number }[];
  };
  /** Pair chemistry with teammates, highest first (docs/04 §11). */
  readonly chemistry: readonly {
    readonly id: string;
    readonly name: string;
    readonly value: number;
  }[];
}

export interface RosterData {
  readonly club: ClubRef;
  readonly players: readonly RosterPlayer[];
}

/** A club as the screens name it. */
export interface ClubRef {
  readonly abbr: string;
  readonly name: string;
  readonly colors: { readonly primary: string; readonly secondary: string };
}

/** A row of the division table. */
export interface StandingLine extends ClubRef {
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
  readonly place: number;
  readonly user: boolean;
}

/** What the header and the dashboard show (docs/06 §3, §4.1, T3-04). */
export interface DashboardData {
  readonly year: number;
  readonly turnCode: string;
  readonly user: ClubRef & {
    readonly divisionName: string;
    readonly wins: number;
    readonly losses: number;
    readonly ties: number;
    readonly place: number;
    readonly tsi: number;
    readonly players: number;
  };
  readonly nextMatch?: {
    readonly turnCode: string;
    readonly venue: 'HOME' | 'AWAY';
    readonly opponent: ClubRef & { readonly tsi: number };
    readonly winPct: number;
    /** The game is in the current turn (it can be watched now). */
    readonly thisTurn: boolean;
  };
  /** The user's division, in order. */
  readonly division: readonly StandingLine[];
  /** The user has no game left in this turn: 「次の週へ」 (T4-01). */
  readonly canAdvance: boolean;
  /** The latest awards: the season's main ones and the last players of the week (T4-01). */
  readonly awards: readonly AwardView[];
  /** The latest news, newest first (T4-16). */
  readonly news: readonly NewsItem[];
}

/** A news item: trades (T4-16), the user's or between AI clubs, and owners' injections (T4-17). */
export type NewsItem = TradeNews | BailoutNews | ExpansionNews | DelegateNews;

/** What Hélène did for an item left to her (T21-05, docs/02 §17.6). */
export interface DelegateNews {
  readonly id: number;
  readonly kind: 'DELEGATE';
  readonly turnCode: string;
  readonly item: DelegateItem;
  /** The players (signed, kept, picked; empty for practice and the depth chart). */
  readonly names: readonly string[];
  /** Players let go at their contract's end (renewals). */
  readonly released?: number;
  readonly user: true;
}

/** The user's club joined the league in the departed club's slot (T6-01, ADR-008). */
export interface ExpansionNews {
  readonly id: number;
  readonly kind: 'EXPANSION';
  readonly turnCode: string;
  /** The club that left (city and nickname). */
  readonly departed: string;
  readonly club: ClubRef;
  /** Players picked in the expansion draft. */
  readonly picks: number;
  /**
   * The club is the content's Paris club (ADR-020): the league's first in Europe. False in a save
   * made before the move (its club is the Las Vegas one), so its news keeps the old wording.
   */
  readonly firstInEurope: boolean;
  readonly user: true;
}

/** An owner put money in a club in the crisis (T4-17). */
export interface BailoutNews {
  readonly id: number;
  readonly kind: 'BAILOUT';
  readonly turnCode: string;
  readonly club: ClubRef;
  /** [$M] */
  readonly amount: number;
  readonly user: boolean;
}

export interface TradeNews {
  readonly id: number;
  readonly kind: 'TRADE';
  readonly year: number;
  readonly turnCode: string;
  readonly a: ClubRef;
  readonly b: ClubRef;
  readonly aGave: readonly string[];
  readonly bGave: readonly string[];
  /** The user's club is in it. */
  readonly user: boolean;
}

/** An award as the screens show it (docs/02 §5.5). */
export interface AwardView {
  readonly type: string;
  readonly year: number;
  readonly week?: number;
  readonly rank: number;
  readonly slot?: string;
  readonly team: string;
  readonly player?: string;
  readonly playerName?: string;
  readonly position?: string;
  readonly value: number;
}

/** What 「次の週へ」 did (T4-01). */
/** An attribute that rose this week (T10-08). */
export interface AttrUp {
  /** The attribute (docs/04 §2: SPD, SAC, …). */
  readonly key: string;
  readonly from: number;
  readonly to: number;
  readonly fromRank: string;
  readonly toRank: string;
  /** A special training this week went into it (learning points). */
  readonly trained: boolean;
}

/** A player of 「今週の成長」 (T10-08): her face, the OVR, the attributes that rose (the biggest first). */
export interface GrowthUp {
  readonly playerId: number;
  readonly name: string;
  readonly position: string;
  readonly portrait: { readonly seed: number; readonly appearance: Appearance };
  readonly art?: PlayerArt;
  readonly jersey?: number;
  readonly ovrFrom: number;
  readonly ovrTo: number;
  readonly ups: readonly AttrUp[];
}

export interface AdvanceData {
  readonly from: string;
  readonly to: string;
  readonly year: number;
  readonly phase: 'OFFSEASON' | 'PRESEASON' | 'REGULAR' | 'PLAYOFF';
  /** Games played in the turn left. */
  readonly played: number;
  /** The season's goal met in this turn (T19-01). */
  readonly goalMet?: 'WINS3' | 'WINNING' | 'PLAYOFF' | 'DIVISION' | 'BOWL';
  readonly userGame?: {
    readonly home: string;
    readonly away: string;
    readonly homeScore: number;
    readonly awayScore: number;
  };
  /** The Étoile Bowl winner (after PO4). */
  readonly champion?: string;
  /** Free agents who signed with the user's club at the end of O3/O4 (T4-06). */
  readonly signed?: readonly string[];
  /** AI clubs' trade proposals waiting this turn (T4-07). */
  readonly tradeOffers?: number;
  /** The user's club was over the limit at the end of O8: the automatic cutdown (T4-09). */
  readonly cutdown?: { readonly released: readonly string[]; readonly practice: readonly string[] };
  /** The user's staff whose contract ended at O2 and who left (T4-11). */
  readonly staffLeft?: readonly string[];
  /** Players the club signed or promoted because a position group fell under the minimum (docs/02 §9.1). */
  readonly emergencySigned?: readonly string[];
  /** Players inducted into the Hall of Fame (O1, T4-13). */
  readonly hallOfFame?: readonly string[];
  /** The user's players' abilities learned, promoted, awakened or lost (T4-12, docs/04 §12). */
  readonly abilities?: readonly {
    readonly name: string;
    readonly kind: 'EPIPHANY' | 'PROMOTION' | 'AWAKENING' | 'LOSS' | 'TAUGHT' | 'TEACH_FAILED' | 'OVERCOME';
    /** The ability's name (Japanese). */
    readonly ability: string;
    readonly from?: string;
  }[];
  /** The user's players who retired (O1, T4-03). */
  readonly retired?: readonly { readonly name: string; readonly age: number }[];
  /**
   * 「今週の成長」 (T10-08): the user's players who rose in the week, the biggest rise (the sum of
   * the attributes') first; `trained` where a special training this week went in.
   */
  readonly growth?: readonly GrowthUp[];
  /** The year turned over (the season's awards are in). */
  readonly newYear?: boolean;
  /** After W18 and each round: whether the user still plays. */
  readonly userInPlayoffs?: boolean;
}

/** The tutorial (T7-04, docs/02 §15): whether the guides show, and the screens already guided. */
export interface TutorialData {
  /** The first season, or the user asked to see the guides again. */
  readonly active: boolean;
  readonly seen: readonly string[];
}

/** Worker → UI: a job's result. */
export type JobResult =
  | { readonly kind: 'demoMatch'; readonly match: DemoMatchSummary }
  | { readonly kind: 'newGame'; readonly summary: SaveSummary }
  | { readonly kind: 'dashboard'; readonly data: DashboardData }
  | { readonly kind: 'renameClub'; readonly data: DashboardData }
  | { readonly kind: 'calendar'; readonly data: CalendarData }
  | { readonly kind: 'stage'; readonly data: StageData }
  | { readonly kind: 'album'; readonly data: AlbumData }
  | { readonly kind: 'memorials'; readonly data: MemorialData }
  | { readonly kind: 'partner'; readonly data: PartnerData }
  | { readonly kind: 'studyData'; readonly data: StudyData }
  | { readonly kind: 'wardrobe'; readonly data: WardrobeData }
  | { readonly kind: 'setDress'; readonly data: WardrobeData }
  | { readonly kind: 'buyCostume'; readonly data: { readonly ok: boolean; readonly reason?: string } }
  | { readonly kind: 'setLearningPartner'; readonly data: PartnerData }
  | { readonly kind: 'collabCards'; readonly data: CollabCards }
  | { readonly kind: 'collabSheet'; readonly data: CollabSheetData }
  | { readonly kind: 'collabLabels'; readonly data: readonly CollabCard[] }
  | { readonly kind: 'partnerSession'; readonly data: { readonly data: PartnerData; readonly outcome?: EventOutcome } }
  | { readonly kind: 'setMemorialImage'; readonly data: MemorialData }
  | { readonly kind: 'setStageMemorial'; readonly data: MemorialData }
  | { readonly kind: 'characters'; readonly data: CharactersData }
  | { readonly kind: 'knackSummary'; readonly levels: number; readonly players: number }
  | { readonly kind: 'advanceDay'; readonly data: DayData }
  | { readonly kind: 'nextStop'; readonly data: DayData }
  | { readonly kind: 'studyDay'; readonly data: DayData & { readonly advanced: boolean } }
  | { readonly kind: 'stageAction'; readonly data: ActionData }
  | { readonly kind: 'setTailwind'; readonly data: { readonly accepted: boolean; readonly tailwind?: TailwindView } }
  | { readonly kind: 'chooseEvent'; readonly data: ActionData }
  | { readonly kind: 'visitVenue'; readonly data: ActionData }
  | { readonly kind: 'chooseVenue'; readonly data: ActionData }
  | { readonly kind: 'venuePhoto' }
  | { readonly kind: 'openScene' }
  | { readonly kind: 'letters'; readonly data: LettersData }
  | { readonly kind: 'answerPress'; readonly data: PressResult }
  | { readonly kind: 'skipPress' }
  | { readonly kind: 'goalSeen' }
  | { readonly kind: 'chapterSeen' }
  | { readonly kind: 'topicLikes'; readonly data: { readonly likes: Readonly<Record<string, readonly string[]>> } }
  | { readonly kind: 'drawMessage'; readonly data: MessageView | null }
  | { readonly kind: 'answerMessage'; readonly data: MessageAnswer }
  | { readonly kind: 'sceneCatalog'; readonly data: SceneCatalog }
  | { readonly kind: 'replayEvent'; readonly data: ReplayData }
  | { readonly kind: 'setKnackFocus'; readonly data: { readonly ok: true } }
  | { readonly kind: 'setSetting'; readonly data: CalendarData }
  | { readonly kind: 'setDelegate'; readonly data: StageData }
  | { readonly kind: 'decide'; readonly data: DecisionResult }
  | { readonly kind: 'tutorial'; readonly data: TutorialData }
  | { readonly kind: 'tutorialSeen'; readonly data: TutorialData }
  | { readonly kind: 'tutorialReset'; readonly data: TutorialData }
  | { readonly kind: 'roster'; readonly data: RosterData }
  | { readonly kind: 'depth'; readonly data: DepthData }
  | { readonly kind: 'autoDepth'; readonly depth: DepthChart }
  | { readonly kind: 'saveDepth'; readonly data: DepthData }
  | { readonly kind: 'playbook'; readonly data: PlaybookData }
  | { readonly kind: 'gameplan'; readonly data: GameplanData }
  | { readonly kind: 'matchKeys'; readonly data: MatchKeysData }
  | { readonly kind: 'chooseMatchKey' }
  | { readonly kind: 'practice'; readonly data: PracticeData }
  | { readonly kind: 'learningUses'; readonly data: LearningUsesData }
  | { readonly kind: 'learningSpend'; readonly ok: boolean; readonly reason?: string; readonly growth?: GrowthUp }
  | { readonly kind: 'contracts'; readonly data: ContractsData }
  | { readonly kind: 'freeAgents'; readonly data: FreeAgentsData }
  | { readonly kind: 'faOffer'; readonly answer?: Answer; readonly data: FreeAgentsData }
  | { readonly kind: 'faWithdraw'; readonly data: FreeAgentsData }
  | { readonly kind: 'trade'; readonly data: TradeData }
  | { readonly kind: 'scouting'; readonly data: ScoutingData }
  | { readonly kind: 'saveScouts'; readonly data: ScoutingData }
  | { readonly kind: 'saveBoard'; readonly data: ScoutingData }
  | { readonly kind: 'draft'; readonly data: DraftData }
  | { readonly kind: 'draftAdvance'; readonly data: DraftData }
  | { readonly kind: 'draftPick'; readonly data: DraftData }
  | { readonly kind: 'tradeEvaluate'; readonly verdict: TradeVerdict }
  | { readonly kind: 'tradePropose'; readonly verdict: TradeVerdict; readonly data: TradeData }
  | { readonly kind: 'tradeRespond'; readonly data: TradeData }
  | { readonly kind: 'negotiate'; readonly answer: Answer; readonly data: ContractsData }
  | { readonly kind: 'releasePlayer'; readonly data: ContractsData }
  | { readonly kind: 'setPractice'; readonly data: ContractsData }
  | { readonly kind: 'exerciseOption'; readonly data: ContractsData }
  | { readonly kind: 'finance'; readonly data: FinanceData }
  | { readonly kind: 'league'; readonly data: LeagueData }
  | { readonly kind: 'clubPlayers'; readonly data: ClubPlayersData }
  | { readonly kind: 'history'; readonly data: HistoryData }
  | { readonly kind: 'staff'; readonly data: StaffData }
  | { readonly kind: 'hireStaff'; readonly data: StaffData }
  | { readonly kind: 'fireStaff'; readonly data: StaffData }
  | { readonly kind: 'extendStaff'; readonly data: StaffData }
  | { readonly kind: 'upgradeFacility'; readonly data: FinanceData }
  | { readonly kind: 'upgradeRecovery'; readonly data: FinanceData }
  | { readonly kind: 'setScoutingBudget'; readonly data: FinanceData }
  | { readonly kind: 'savePractice'; readonly data: PracticeData }
  | {
      readonly kind: 'gameplanPreview';
      readonly preview: GameplanData['preview'];
    }
  | { readonly kind: 'saveGameplan'; readonly data: GameplanData }
  | { readonly kind: 'savePlaybook'; readonly data: PlaybookData }
  | { readonly kind: 'matchStart'; readonly data: MatchStartData }
  | { readonly kind: 'matchFinish'; readonly data: MatchFinishData }
  | { readonly kind: 'schedule'; readonly data: ScheduleData }
  | { readonly kind: 'advanceTurn'; readonly data: AdvanceData }
  | { readonly kind: 'matchReport'; readonly data: MatchReportData }
  | { readonly kind: 'visual'; readonly data: VisualData }
  | { readonly kind: 'saveVisual'; readonly data: VisualData }
  | { readonly kind: 'restoreVisual'; readonly data: VisualData }
  | { readonly kind: 'clearVisual'; readonly data: VisualData }
  | { readonly kind: 'saveAppearance'; readonly data: VisualData }
  | { readonly kind: 'visualStatus'; readonly data: VisualStatusData }
  | { readonly kind: 'saveVisualSettings'; readonly data: VisualStatusData }
  | { readonly kind: 'bulkVisual'; readonly data: VisualStatusData }
  | { readonly kind: 'replaceAsset'; readonly data: VisualStatusData };

/** A player's row in the visual status list (docs/11 §9.2). */
export interface VisualStatusRow {
  readonly id: string;
  readonly name: string;
  readonly position: string;
  readonly jersey?: number;
  readonly portrait: { readonly seed: number; readonly appearance: Appearance };
  readonly art?: PlayerArt;
  readonly has: {
    readonly MAIN: boolean;
    readonly ICON: boolean;
    readonly CARD: boolean;
    readonly STAND: boolean;
  };
  /** Expression and outfit pictures. */
  readonly variants: number;
}

/** The club's visual status (docs/11 §9.2): the players, the least done first. */
export interface VisualStatusData {
  readonly club: ClubRef;
  readonly settings: VisualSettings;
  readonly players: readonly VisualStatusRow[];
  /** Every picture this save refers to, history included. */
  readonly inUse: readonly string[];
}

/** A player's pictures (docs/11 §9.1): whether they can be edited, the active ones, the history. */
export interface VisualData {
  readonly player: string;
  /** docs/11 §2: on the user's club, or edited before. */
  readonly editable: boolean;
  readonly art: PlayerArt;
  readonly history: readonly VisualSlotVersion[];
  /** The appearance profile and character type (docs/11 §5.1; T3-13). */
  readonly profile: PlayerProfileView;
  /** The team style and uniform description for the prompt helper (docs/11 §5.2). */
  readonly settings: VisualSettings;
}

/** The user's games (docs/06 §4.9 日程; T3-10). */
export interface ScheduleData {
  readonly games: readonly {
    readonly id: number;
    readonly turnCode: string;
    readonly venue: 'HOME' | 'AWAY';
    readonly opponent: ClubRef;
    readonly status: string;
    readonly score?: { readonly own: number; readonly opp: number };
  }[];
}

/** A played game (docs/06 §4.9; T3-10). */
export interface MatchReportData {
  readonly id: number;
  readonly turnCode: string;
  readonly home: ClubRef;
  readonly away: ClubRef;
  /** The user's side, if the user played. */
  readonly userSide?: 'HOME' | 'AWAY';
  readonly score: { readonly home: number; readonly away: number };
  readonly overtime: boolean;
  readonly teams: Readonly<Record<'HOME' | 'AWAY', SavedTeamStats>>;
  readonly players: readonly SavedPlayerStats[];
  readonly drives: readonly SavedDrive[];
  /** The key plays with 「なぜ？」 and their EPA (the user's games). */
  readonly keyPlays: readonly (PlayView & { readonly epa: number })[];
  /** The abilities that fired for the play's principals, by player, most often first. */
  readonly abilities: readonly {
    readonly side: 'HOME' | 'AWAY';
    readonly player: string;
    readonly nameJa: string;
    readonly rarity: string;
    readonly description: string;
    readonly count: number;
  }[];
  /** The reasons for the user's side (or the winner), biggest EPA first. */
  readonly reasons: readonly {
    readonly kind: 'PLAYS' | 'TURNOVERS';
    readonly offense: 'HOME' | 'AWAY';
    readonly family?: string;
    readonly coverage?: string;
    readonly plays: number;
    readonly success: number;
    readonly epa: number;
  }[];
  /** The side the reasons are for. */
  readonly reasonsFor: 'HOME' | 'AWAY';
}

/** One play as the match viewer shows it (docs/06 §5; T3-09c). */
export interface PlayView {
  readonly no: number;
  readonly period: number;
  /** Seconds left in the quarter at the snap. */
  readonly clock: number;
  readonly offense: 'HOME' | 'AWAY';
  readonly down: number;
  readonly distance: number;
  /** Yards from the offense's own goal line (0–100). */
  readonly ballOn: number;
  readonly drive: number;
  readonly kind: string;
  readonly result: string;
  readonly yards: number;
  readonly firstDown: boolean;
  readonly turnover?: string;
  readonly scoreType?: string;
  /** Score after the play. */
  readonly score: { readonly home: number; readonly away: number };
  readonly text: string;
  readonly key: boolean;
  /** Why the play is a highlight (T20-02, core `highlightOf`); none when it is not one. */
  readonly highlight?: 'SCORE' | 'TURNOVER' | 'MAIN' | 'ABILITY' | 'LATE';
  /** A main character of the user club made this big play (T20-04): her cut-in (engine id, name). */
  readonly star?: {
    readonly playerId: string;
    readonly name: string;
    /** Her content key (her voices, T21-04). */
    readonly contentKey?: string;
    /** The opponent's ace against the user's club (T22-03): the cut-in in her club's colors. */
    readonly rival?: boolean;
  };
  /** The offensive play (name) and the defensive call (coverage name, blitz). */
  readonly offCall?: string;
  readonly defCall?: string;
  readonly blitz?: boolean;
  /** The abilities worth telling (principals, rarest first). */
  readonly abilities: readonly {
    readonly nameJa: string;
    readonly rarity: string;
    readonly description: string;
    readonly player: string;
    /** The engine id (`P<player_id>`), for her face in the cut-in (T12-06). */
    readonly playerId: string;
  }[];
  /** The check that decided the play and its probability (none for penalties and the like). */
  readonly decisive?: { readonly check: string; readonly p: number };
  /** Every check made, without the penalty checks (the 「詳細」). */
  readonly checks: readonly { readonly check: string; readonly p: number }[];
  /**
   * The biggest contributions (logit, summed by key), without the penalty checks; an ability's
   * contribution carries its rarity (shown in the ability colour, docs/06 §5.4).
   */
  readonly factors: readonly {
    readonly label: string;
    readonly logit: number;
    readonly rarity?: string;
  }[];
}

/** The halftime panel (docs/06 §5.5, D-04; T3-09c). */
export interface HalftimeView {
  readonly oppOffense: OffensePreview;
  readonly oppDefense: DefensePreview;
  readonly ownFamilies: readonly {
    readonly family: string;
    readonly plays: number;
    readonly successPct: number;
  }[];
  readonly tired: readonly { readonly label: string; readonly energy: number }[];
  readonly advice: readonly Advice[];
  /** The plan the first half was played with. */
  readonly plan: GameplanPlan;
  readonly players: readonly GameplanPlayer[];
  readonly oppPlayers: readonly GameplanPlayer[];
}

export interface MatchStartData {
  readonly matchId: number;
  readonly turnCode: string;
  readonly home: ClubRef;
  readonly away: ClubRef;
  readonly userSide: 'HOME' | 'AWAY';
  readonly plays: readonly PlayView[];
  readonly halftime: HalftimeView;
  /** Coverage id → name. */
  readonly coverages: Readonly<Record<string, string>>;
  /** Both clubs' players' faces by engine id (the ability cut-in, T12-06). */
  readonly faces: Readonly<Record<string, MatchFace>>;
}

export interface MatchFinishData {
  readonly plays: readonly PlayView[];
  readonly final: { readonly home: number; readonly away: number };
  readonly overtime: boolean;
  /** Other games of the week played with it. */
  readonly others: readonly {
    readonly home: string;
    readonly away: string;
    readonly homeScore: number;
    readonly awayScore: number;
  }[];
  readonly mvp?: MatchMvp;
  /** The main character of the user club who says the win's voice (T21-04, docs/12 §10.4). */
  readonly voiceKey?: string;
}

/** A short summary of a demo match (for the skeleton screen). */
export interface DemoMatchSummary {
  readonly home: string;
  readonly away: string;
  readonly homeScore: number;
  readonly awayScore: number;
  readonly plays: number;
  /** A few lines of commentary. */
  readonly lines: readonly string[];
  readonly ms: number;
}

export type ToWorker =
  | { readonly type: 'job'; readonly id: number; readonly job: WorkerJob }
  | {
      readonly type: 'sqlResult';
      readonly id: number;
      readonly rows?: readonly SqlRow[];
      readonly error?: string;
    };

export type FromWorker =
  | { readonly type: 'ready' }
  | { readonly type: 'jobDone'; readonly id: number; readonly result: JobResult }
  | { readonly type: 'jobFailed'; readonly id: number; readonly error: string }
  | {
      readonly type: 'sql';
      readonly id: number;
      readonly op: 'query';
      readonly sql: string;
      readonly params: readonly SqlValue[];
    }
  | {
      readonly type: 'sql';
      readonly id: number;
      readonly op: 'execBatch';
      readonly statements: readonly SqlStatement[];
    };

/** The practice screen (T4-04, docs/06 §4.8). */
export interface PracticeRow {
  readonly id: number;
  readonly name: string;
  readonly position: string;
  readonly ovr: number;
  readonly fatigue: number;
  readonly condition: string;
  readonly menu: Menu;
  readonly target?: string;
  readonly auto: boolean;
  /** Practice experience per attribute expected this week. */
  readonly expected: number;
  /** The injury chance × in the next game. */
  readonly injury: number;
  /** Red abilities the player could work on (OVERCOME). */
  readonly reds: readonly { readonly id: string; readonly nameJa: string }[];
}

/** Uses of learning points (T5-08, docs/02 §10.6). */
export const SPEND_ACTIONS = ['SPECIAL_TRAINING', 'CHEMISTRY', 'FAMILIARITY', 'SCOUT_FOCUS', 'RUSH_BUILD', 'STAFF_TRAINING', 'FAN_EVENT', 'COACH_TEACHING', 'OVERCOME'] as const;
export type SpendAction = (typeof SPEND_ACTIONS)[number];

/** The second phase of a spend (docs/08 §11.1): the effect and the save's record, by `ref`. */
export interface LearningSpendJob {
  readonly kind: 'learningSpend';
  readonly ref: string;
  readonly action: SpendAction;
  /** The one kind of learning points (T12-19, ADR-019). */
  readonly type: 'PT';
  readonly amount: number;
  readonly target: Record<string, unknown>;
}

/** What the use screen offers this game week (T5-08). */
/** One skill in the special training's preview (T10-07): value, rank, experience, the next three points' costs. */
export interface TrainingSkill {
  readonly value: number;
  readonly rank: string;
  readonly exp: number;
  readonly costs: readonly number[];
  /** Points left to the skill's cap (the potential, T12-19); the cards show it as a band. */
  readonly room: number;
}

export interface LearningUsesData {
  /** The club's colours (the generated portraits on the player cards, T12-19). */
  readonly club: Pick<ClubRef, 'colors'>;
  /** The special training's preview (T10-07): experience per use, the menus' skills, each player's skills. */
  readonly training: {
    readonly exp: number;
    readonly menus: Readonly<Record<string, readonly string[]>>;
    readonly players: Readonly<Record<number, Readonly<Record<string, TrainingSkill>>>>;
  };
  /** Each use's cost, in the one kind of points (no weekly limit since T12-19, ADR-019). */
  readonly actions: Readonly<Partial<Record<SpendAction, { readonly cost: number; readonly gain?: number }>>>;
  /**
   * The user's players as cards (T12-19): the face, the number, the OVR and its rank. `knacks`: the
   * abilities a top-level knack lets the special training teach her (T6-11).
   */
  readonly players: readonly (MatchFace & {
    readonly id: number;
    readonly name: string;
    readonly position: string;
    readonly ovr: number;
    readonly ovrRank: string;
    readonly knacks?: readonly { readonly id: string; readonly name: string }[];
  })[];
  readonly menus: readonly string[];
  readonly chemistry: readonly { readonly kind: string; readonly value: number }[];
  readonly familiarity: { readonly OFF: number; readonly DEF: number };
  readonly prospects: readonly { readonly id: number; readonly name: string; readonly position: string; readonly level: number }[];
  readonly building: readonly { readonly kind: string; readonly to: number; readonly weeksLeft: number }[];
  readonly staff: readonly { readonly id: number; readonly name: string; readonly role: string; readonly ratings: Readonly<Record<string, number>>; readonly trained: boolean }[];
  readonly popularity: number;
  /**
   * Coach teaching (T5-09): each ability a coach of the club can teach (one rarity down), with the
   * players who could learn it and each one's chance; the programmes running.
   */
  readonly teaching: readonly {
    readonly staffId: number;
    readonly staff: string;
    readonly abilityId: string;
    readonly ability: string;
    readonly rarity: string;
    readonly players: readonly { readonly id: number; readonly chance: number }[];
  }[];
  readonly programs: readonly { readonly player: string; readonly ability: string; readonly staff: string; readonly weeksLeft: number; readonly chance: number }[];
  /** The club's players' red abilities (OVERCOME, T5-09). */
  readonly red: readonly { readonly playerId: number; readonly player: string; readonly abilityId: string; readonly ability: string }[];
}

/** A focus unit's button (T12-04, docs/06 §4.8). */
export interface PracticeUnitView {
  readonly unit: FocusUnit;
  /** The attributes it trains more (none for REST), and its positions. */
  readonly attrs: readonly string[];
  readonly positions: readonly string[];
  /** The practice level (1–5), its points and the points of the next level (none at Lv5). */
  readonly level: number;
  readonly points: number;
  readonly next?: number;
  /** The unit players' growth × at the level. */
  readonly growth: number;
  /** At each intensity: the week's mean practice experience of the unit's players and the others, season fatigue added, the team's injury ×. */
  readonly byIntensity: Readonly<
    Record<Intensity, { readonly unit: number; readonly others: number; readonly fatigue: number; readonly injury: number }>
  >;
  /** Up to three faces: the club's characters in the unit (the main ones first), then starters. */
  readonly faces: readonly {
    readonly playerId: number;
    readonly name: string;
    readonly portrait: { readonly seed: number; readonly appearance: Appearance };
    readonly art?: PlayerArt;
    readonly jersey?: number;
    /** A main character (her face ring gold, T12-13). */
    readonly main?: boolean;
  }[];
}

export interface PracticeData {
  readonly plan: PracticePlan;
  readonly club: Pick<ClubRef, 'colors'>;
  /** The team's mean season fatigue. */
  readonly teamFatigue: number;
  readonly units: readonly PracticeUnitView[];
  readonly players: readonly PracticeRow[];
  /** The week's learning tailwind (T19-05); absent in the offseason. */
  readonly tailwind?: TailwindView;
}

/** A coach or scout (T4-11, docs/06 §4.13). Ratings 0–100. */
export interface StaffView {
  readonly id: number;
  readonly name: string;
  readonly age: number;
  readonly role: StaffRole;
  /** The rating that counts for the role. */
  readonly overall: number;
  readonly ratings: {
    readonly offPlaycalling: number;
    readonly defPlaycalling: number;
    readonly adaptability: number;
    readonly gameManagement: number;
    readonly discipline: number;
    readonly development: number;
    readonly scouting: number;
    readonly specialty?: string;
  };
  /** Abilities she can teach (one rarity below her own, D-06; teaching itself is T5-09). */
  readonly teachable: readonly { readonly id: string; readonly rarity: string; readonly name: string }[];
  readonly personality: string;
  readonly salary: number;
  readonly yearsLeft: number;
  /** A former player of the league. */
  readonly former: boolean;
  /** In the market: her salary if hired. */
  readonly ask?: number;
}

/** The staff screen (T4-11, docs/06 §4.13). */
export interface StaffData {
  readonly year: number;
  readonly staff: readonly StaffView[];
  readonly market: readonly StaffView[];
  readonly roles: Readonly<Record<StaffRole, { readonly n: number; readonly min: number; readonly max: number }>>;
  /** Share of the rest of a fired contract paid out. */
  readonly severance: number;
  /** Years of a new contract. */
  readonly contractYears: number;
}

/** A facility on the finance screen (T4-10, docs/06 §4.13). */
export interface FacilityView {
  readonly kind: FacilityKind;
  readonly level: number;
  /** Training exp ×, recovery ×, scouting ×, seats, initial scouting points. */
  readonly effect: number;
  readonly upkeep: number;
  /** The next level when no work is under way. */
  readonly next?: { readonly to: number; readonly cost: number; readonly weeks: number; readonly effect: number };
  readonly upgrading?: { readonly to: number; readonly turnsLeft: number };
}

/** The finance screen (T4-10, docs/06 §4.13). Money in $M. */
/** The league screen (T4-13, docs/06 §4.10). */
export interface LeagueData {
  readonly year: number;
  /** Conference by conference, division by division. */
  readonly standings: readonly (StandingLine & {
    readonly conference: string;
    readonly division: string;
    readonly divisionName: string;
    readonly seed?: number;
  })[];
  /** This season's stat leaders so far, top 5 each. */
  readonly leaders: readonly {
    readonly stat: string;
    readonly rows: readonly { readonly name: string; readonly team: string; readonly position: string; readonly value: number }[];
  }[];
  readonly trades: readonly {
    readonly year: number;
    readonly a: ClubRef;
    readonly b: ClubRef;
    /** Players and picks each side gave. */
    readonly aGave: readonly string[];
    readonly bGave: readonly string[];
  }[];
}

/** Another club's roster as the league sees it (OVR as a band, abilities by colour only). */
export interface ClubPlayersData {
  readonly club: ClubRef;
  /** The AI club's mode (CONTEND / MIDDLE / REBUILD) and style (FA / DRAFT / BALANCED), T4-15. */
  readonly mode: 'CONTEND' | 'MIDDLE' | 'REBUILD';
  readonly style: 'FA' | 'DRAFT' | 'BALANCED';
  /** The front office's grade (D-21, T6-02): development, contracts, conditioning, scouting. */
  readonly front: 'S' | 'A' | 'B' | 'C' | 'D';
  readonly players: readonly {
    readonly id: number;
    readonly name: string;
    readonly position: string;
    readonly age: number;
    readonly ovrLow: number;
    readonly ovrHigh: number;
    readonly abilities: readonly string[];
  }[];
}

/** The history screen (T4-13, docs/06 §4.16). */
/** A year of the club's walk (T19-03, docs/02 §17.1): its record, its goal, its chapters, its pictures, its MVP. */
export interface TimelineYear {
  readonly year: number;
  /** The season being played. */
  readonly current: boolean;
  readonly record: { readonly wins: number; readonly losses: number; readonly ties: number };
  /** The division place and the playoffs' end (a finished season). */
  readonly place?: number;
  readonly playoff?: string;
  readonly goal?: { readonly tier: 'WINS3' | 'WINNING' | 'PLAYOFF' | 'DIVISION' | 'BOWL'; readonly result?: 'MET' | 'MISSED' };
  readonly chapters: readonly { readonly id: 'OPENING' | 'FIRST_WIN' | 'RIVAL' | 'PLAYOFF' | 'BOWL'; readonly n: number }[];
  /** The memorial pictures of the year (their kind; `hash` once imported). */
  readonly memorials: readonly { readonly kind: MemorialKind; readonly hash?: string }[];
  readonly mvp?: { readonly name: string; readonly position: string };
}

export interface HistoryData {
  /** The user's club's walk, the oldest year first (T19-03). */
  readonly timeline: readonly TimelineYear[];
  readonly clubs: readonly ClubRef[];
  /** The club shown in 球団史 (the user's by default). */
  readonly club: ClubRef;
  readonly seasons: readonly {
    readonly year: number;
    readonly wins: number;
    readonly losses: number;
    readonly ties: number;
    readonly pointsFor: number;
    readonly pointsAgainst: number;
    readonly place: number;
    readonly playoff?: string;
    readonly generated: boolean;
  }[];
  readonly almanac: readonly {
    readonly year: number;
    readonly generated: boolean;
    readonly champion?: ClubRef;
    readonly runnerUp?: ClubRef;
    readonly awards: readonly { readonly type: string; readonly name: string; readonly position: string; readonly team?: string }[];
  }[];
  readonly records: readonly {
    readonly scope: 'SEASON' | 'GAME' | 'CAREER';
    readonly stat: string;
    readonly value: number;
    readonly name: string;
    readonly team?: string;
    readonly year: number;
  }[];
  readonly hallOfFame: readonly {
    readonly name: string;
    readonly position: string;
    readonly team?: string;
    readonly year: number;
    readonly value: number;
    readonly generated: boolean;
  }[];
  /** The club's draft picks by year (the save's drafts). */
  readonly draft: readonly { readonly year: number; readonly round: number; readonly pick: number; readonly name: string; readonly position: string }[];
}

export interface FinanceData {
  readonly year: number;
  readonly cash: number;
  readonly loan: number;
  readonly loanMax: number;
  readonly loanRate: number;
  /** The loan at its limit and still short: only minimum contracts, no building. */
  readonly crisis: boolean;
  readonly popularity: number;
  readonly market: number;
  /** `value`・`min`・`max` in $M of the first year's cap; × `scale` (this year's cap ÷ the first's) is this year's $M (T7-01b). */
  readonly budget: { readonly value: number; readonly min: number; readonly max: number; readonly scale: number };
  readonly cap: { readonly cap: number; readonly floor: number; readonly payroll: number };
  /** This season so far, by category (income positive). */
  readonly season: { readonly rows: readonly { readonly category: string; readonly amount: number }[]; readonly net: number };
  readonly last?: { readonly rows: readonly { readonly category: string; readonly amount: number }[]; readonly net: number };
  /** Net by turn of this season (0 = O1). */
  readonly turns: readonly { readonly turn: number; readonly net: number }[];
  readonly upkeep: number;
  readonly facilities: readonly FacilityView[];
  /** The recovery facility (ADR-018): the user's club only, no effect on the game, the spots it opens. */
  readonly recovery: {
    readonly level: number;
    readonly max: number;
    readonly upkeep: number;
    readonly venues: readonly string[];
    readonly next?: { readonly to: number; readonly cost: number; readonly weeks: number; readonly venue: string };
    readonly upgrading?: { readonly to: number; readonly turnsLeft: number };
  };
}

/** The contracts screen (T4-05, docs/02 §8.4). Money in $M. */
export interface ContractsData {
  readonly year: number;
  readonly turnCode: string;
  readonly cap: number;
  readonly floor: number;
  readonly payroll: number;
  readonly dead: number;
  readonly space: number;
  /** Re-signing talks (O1–O2). */
  readonly talksOpen: boolean;
  readonly maxYears: number;
  /** Players on the roster and its limit this turn; the practice squad (D-17, T4-09). */
  readonly roster: { readonly n: number; readonly max: number; readonly practice: number; readonly practiceMax: number; readonly practiceAge: number };
  readonly players: readonly {
    readonly id: number;
    readonly name: string;
    readonly position: string;
    readonly age: number;
    readonly ovr: number;
    readonly salary: number;
    /** On the practice squad. */
    readonly practice: boolean;
    /** A first-round rookie whose contract ended: the fifth-year option's salary (O1–O2). */
    readonly option?: number;
    /** Seasons left including this one (0 = ended last season: re-sign or let go at O2). */
    readonly yearsLeft: number;
    readonly guarantee: number;
    readonly type: string;
    /** Dead money if released now (this season, next season). */
    readonly dead: { readonly now: number; readonly next: number };
    readonly ask?: number;
    readonly canTalk?: boolean;
    readonly round?: number;
  }[];
}

/** Free agents (T4-06, docs/02 §7.4). Money in $M. */
export interface FreeAgentsData {
  readonly turnCode: string;
  /** O3–O4: sealed offers decided at the end of the turn; else an answer at once. */
  readonly bidding: boolean;
  /** Cap space after the pending offers. */
  readonly space: number;
  /** Players under contract plus pending offers. */
  readonly roster: number;
  readonly rosterMax: number;
  readonly maxYears: number;
  readonly players: readonly {
    readonly id: number;
    readonly name: string;
    readonly position: string;
    readonly age: number;
    readonly ovr: number;
    readonly ask: number;
    /** The length the player wants. */
    readonly years: number;
    /** The user's pending offer. */
    readonly offer?: { readonly salary: number; readonly years: number; readonly guarantee: number };
  }[];
}

/** One club's side of the trade screen (T4-07, docs/06 §4.12). Money in $M. */
export interface TradeSide {
  readonly team: string;
  readonly mode: 'CONTEND' | 'MIDDLE' | 'REBUILD';
  /** Position groups the club is short of. */
  readonly needs: readonly string[];
  readonly players: readonly {
    readonly id: number;
    readonly name: string;
    readonly position: string;
    readonly age: number;
    readonly ovr: number;
    readonly salary: number;
    readonly yearsLeft: number;
    /** The value to this club [$M-years]. */
    readonly value: number;
    readonly untouchable: boolean;
  }[];
  /** Draft picks not yet used (T4-08). */
  readonly picks: readonly {
    readonly id: number;
    readonly year: number;
    readonly round: number;
    /** Once the order is set (O6). */
    readonly overall?: number;
    /** The club the pick came from. */
    readonly original: string;
    readonly value: number;
  }[];
}

/** A deal the user builds: players and picks each way. */
export interface TradeOffer {
  readonly partner: string;
  readonly give: readonly number[];
  readonly get: readonly number[];
  readonly givePicks?: readonly number[];
  readonly getPicks?: readonly number[];
}

export interface TradeProposal {
  readonly id: number;
  readonly from: string;
  /** What the AI club gives. */
  readonly give: readonly { readonly id: number; readonly name: string; readonly position: string; readonly ovr: number }[];
  /** What it wants from the user. */
  readonly get: readonly { readonly id: number; readonly name: string; readonly position: string; readonly ovr: number }[];
}

/** Trades (T4-07, docs/02 §7.5). */
export interface TradeData {
  readonly turnCode: string;
  /** Before the deadline (W11) or off-season. */
  readonly open: boolean;
  readonly clubs: readonly string[];
  readonly user: TradeSide;
  readonly partner: TradeSide;
  readonly proposals: readonly TradeProposal[];
}

/** A scout's target (T4-08, docs/02 §7.2). AUTO: the group of the club's weakest starter. */
export interface ScoutTarget {
  readonly type: 'AUTO' | 'GROUP' | 'REGION' | 'PLAYER';
  /** A roster group, a region (US/FR/BE/QC) or a player id. */
  readonly value: string;
}

/** What the user's club knows of a prospect (docs/02 §7.2). */
export interface ProspectView {
  readonly id: number;
  readonly name: string;
  readonly position: string;
  readonly region: string;
  readonly age: number;
  readonly heightCm: number;
  readonly weightKg: number;
  /** Information level 0–3. */
  readonly level: number;
  /** Scouting points to the next level (0 at L3). */
  readonly toNext: number;
  /** The weaker pool (likely undrafted). */
  readonly udfa: boolean;
  /** L1+: the OVR range. */
  readonly ovr?: readonly [number, number];
  /** L3: the potential grade, one step wide (best first). */
  readonly potential?: readonly [string, string];
  /** L2+. */
  readonly personality?: string;
  /** L2+: the growth type (shown as a hint). */
  readonly growth?: string;
  /** L2+: the ability slots; at L2 half of them show the colour, at L3 every one with its id. */
  readonly abilities?: readonly { readonly rarity?: string; readonly category?: string; readonly id?: string; readonly name?: string }[];
  /** At the combine (O5–O6): exact physical attributes. */
  readonly physical?: Readonly<Record<string, number>>;
  /** Rank on the user's board. */
  readonly board?: number;
}

/** The scouting screen (T4-08, docs/06 §4.11). */
export interface ScoutingData {
  readonly turnCode: string;
  /** The draft these prospects are for. */
  readonly year: number;
  /** Scouting points a scout makes a week. */
  readonly perScout: number;
  readonly scouts: readonly {
    readonly slot: number;
    readonly target: ScoutTarget;
    /** The scout (T4-11): name, ability, specialty (group or region, × 1.3), points a week. */
    readonly name?: string;
    readonly ability?: number;
    readonly specialty?: string;
    readonly points?: number;
  }[];
  readonly groups: readonly string[];
  readonly regions: readonly string[];
  readonly prospects: readonly ProspectView[];
}

export interface DraftPickView {
  readonly overall: number;
  readonly round: number;
  readonly team: string;
  /** The club the pick came from (differs after a trade). */
  readonly original: string;
  readonly player?: { readonly id: number; readonly name: string; readonly position: string };
}

/** The draft (T4-08, docs/02 §7.3, docs/06 §4.11). */
export interface DraftData {
  readonly year: number;
  /** O6: the draft is on. */
  readonly live: boolean;
  readonly clock?: { readonly overall: number; readonly round: number; readonly team: string };
  readonly userOnClock: boolean;
  readonly user: string;
  readonly userTeamId: number;
  /** The user's picks still to make. */
  readonly mine: readonly { readonly overall: number; readonly round: number }[];
  /** At O6 every pick; before it, the user's (order still open: overall 0). */
  readonly picks: readonly DraftPickView[];
  readonly available: readonly ProspectView[];
  readonly done: boolean;
}

/** The day as the stage shows it (T6-03, docs/02 §16). */
export interface CalendarData {
  readonly date: string;
  readonly slot: DaySlot;
  /** 0 = Monday … 6 = Sunday. */
  readonly weekday: number;
  /** The city the club is in today (its own, or an away game's; T6-04). */
  readonly place: string;
  readonly away: boolean;
  /** For display only (T6-04): the scene's time of day, the sky and the temperature (°C). */
  readonly time: TimeOfDay;
  readonly weather: Weather;
  readonly temperature: number;
  readonly year: number;
  readonly turnCode: string;
  readonly phase: 'OFFSEASON' | 'PRESEASON' | 'REGULAR' | 'PLAYOFF';
  readonly kind: DayKind;
  /** The player chooses an action now (a night or a day off). */
  readonly actionSlot: boolean;
  readonly action?: DayAction;
  /** The user's game of the turn. */
  readonly game?: { readonly date: string; readonly opponent: string; readonly home: boolean; readonly played: boolean; readonly today: boolean };
  /** Today's preseason game, once played. */
  readonly preseason?: { readonly opponent: string; readonly home: boolean; readonly userScore: number; readonly opponentScore: number };
  /** The morning the week's processing runs. */
  readonly nextTurn: string;
  /** The setting: 「次の予定へ」 does not stop on game days. */
  readonly passGameDays: boolean;
  /** The press conference's questions (T20-04): 1 by default, 3 in the settings. */
  readonly pressQuestions: 1 | 3;
  /** The setting 「案内を飛ばす」 (T22-05): the first hour's guide off. */
  readonly skipGuide: boolean;
}

/** A day on (and the turn processed on the way, if one was). */
export interface DayData {
  readonly calendar: CalendarData;
  readonly turn?: AdvanceData;
  /** How many turns 「次の予定へ」 went through. */
  readonly turns?: number;
  /** An event that started on its own as the slot began (T6-09; since T15-03 it waits locked on the stage instead). */
  readonly event?: EventView;
  /** A scene began on its own and waits locked on the stage (T15-03): 「次の予定へ」 stops there. */
  readonly locked?: boolean;
  /** Locked scenes left unopened that became letters (T15-03). */
  readonly filed?: number;
  /** Milestones reached: their memorial prompts are ready in the album (T6-13). */
  readonly memorials?: readonly MemorialNotice[];
  /** The user's players who rose on the practice day(s) just ended (T12-05), the biggest rise first. */
  readonly practice?: readonly GrowthUp[];
  /** The practice day(s) just ended (T12-13): their dates, the focus unit, its level before and after, the squad's stamina after. */
  readonly practiceDay?: PracticeDay;
}

/** A practice day's summary for its results (T12-13, docs/06 §4.8). */
export interface PracticeDay {
  readonly dates: readonly string[];
  readonly unit: FocusUnit;
  readonly levelFrom: number;
  readonly levelTo: number;
  readonly stamina: number;
  /** The learning's tailwind (T19-05): the week's percent and the attribute points it added these days. */
  readonly tailwind?: { readonly pct: number; readonly ups: number };
}

/** The week's learning tailwind in the save (T19-05, docs/02 §17.2); absent in the offseason. */
export interface TailwindView {
  /** This week's was kept (drawn from learning.db). */
  readonly charged: boolean;
  /** The week's practice experience rise, in %. */
  readonly pct: number;
  /** Graded right answers drawn. */
  readonly answers: number;
  /** Attribute points it added this week so far. */
  readonly ups: number;
}

/** The milestones of a memorial picture (docs/02 §11.11). */
export type MemorialKind = 'FIRST_WIN' | 'FIRST_PLAYOFF' | 'BOWL' | 'AWARD' | 'RECORD' | 'BOND5' | 'FINALE' | 'RETIRE' | 'HOF' | 'CONFESSION' | 'DATING_1Y' | 'EVENT' | 'GOAL' | 'CHAPTER';

/** A milestone just reached (T6-13). */
export interface MemorialNotice {
  readonly kind: MemorialKind;
  readonly names: readonly string[];
}

/** The memorials (T6-13, docs/11 §5.3): the prompt to copy, the picture once imported. */
export interface MemorialData {
  readonly items: readonly {
    readonly id: number;
    readonly kind: MemorialKind;
    readonly date: string;
    readonly names: readonly string[];
    /** An award's or a record's code (an event picture's: the event id). */
    readonly detail?: string;
    /** An event picture's title (T7-17). */
    readonly title?: string;
    /** The imported picture (art library hash). */
    readonly hash?: string;
  }[];
  /** The memorial hung on the stage. */
  readonly onStage?: number;
}

/** A line of the event (docs/02 §11.8): a cast member, the GM or the narration. */
export interface EventLine {
  readonly speaker: string;
  /** The speaker's name (a cast member). */
  readonly name?: string;
  readonly text: string;
  readonly expression?: string;
  /** What came of it, shown as a reward with its mark (the screen's, T11-11; not from the content). */
  readonly reward?: 'heart' | 'star' | 'up' | 'sparkle';
  /** Its moment in `content/ui/feel.json` (T19-06): a gain is small, a level is medium. */
  readonly feel?: FeelEvent;
}

/** What a choice does, as a mark beside it (T12-15): the kind, and the size of an affinity or morale change. */
export interface ChoiceEffect {
  readonly type: 'AFFINITY' | 'MORALE' | 'KNACK' | 'COSTUME' | 'DATING' | 'LIVING_START';
  readonly size?: 'S' | 'M' | 'L';
}

/** An event as the stage plays it (T6-09). */
export interface EventView {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  /** The place it is played in (an outing's spot, the first scene's), for the background. */
  readonly location?: string;
  /** Cast role → who, with the picture. */
  readonly cast: Readonly<
    Record<
      string,
      {
        readonly playerId: string;
        readonly name: string;
        readonly portrait: { readonly seed: number; readonly appearance: Appearance };
        readonly art?: PlayerArt;
        readonly jersey?: number;
        /** A unique character's content key (her pair word book, T15-07). */
        readonly key?: string;
      }
    >
  >;
  readonly scenes: readonly EventLine[];
  readonly choices: readonly { readonly id: string; readonly text: string; readonly effects?: readonly ChoiceEffect[] }[];
  /** A character's story: its episode number (「第3話」, T12-15). */
  readonly episode?: number;
  /**
   * A (a unique character) says a word learned in a line (T6-14 for the learning partner; every
   * event since T15-07): the topic's words first, else the latest right.
   */
  readonly wordLine?: boolean;
  /** Read from a letter (T15-03): its effects are a step smaller. */
  readonly letter?: boolean;
  /** On a topic of a genre A likes (T15-08): 「話が合う」 first, her affinity a size larger. */
  readonly liked?: boolean;
}

/** The press conference after a game (T15-09, docs/02 §10.12 の7): three questions, three answers each. */
export interface PressView {
  readonly matchId: number;
  readonly result: 'WIN' | 'LOSS' | 'TIE';
  readonly opponent: string;
  /** The club's score first, 「24-17」. */
  readonly score: string;
  readonly questions: readonly {
    readonly id: string;
    readonly textFr: string;
    readonly textJa: string;
    /** In a drawn order; `index` is the content's (what `answerPress` takes). */
    readonly answers: readonly { readonly index: number; readonly textFr: string; readonly textJa: string; readonly right: boolean }[];
  }[];
  /** Popularity by the right answers 0–3 (`press.json`). */
  readonly popularity: readonly number[];
}

/** What a press conference gave (T15-09): the right answers and the popularity added. */
export interface PressResult {
  readonly correct: number;
  readonly popularity: number;
}

/** A locked scene or a letter (T15-03, docs/02 §10.12 の2): its title, the day it began, who it is with. */
export interface SceneLetterView {
  readonly id: number;
  readonly title: string;
  readonly date: string;
  readonly who?: EventView['cast'][string];
  /** The outing spot of its place, if any (the practice prefers its Paris words, T15-06). */
  readonly place?: string;
}

/** A message during a learning session (T15-04, docs/02 §10.12 の3): French, three replies. */
export interface MessageView {
  readonly id: number;
  readonly from: EventView['cast'][string];
  readonly text: string;
  /** In a drawn order; `index` is what `answerMessage` takes. */
  readonly replies: readonly { readonly index: number; readonly text: string }[];
  /** An invite: a right reply makes a promise. */
  readonly invite?: boolean;
}

/** What came of a reply (T15-04): the translation after it, her answer, the affinity, a promise made. */
export interface MessageAnswer {
  readonly right: boolean;
  readonly translation: string;
  readonly replyJa: string;
  /** The reply that fit (French). */
  readonly rightText: string;
  readonly reaction: string;
  readonly lines: EventOutcome['lines'];
  readonly promise?: PromiseView;
  /** Her words in it for the pair word book (T15-07): her key, name, the message, its title, the lemmas. */
  readonly pair?: { readonly key: string; readonly speaker: string; readonly line: string; readonly title: string; readonly words: readonly string[] };
}

/** A promise (T15-04): an outing or an intimate spot with her, without topics, for some days more. */
export interface PromiseView {
  readonly id: number;
  readonly with: EventView['cast'][string];
  readonly kind: 'OUTING' | 'VENUE';
  /** The date spot's or the intimate spot's id, and its name. */
  readonly target: string;
  readonly targetName: string;
  /** Days left (0: the last day). */
  readonly daysLeft: number;
  /** Hurt: an outing waits until she is well (the promise keeps to its last day). */
  readonly hurt?: boolean;
}

/** The letters kept, the newest first, and the answers one takes to open (T15-03). */
export interface LettersData {
  readonly letters: readonly SceneLetterView[];
  readonly answers: number;
}

/** A player's outfits (T6-15, docs/02 §11.3). */
export interface WardrobeData {
  readonly player: string;
  /** One of the user's club (only they can be dressed or bought for). */
  readonly mine: boolean;
  /** The outfit chosen for days off and nights. */
  readonly dress?: string;
  readonly outfits: readonly {
    readonly id: string;
    readonly name: string;
    readonly unlocked: boolean;
    /** The user imported a MAIN picture of it. */
    readonly picture: boolean;
    readonly unlock:
      | { readonly type: 'BASE' | 'CHAMPION' | 'EVENT' }
      | { readonly type: 'LEVEL'; readonly level: number }
      | { readonly type: 'ETOILE'; readonly cost: number };
    readonly months?: readonly number[];
  }[];
}

/** The learning partner (T6-14, docs/02 §10.8). */
export interface PartnerData {
  /** Her picture: her player in this save, else the portrait of her looks (`playerId` empty). */
  readonly partner?: EventView['cast'][string];
  /** The partner's content id (learning.db's choice, kept in the save). */
  readonly key?: string;
  /** A partner named in this save before T12-07 (a content id), to move into learning.db. */
  readonly legacy?: string;
  /**
   * The main characters (ADR-017: 16), whether she plays in this save, and on the club; her face
   * for the card (her player here, else her portrait) and whether she speaks French (T24-02).
   */
  readonly choices: readonly {
    readonly key: string;
    readonly name: string;
    readonly position: string;
    readonly level: number;
    readonly onClub: boolean;
    readonly here: boolean;
    readonly french: boolean;
    readonly who: EventView['cast'][string];
  }[];
  /** The club's French speakers who are not mains (T24-02): this save's own partner, if named. */
  readonly speakers: readonly { readonly playerId: string; readonly name: string; readonly position: string; readonly level: number }[];
  /** This save's own partner (one of `speakers`, T24-02); `key` is then absent. */
  readonly player?: string;
  /** A session gives affinity in this save (she plays in it). */
  readonly bonusHere: boolean;
  /** Today's affinity given already. */
  readonly givenToday: boolean;
  /** The affinity is given (the character layer shown). */
  readonly affinityOn: boolean;
  /** What she says (`{word}`, `{meaning}`, `{example}`, `{exampleJa}`). */
  readonly lines: { readonly GREET: readonly string[]; readonly DONE: readonly string[]; readonly EXAMPLE: readonly string[]; readonly EVENT: readonly string[] };
  /** Her lines during a session, French with a translation (T9-01; her own set, else the default). */
  readonly talk: PartnerLineSet;
  /** Her picture by expression (T9-01): the MAIN variant for a study evening in casual clothes. */
  readonly faces: Readonly<Partial<Record<PartnerFace, PlayerArt>>>;
}

/**
 * Studying together (ADR-023, docs/02 §10.13, T17-03): the settings' tier cap, the display stream's
 * seed and date, the 16 mains, and the one chosen.
 */
export interface StudyData {
  /** The highest study-photo tier shown (0: closed — fan service 0 or the 「最小」 display). */
  readonly cap: number;
  /** The character layer's 「最小」 display (T24-03): the training shows the place, not her, and no voice. */
  readonly minimal: boolean;
  readonly fanService: number;
  readonly romance: number;
  /** The save's master seed (text) and today's date: the photos' display stream. */
  readonly seed: string;
  readonly date: string;
  readonly characters: readonly { readonly key: string; readonly name: string; readonly who: EventView['cast'][string] }[];
  readonly her?: {
    readonly key: string;
    readonly name: string;
    readonly who: EventView['cast'][string];
    /** Her casual (or chosen) outfit's picture, apart from the base picture. */
    readonly costume?: PlayerArt;
    readonly personality: string;
    readonly level: number;
    readonly dating: boolean;
  };
}

/** The expressions the learning screen shows (docs/11 §3, T9-01). */
export type PartnerFace = 'NORMAL' | 'SMILE' | 'SHY' | 'SURPRISED' | 'FRUSTRATED';

/** What came of an event or a plain talk: the reply, and the affinity and morale it moved. */
export interface EventOutcome {
  readonly reply: readonly EventLine[];
  /** The character said no herself (her level was under the choice's). */
  readonly refused: boolean;
  readonly lines: readonly {
    readonly kind: 'AFFINITY' | 'MORALE' | 'KNACK' | 'COSTUME' | 'DATING' | 'LIVING';
    /**
     * KNACK: the ability's name (`level` = the knack's level, `points` = the knack points gained,
     * `levelUp` = they made a new level, `toNext` = points to the next level); COSTUME: the outfit's name.
     */
    readonly ability?: string;
    readonly toNext?: number;
    /** '' = the whole club. */
    readonly name: string;
    readonly points: number;
    readonly level: number;
    readonly levelUp: boolean;
  }[];
}

/** A talk, a session or a choice: the event to play now, or what came of it and the slot on. */
export interface ActionData {
  readonly event?: EventView;
  /** Where the outcome is shown (an outing's spot). */
  readonly place?: string;
  /** Who the outcome is with (an outing's partner). */
  readonly cast?: EventView['cast'];
  readonly outcome?: EventOutcome;
  readonly day?: DayData;
}

/** The recollection: the event, and the lines after the choice that was made. */
export interface ReplayData extends EventView {
  readonly after: readonly EventLine[];
}

/** A notice beside the stage (docs/06 §4.0): ▲ the injured, ◆ the contracts, the trade offers. */
export type StageNotice =
  | { readonly kind: 'INJURY'; readonly name: string; readonly weeks: number }
  | { readonly kind: 'TRADE'; readonly count: number }
  | { readonly kind: 'CONTRACT'; readonly count: number };

/** A decision card's choices (docs/02 §17.6, T21-06): her ask, a lower offer, letting her go. */
export const DECISION_CHOICE_IDS = ['FULL', 'LOW', 'LET_GO'] as const;
export type DecisionChoiceId = (typeof DECISION_CHOICE_IDS)[number];

/** One choice and what comes of it (きまり2): the same functions as the action. */
export interface DecisionChoice {
  readonly id: DecisionChoiceId;
  /** The offer ($M) and its years (none for letting her go). */
  readonly salary?: number;
  readonly years?: number;
  /** The cap space after it ($M). */
  readonly space: number;
  /** The home's ranks that change (rounded; none when she stays). */
  readonly team: readonly { readonly rank: 'OFF' | 'DEF' | 'KICK' | 'DEPTH' | 'TACTICS'; readonly delta: number }[];
  readonly affinity: number;
  readonly morale: number;
  /** Her answer to the offer (the negotiation's own). */
  readonly answer?: 'ACCEPT' | 'COUNTER' | 'REJECT';
  /** Her counter-offer ($M). */
  readonly counter?: number;
  /** Why it cannot be chosen: over the cap, or only minimum contracts in a crisis. */
  readonly blocked?: 'CAP' | 'CRISIS';
}

/** A decision card (docs/02 §17.6, T21-06): a main character's expiring contract. */
export interface DecisionCard {
  readonly kind: 'CONTRACT';
  readonly playerId: number;
  readonly key: string;
  readonly name: string;
  readonly position: string;
  readonly ovr: number;
  readonly age: number;
  /** Her ask ($M). */
  readonly ask: number;
  readonly face?: MatchFace;
  readonly choices: readonly DecisionChoice[];
  /** Cards waiting after this one. */
  readonly more: number;
}

/** What came of a choice, and the next card if one waits. */
export interface DecisionResult {
  readonly answer?: 'ACCEPT' | 'COUNTER' | 'REJECT';
  readonly counter?: number;
  readonly card?: DecisionCard;
}

/** What the GM may leave to Hélène (docs/02 §17.6, T21-05). */
export const DELEGATE_ITEMS = ['CONTRACTS', 'FA', 'DRAFT', 'PRACTICE', 'DEPTH'] as const;
export type DelegateItem = (typeof DELEGATE_ITEMS)[number];

/** The settings of the game (docs/02 §14.1, T6-12). */
export interface GameSettings {
  /** 0 none … 3 the most (never beyond). */
  readonly fanService: number;
  /** 0 friendship only, 1 liking, 2 confession and dating. */
  readonly romance: number;
  /** How much of the character layer shows: MINIMAL keeps the competitive game only. */
  readonly display: 'FULL' | 'MINIMAL';
  /** Whom the GM may date at once (T7-17). */
  readonly partners: 'ONE' | 'MANY';
  readonly difficulty: Difficulty;
  /** The items left to Hélène (T21-05, docs/02 §17.6). */
  readonly delegate: Readonly<Record<DelegateItem, boolean>>;
}

/** The home's team (ADR-016, T12-03, docs/06 §4.0). */
export interface HomeTeam {
  readonly ranks: readonly { readonly key: 'OFF' | 'DEF' | 'KICK' | 'DEPTH' | 'TACTICS'; readonly value: number; readonly rank: string }[];
  /** The squad's mean season fatigue (0–100). */
  readonly fatigue: number;
  /** The squad's mean morale (0–100) and its face (1 worst … 5 best). */
  readonly morale: number;
  readonly face: 1 | 2 | 3 | 4 | 5;
  /** Days until the user's game of the turn (0 = today), when one is coming. */
  readonly daysToGame?: number;
}

/** The stage (T6-05, docs/06 §4.0): the day, the scene, who stands on it, the cash and the notices. */
/** The goals' three tiers on the home (T19-01, docs/02 §17.1): this season's and this week's. */
export interface GoalsView {
  readonly season: {
    readonly year: number;
    readonly tier: 'WINS3' | 'WINNING' | 'PLAYOFF' | 'DIVISION' | 'BOWL';
    readonly current: number;
    readonly target: number;
    readonly met: boolean;
    readonly out: boolean;
    readonly reward: { readonly cashM: number; readonly popularity: number };
    /** Met and its ceremony not yet seen. */
    readonly celebrate: boolean;
  };
  readonly week: {
    readonly game?: { readonly opponent: string; readonly home: boolean; readonly days: number };
    /** The practice's focus unit, `AUTO` when the coach picks it. */
    readonly focus?: string;
  };
}

export interface StageData {
  readonly calendar: CalendarData;
  /** The night after the user's game today (T20-04): its result sets the stage's place and her line. */
  readonly afterGame?: 'WIN' | 'LOSS' | 'TIE';
  /** The goals (T19-01): the band on the home and the goals' screen. */
  readonly goals?: GoalsView;
  /** The week's learning tailwind (T19-05); absent in the offseason. */
  readonly tailwind?: TailwindView;
  /** Today's short talks without topics (T19-04, docs/02 §17.2): left and the day's number. */
  readonly shortTalk?: { readonly left: number; readonly perDay: number };
  /** A chapter of the club's story reached and its ceremony not yet seen (T19-02). */
  readonly chapter?: { readonly id: 'OPENING' | 'FIRST_WIN' | 'RIVAL' | 'PLAYOFF' | 'BOWL'; readonly n: number };
  /** The home's team (ADR-016, T12-03): five ranks, the squad's fatigue and morale, the days to the game. */
  readonly team?: HomeTeam;
  /** The memorial picture hung on the stage (T6-13; art library hash). */
  readonly memorial?: string;
  /** The background and the sound are asked by `key` (`<location>.<time>.<weather>`). */
  readonly scene: { readonly location: Location; readonly time: TimeOfDay; readonly weather: Weather; readonly key: string };
  readonly character?: {
    /** The character's content id. */
    readonly id: string;
    readonly playerId: string;
    readonly name: string;
    readonly portrait: { readonly seed: number; readonly appearance: Appearance };
    readonly art?: PlayerArt;
    readonly jersey?: number;
    /** Her affinity level and points (the home's recommendation, T18-03). */
    readonly level?: number;
    readonly points?: number;
    /** Her line on the home (T18-03, content/stage/home_lines.json): personality × time × stage. */
    readonly line?: string;
    /** The night before a game: the opponent's ace, by face inside her line (T22-03). */
    readonly rival?: RivalAce;
  };
  /** The club's cash ($M). */
  readonly cash: number;
  readonly notices: readonly StageNotice[];
  /** The decision card waiting (T21-06, docs/02 §17.6). */
  readonly decision?: DecisionCard;
  /** The event waiting on the stage (a reload, or one begun as the slot began). */
  readonly event?: EventView;
  /** The settings (docs/02 §14.1): romance 0 makes an outing a friends' one; MINIMAL hides the characters. */
  readonly settings: GameSettings;
  /**
   * The first hour's facts (T22-05, docs/02 §17.7) while its guide runs: the prologue seen, the first
   * talk, the first outing. Absent once the user's first game is played, or with 「案内を飛ばす」.
   */
  readonly firstHour?: { readonly opening: boolean; readonly talked: boolean; readonly outing: boolean; readonly met?: string };
  /** An action slot: whom the GM can take out, and where (docs/02 §11.9, T6-10). */
  readonly outing?: {
    readonly partners: readonly OutingPartner[];
    readonly spots: readonly { readonly id: string; readonly name: string; readonly desc?: string; readonly location: string }[];
  };
  /** An action slot: the intimate spots, who is there and who invites the GM (ADR-018, docs/02 §11.13). */
  readonly venues?: { readonly facility: readonly VenueView[]; readonly outside: readonly VenueView[] };
  /** The intimate spot's scene waiting for its choice (T13-02). */
  readonly venueScene?: VenueSceneView;
  /** The scene waiting locked on the stage (T15-03): it opens with answers to today's cards. */
  readonly lockedScene?: SceneLetterView;
  /** The press conference after the club's last game (T15-09), until it is held or skipped. */
  readonly press?: PressView;
  /** The promises kept now (T15-04): each goes without topics in an action slot. */
  readonly promises?: readonly PromiseView[];
}

/** The scene of a visit to an intimate spot (docs/02 §11.13): the lines, then one choice. */
export interface VenueSceneView {
  readonly venue: string;
  /** The spot's name (the scene's title). */
  readonly title: string;
  readonly location: string;
  readonly cast: EventView['cast'];
  readonly lines: readonly EventLine[];
  readonly choices: readonly { readonly id: string; readonly text: string; readonly decline?: true }[];
  /** Her content key and romaji names (the scene photos are filed by them, T13-03). */
  readonly character?: SceneCharacterView;
  /** The photo this visit shows, once chosen (`venue_visits.photo_hash`): the same after a reload. */
  readonly photo?: string;
  /** The photo of her last visit there (not shown twice in a row). */
  readonly lastPhoto?: string;
  /** The visit's key: the photo is chosen by its hash (docs/11 §12). */
  readonly visit: string;
}

/** A main character as the scene photos know her (T13-03). */
export interface SceneCharacterView {
  readonly key: string;
  readonly name: string;
  readonly firstName: string;
  readonly lastName: string;
}

/**
 * Who and where the scene photos are for (ADR-018, docs/11 §12, T13-03): the mains, and the spots
 * the save's fan-service setting shows (a photo of a spot above it is not shown).
 */
export interface SceneCatalog {
  readonly characters: readonly SceneCharacterView[];
  readonly venues: readonly { readonly id: string; readonly name: string; readonly tier: number; readonly location: string }[];
  /**
   * The highest study-photo tier the save shows (ADR-023, docs/11 §13, T17-02): 0 at fan service 0
   * or the 「最小」 display, else 1, 2 or 4. Absent in older callers (read as 0).
   */
  readonly studyCap?: number;
}

/** An intimate spot in this slot (docs/02 §11.13). */
export interface VenueView {
  readonly id: string;
  readonly name: string;
  /** Its fan-service level (2 swimwear, 3 towels). */
  readonly tier: number;
  readonly location: string;
  /** The recovery facility's level that opens it. */
  readonly facilityLevel?: number;
  /** Closed: the facility's level, or the save's fan-service setting. */
  readonly locked?: 'FACILITY' | 'FAN_SERVICE';
  /** The mains there today; `invites` = she asks the GM to come. */
  readonly present: readonly (EventView['cast'][string] & { readonly invites: boolean })[];
}

/** Someone the GM can take out (T6-10), on a picture card (T12-17). */
export interface OutingPartner extends MatchFace {
  readonly playerId: string;
  readonly name: string;
  readonly position: string;
  readonly level: number;
  /** Her affinity points (the home's recommendation, T18-03). */
  readonly points?: number;
  readonly unique: boolean;
  /** Going out with the GM (T7-17): the lovers' mark on her card. */
  readonly dating?: boolean;
  /** Why she cannot go today (her card dark): an injury. */
  readonly away?: 'INJURED';
}

/** The album and the recollection (T6-07, docs/02 §11.12), by character. */
export interface AlbumData {
  readonly characters: readonly {
    readonly id: string;
    readonly name: string;
    /** The pictures seen, in the order first seen. */
    readonly pictures: readonly { readonly hash: string; readonly variant: string; readonly kind: 'STAGE' | 'EVENT' | 'MEMORIAL'; readonly date: string }[];
    /** The events read (replayed in the recollection, without effects). */
    readonly events: readonly { readonly id: string; readonly date: string; readonly times: number; readonly title?: string }[];
  }[];
  /** The scene photos' characters and spots (T13-03; the photos themselves are in art.db). */
  readonly scenes?: SceneCatalog;
  /** The character book's part from the save (T21-01): the mains' base art, outfits and memorials. */
  readonly book?: readonly BookSaveEntry[];
}

/**
 * A main's pictures in the save for the character book (T21-01, docs/02 §17.5): the base art's
 * slots that have a picture, every outfit with or without one, and her memorials with or without.
 */
export interface BookSaveEntry {
  readonly key: string;
  readonly name: string;
  /** The base art's slots (variant '') that have a picture. */
  readonly base: readonly ('MAIN' | 'ICON' | 'CARD' | 'STAND')[];
  readonly outfits: readonly { readonly id: string; readonly name: string; readonly picture: boolean }[];
  /** Her memorials: with a picture, and the ones still without. */
  readonly memorials: { readonly filled: number; readonly empty: readonly string[] };
}

/** A character's picture as the picture components need it. */
interface CharacterPicture {
  readonly portrait?: { readonly seed: number; readonly appearance: Appearance };
  readonly art?: PlayerArt;
  readonly jersey?: number;
}

/** The characters (T6-08, docs/06 §4.14): the twenty-two unique ones (main fifteen first) and the user's generated players. */
/** The assistant GM's key: her FACE SHEET (`faceSheet:assistant`) and her pictures in art.db (T9-08). */
export const ASSISTANT_KEY = 'assistant';

export interface CharactersData {
  readonly userClub: ClubRef;
  readonly unique: readonly (CharacterPicture & {
    readonly id: string;
    readonly role: 'MAIN' | 'RIVAL';
    readonly nameJa: string;
    readonly nickname: string;
    /** Her club now (none if she has left the league). */
    readonly club?: ClubRef;
    readonly position: string;
    readonly age: number;
    readonly playerId?: string;
    readonly profile: {
      readonly birthday: string;
      readonly heightCm: number;
      readonly hometownJa: string;
      readonly region: string;
      readonly speaksFrench: boolean;
      readonly personalityJa: string;
      readonly hobbiesJa: readonly string[];
      readonly likesJa: readonly string[];
      readonly dislikesJa: readonly string[];
      readonly backgroundJa: string;
      readonly goalJa: string;
      readonly catchphraseJa: string;
      readonly storyJa: string;
      readonly looks: { readonly hairJa: string; readonly eyesJa: string; readonly skinJa?: string; readonly bodyJa?: string; readonly vibeJa: string };
      /** A rival's main character (her nickname). */
      readonly rivalOf?: string;
    };
    /** Her affinity level with the GM (1–5, T22-02), a main on the user's club. */
    readonly affinity?: number;
  })[];
  /** The mains among themselves (T22-02, content/character_relations.json). */
  readonly relations: readonly { readonly a: string; readonly b: string; readonly kind: 'FRIEND' | 'RIVAL' | 'CARE' | 'TEASE'; readonly note: string }[];
  readonly generated: readonly (CharacterPicture & {
    readonly playerId: string;
    readonly name: string;
    readonly position: string;
    readonly age: number;
    readonly region: string;
  })[];
}
