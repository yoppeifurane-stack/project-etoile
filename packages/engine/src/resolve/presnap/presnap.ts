/**
 * Pre-snap: the defense's look (a disguise shows another coverage), the quarterback's coverage
 * read and blitz read, the hot route against a read blitz, and the audible. Pre-snap fouls come
 * first (penalty.ts). The play's `aiTags` are coach knowledge for the audible only; results are
 * still decided by the mechanisms of §6–7.
 * @see docs/03_football_engine.md §5.5
 */
import type { BalanceConfig, ContentPack, DefCall, OffPlay, OffSlot, Route } from '@etoile/content';
import { addAbilityLogits, collectModifiers, grantedOptions } from '../../abilities/apply.ts';
import { NO_ABILITIES, type ActiveModifier, type ModifierProvider } from '../../abilities/hooks.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import type { Rng } from '../../rng/index.ts';
import type { GameState } from '../../state/game-state.ts';
import { defenseSlots, lineup, offenseSlots } from '../../team/lineup.ts';
import { SLOT_POSITION, type PlayerId, type Slot, type TeamSnapshot } from '../../team/types.ts';
import { effOf, type RushSituation } from '../pass/rush.ts';

export interface PreSnapReadInput {
  readonly offenseTeam: TeamSnapshot;
  /** The defense, for its players' abilities at PRE_SNAP_READ (T2-04). */
  readonly defenseTeam?: TeamSnapshot;
  readonly play: OffPlay;
  readonly call: DefCall;
  readonly content: ContentPack;
  readonly state: GameState;
  readonly balance: BalanceConfig;
  readonly rng: Rng;
  readonly situation: RushSituation;
  /** The defense disguises its coverage (the coach AI decides, T1-18). */
  readonly disguised: boolean;
  /** The defensive coordinator's play-calling, 0–100 (coaches T1-17; default 50). */
  readonly defPlaycalling?: number;
  /** The plan's QB discretion (T1-17): LOW = no audibles, HIGH = one man earlier vs a loaded box. */
  readonly discretion?: 'LOW' | 'STANDARD' | 'HIGH';
  readonly abilities?: ModifierProvider;
  /** Extra active modifiers (tests; abilities come through `abilities`). */
  readonly mods?: readonly ActiveModifier[];
  readonly flog?: FactorLog;
}

export interface PreSnapRead {
  readonly disguised: boolean;
  /** The coverage the defense shows (its disguise when disguised). */
  readonly shown: string;
  /** The coverage the quarterback believes: actual if read right, else the shown one. */
  readonly perceived: string;
  readonly readCorrect: boolean;
  /** Against a blitz: whether it was read (null: no blitz called). */
  readonly blitzRead: boolean | null;
  readonly hotRoute: OffSlot | null;
  /** The play checked to (null: no audible). */
  readonly audible: string | null;
  /** The play that will run. */
  readonly play: OffPlay;
}

const SLOT_ORDER = Object.keys(SLOT_POSITION) as Slot[];

/** A route as the hot route: its sight adjust (the quick route it turns into) if it has one (T20-05). */
export function hotRouteOf(route: Route, routes: readonly Route[]): Route {
  return (route.sightAdjust && routes.find((x) => x.id === route.sightAdjust)) || route;
}

/**
 * The play with the hot route turned into its sight adjust (T20-05); the play itself when the
 * route has none. @see docs/03 §5.5 step 4
 */
export function sightAdjusted(play: OffPlay, hot: OffSlot, routes: readonly Route[]): OffPlay {
  const a = play.routes?.[hot];
  const route = a && routes.find((x) => x.id === a.route);
  if (!a || !route?.sightAdjust) return play;
  return { ...play, routes: { ...play.routes, [hot]: { ...a, route: route.sightAdjust } } };
}

/**
 * The hot route against a blitz: the route runner with the earliest ready time (after the sight
 * adjust, T20-05), skipping screens and stay-in checks (slot order on ties). @see docs/03 §5.5 step 4
 */
export function hotRouteFor(
  play: OffPlay,
  call: DefCall,
  routes: readonly Route[],
): OffSlot | null {
  if (!play.routes) return null;
  const blitz = call.blitz !== undefined;
  let best: { slot: OffSlot; ready: number } | null = null;
  for (const slot of SLOT_ORDER as OffSlot[]) {
    const a = play.routes[slot];
    if (!a || (a.blitzCheck && blitz)) continue;
    const r = routes.find((x) => x.id === a.route);
    if (!r || r.class === 'SCREEN') continue;
    const ready = hotRouteOf(r, routes).readyTime;
    if (!best || ready < best.ready) best = { slot, ready };
  }
  return best?.slot ?? null;
}

/** Blockers a run play shows (five linemen, inline tight ends, a fullback who does not carry). */
function shownBlockers(play: OffPlay, content: ContentPack): number {
  const f = content.formations.find((x) => x.id === play.formation)!;
  const v = f.variants[play.personnel]!;
  const te = Object.values(v).filter((a) => a === 'INLINE_L' || a === 'INLINE_R').length;
  const fb = v.FB !== undefined && play.run?.carrier !== 'FB' ? 1 : 0;
  return 5 + te + fb;
}

/**
 * The audible (§5.5 step 5), using coach knowledge only: a play tagged `badVs<coverage>` for the
 * perceived coverage, or a run into a box at least `presnap.audibleBoxMargin` bigger than its
 * blockers (front box + 1 with a single-high or zero look, when the strong safety is not in the
 * front's box already), checks to a play of the same formation and personnel — tagged for
 * that coverage (or `vsLoadedBox` against the box), else a quick pass. Null: it stays.
 */
export function audibleFor(
  play: OffPlay,
  call: DefCall,
  perceived: string,
  content: ContentPack,
  balance: BalanceConfig,
  /** Audible this many men earlier against a loaded box (plan QB discretion HIGH: 1). */
  earlier = 0,
): OffPlay | null {
  const front = content.fronts.find((f) => f.id === call.front)!;
  const look = content.coverages.find((c) => c.id === perceived)!;
  // The strong safety comes down with a single-high or zero look, unless the front already has
  // him in the box (the Bear, T7-06), as in runBox.
  const ssDown =
    (look.shell === 'SINGLE_HIGH' || look.shell === 'ZERO') &&
    front.slots.some((s) => s.slot === 'SS' && !s.inBox);
  const box = front.box + (ssDown ? 1 : 0);
  const badCoverage = play.aiTags.includes(`badVs${perceived.replace(/^C/, 'Cover')}`);
  const loadedBox =
    play.kind === 'RUN' &&
    box - shownBlockers(play, content) >= balance.presnap.audibleBoxMargin - earlier;
  if (!badCoverage && !loadedBox) return null;
  const want = loadedBox ? 'vsLoadedBox' : `vs${perceived.replace(/^C/, 'Cover')}`;
  const same = content.offPlays.filter(
    (p) =>
      p.id !== play.id &&
      p.formation === play.formation &&
      p.personnel === play.personnel &&
      !p.aiTags.includes(`badVs${perceived.replace(/^C/, 'Cover')}`) &&
      (!loadedBox || p.kind === 'PASS'),
  );
  return (
    same.find((p) => p.aiTags.includes(want)) ?? same.find((p) => p.family === 'QUICK') ?? null
  );
}

/**
 * The quarterback's pre-snap reads. Random draws: the coverage read, then the blitz read (only
 * against a blitz). @see docs/03 §5.5 steps 2–5
 */
export function readDefense(input: PreSnapReadInput): PreSnapRead {
  const { play, call, content, balance, rng } = input;
  const S = balance.presnap;
  const formation = content.formations.find((f) => f.id === play.formation)!;
  const offense = lineup(input.offenseTeam, offenseSlots(formation, play.personnel));
  const provider = input.abilities ?? NO_ABILITIES;
  // Both lineups take part (T2-04): the quarterback's read and the defenders' disguise.
  const front = content.fronts.find((f) => f.id === call.front);
  const defense = front && input.defenseTeam ? lineup(input.defenseTeam, defenseSlots(front)) : {};
  const lineupIds: Record<PlayerId, Slot> = Object.fromEntries(
    [...Object.entries(offense), ...Object.entries(defense)].map(([slot, p]) => [
      p!.id,
      slot as Slot,
    ]),
  );
  const energy = input.situation.energy;
  const mods = [
    ...collectModifiers(
      provider,
      {
        hook: 'PRE_SNAP_READ',
        state: input.state,
        lineup: lineupIds,
        ...(energy ? { energy } : {}),
      },
      rng,
    ),
    ...(input.mods ?? []),
  ];
  const ctx = { balance, rng, situation: input.situation, mods };
  const q = effOf(ctx, offense.QB!, 'QB', true);
  const coverage = content.coverages.find((c) => c.id === call.coverage)!;
  const shown = input.disguised ? coverage.disguiseAs : coverage.id;

  let p = Prob.logit('coverageRead', S.idBase)
    .add('coverageRead.awareness', S.idAwrK * (q('AWR') - 70))
    .add('coverageRead.reading', S.idRdpK * (q('RDP') - 70));
  if (input.disguised)
    p = p.add(
      'coverageRead.disguise',
      -(S.disguisePen + S.disguiseCoachK * ((input.defPlaycalling ?? 50) - 50)),
    );
  p = addAbilityLogits(p, mods, 'coverageRead', balance);
  if (input.flog) p.record(input.flog);
  // GRANT_OPTION CERTAIN_READ (QB_MAESTRO, T2-07): the coverage is read for sure (no draw).
  const readCorrect = grantedOptions(mods).includes('CERTAIN_READ') || rng.next() < p.value;
  const perceived = readCorrect ? coverage.id : shown;

  let blitzRead: boolean | null = null;
  if (call.blitz !== undefined) {
    let b = Prob.logit('blitzRead', S.blitzIdBase).add(
      'blitzRead.awareness',
      S.blitzIdK * (q('AWR') - 70),
    );
    b = addAbilityLogits(b, mods, 'blitzRead', balance);
    if (input.flog) b.record(input.flog);
    blitzRead = rng.next() < b.value;
  }

  const discretion = input.discretion ?? 'STANDARD';
  const mayAudible =
    discretion !== 'LOW' &&
    (q('AWR') >= S.audibleMinAwr || grantedOptions(mods).includes('AUDIBLE'));
  const checked = mayAudible
    ? audibleFor(play, call, perceived, content, balance, discretion === 'HIGH' ? 1 : 0)
    : null;
  const final = checked ?? play;
  const hotRoute =
    blitzRead && final.kind === 'PASS' ? hotRouteFor(final, call, content.routes) : null;
  return {
    disguised: input.disguised,
    shown,
    perceived,
    readCorrect,
    blitzRead,
    hotRoute,
    audible: checked?.id ?? null,
    play: final,
  };
}
