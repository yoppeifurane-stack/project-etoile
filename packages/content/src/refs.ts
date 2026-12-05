/**
 * Cross-file checks that a single schema cannot do (missing ids, slots that are not in the
 * formation, defensive calls that do not match their front and coverage), and the list of
 * library items nothing uses. Pure: takes parsed content, returns issues (empty = OK).
 * File paths assume `<id>.json` file names, which lintContent enforces.
 * @see docs/08_data_model.md §12, docs/03_football_engine.md §6.2.1, §6.5.2, §16
 */
import type { Coverage, RoleTemplate } from './schemas/coverage.ts';
import type { Formation } from './schemas/formation.ts';
import type { Front } from './schemas/front.ts';
import type { DefCall, OffPlay } from './schemas/play.ts';
import type { Route } from './schemas/route.ts';
import type { RunConcept } from './schemas/run-concept.ts';
import { ROLE_MAN, ROLE_RUSH, ROLE_SPY } from './schemas/coverage.ts';

export interface ContentPack {
  formations: readonly Formation[];
  fronts: readonly Front[];
  routes: readonly Route[];
  roles: readonly RoleTemplate[];
  coverages: readonly Coverage[];
  runConcepts: readonly RunConcept[];
  offPlays: readonly OffPlay[];
  defCalls: readonly DefCall[];
}

/** One problem: which file (relative to content/), where inside it, and why. */
export interface RefIssue {
  severity: 'error' | 'warning';
  file: string;
  /** Path inside the file, e.g. `routes.SL.route`. */
  where: string;
  message: string;
}

const byId = <T extends { id: string }>(items: readonly T[]) =>
  new Map(items.map((i) => [i.id, i]));

/** Sorted multiset key of zone assignments, e.g. `D3:L,D3M:M`. */
const zoneKey = (zones: readonly { role: string; side?: string | undefined }[]) =>
  zones
    .map((z) => `${z.role}:${z.side ?? '-'}`)
    .sort()
    .join(',');

interface Maps {
  formations: Map<string, Formation>;
  routes: Map<string, Route>;
  roles: Map<string, RoleTemplate>;
  coverages: Map<string, Coverage>;
  fronts: Map<string, Front>;
  runConcepts: Map<string, RunConcept>;
}

type Report = (where: string, message: string) => void;

function checkOffPlay(p: OffPlay, maps: Maps, err: Report): void {
  const formation = maps.formations.get(p.formation);
  if (!formation) {
    err('formation', `unknown formation "${p.formation}"`);
    return;
  }
  const variant = formation.variants[p.personnel];
  if (!variant) {
    err('personnel', `formation ${formation.id} has no ${p.personnel} personnel`);
    return;
  }
  for (const [slot, r] of Object.entries(p.routes ?? {})) {
    if (!(slot in variant))
      err(`routes.${slot}`, `${slot} is not in ${formation.id} (${p.personnel})`);
    if (!maps.routes.has(r.route)) err(`routes.${slot}.route`, `unknown route "${r.route}"`);
  }
  if (p.family === 'SCREEN') {
    const hasScreen = Object.values(p.routes ?? {}).some(
      (r) => maps.routes.get(r.route)?.class === 'SCREEN',
    );
    if (!hasScreen) err('family', 'SCREEN family needs a SCREEN-class route');
  }
  if (p.run) {
    if (!maps.runConcepts.has(p.run.concept))
      err('run.concept', `unknown run concept "${p.run.concept}"`);
    if (!(p.run.carrier in variant)) err('run.carrier', `${p.run.carrier} is not in the formation`);
    if ((p.family === 'DRAW') !== (p.run.concept === 'DRAW')) {
      err('run.concept', 'the DRAW family and the DRAW concept go together');
    }
  }
}

function checkDefCall(d: DefCall, maps: Maps, err: Report): void {
  const front = maps.fronts.get(d.front);
  const coverage = maps.coverages.get(d.coverage);
  if (!front) err('front', `unknown front "${d.front}"`);
  if (!coverage) err('coverage', `unknown coverage "${d.coverage}"`);
  if (!front || !coverage) return;

  const assigned = Object.keys(d.assignments).sort().join(',');
  const slots = front.slots
    .map((s) => s.slot)
    .sort()
    .join(',');
  if (assigned !== slots)
    err('assignments', `slots ${assigned} do not match ${front.id} (${slots})`);

  const entries = Object.entries(d.assignments);
  for (const [slot, a] of entries) {
    if (!maps.roles.has(a.role)) err(`assignments.${slot}.role`, `unknown role "${a.role}"`);
  }
  const roles = entries.map(([, a]) => a);
  const isZone = (role: string) => {
    const kind = maps.roles.get(role)?.kind;
    return kind === 'DEEP_ZONE' || kind === 'UNDER_ZONE';
  };

  // Zone roles: exactly the coverage's zones. Man-under coverages may add a robber / spy.
  const extras = roles.filter((a) => isZone(a.role));
  for (const want of coverage.zones) {
    const i = extras.findIndex((z) => z.role === want.role && z.side === want.side);
    if (i < 0) err('assignments', `coverage ${coverage.id} needs ${want.role} (${want.side})`);
    else extras.splice(i, 1);
  }
  const spies = roles.filter((a) => maps.roles.get(a.role)?.kind === 'SPY');
  if (coverage.under === 'ZONE' && extras.length + spies.length > 0) {
    err('assignments', `extra roles ${zoneKey([...extras, ...spies])} only fit man coverages`);
  }

  const rushers = roles.filter((a) => a.role === ROLE_RUSH).length;
  const { min, max } = coverage.typicalRush;
  if (rushers < min || rushers > max) {
    err('assignments', `${rushers} rushers, ${coverage.id} expects ${min}–${max}`);
  }
  for (const [slot, a] of entries) {
    if (coverage.under === 'ZONE' && a.role === ROLE_MAN) {
      err(`assignments.${slot}`, `${coverage.id} is a zone coverage, no MAN`);
    }
  }
  if (coverage.under === 'MAN' && !roles.some((a) => a.role === ROLE_MAN)) {
    err('assignments', `${coverage.id} needs MAN defenders`);
  }
}

function maps(pack: ContentPack): Maps {
  return {
    formations: byId(pack.formations),
    routes: byId(pack.routes),
    roles: byId(pack.roles),
    coverages: byId(pack.coverages),
    fronts: byId(pack.fronts),
    runConcepts: byId(pack.runConcepts),
  };
}

/**
 * Every cross-file error in the pack (empty array = consistent).
 * Duplicate ids across files are checked by lintContent, which knows the file paths.
 * @see docs/08 §12
 */
export function checkContentRefs(pack: ContentPack): RefIssue[] {
  const m = maps(pack);
  const out: RefIssue[] = [];
  const reporter =
    (file: string): Report =>
    (where, message) =>
      out.push({ severity: 'error', file, where, message });
  for (const p of pack.offPlays) checkOffPlay(p, m, reporter(`plays/offense/${p.id}.json`));
  for (const d of pack.defCalls) checkDefCall(d, m, reporter(`plays/defense/${d.id}.json`));
  return out;
}

/**
 * Library items that no play, call or coverage uses (warnings; the reserved MAN / RUSH roles
 * are never reported).
 * @see docs/08 §12
 */
export function findUnusedContent(pack: ContentPack): RefIssue[] {
  const used = {
    formations: new Set(pack.offPlays.map((p) => p.formation)),
    routes: new Set(
      pack.offPlays.flatMap((p) => Object.values(p.routes ?? {}).map((r) => r.route)),
    ),
    concepts: new Set(pack.offPlays.flatMap((p) => (p.run ? [p.run.concept] : []))),
    fronts: new Set(pack.defCalls.map((d) => d.front)),
    coverages: new Set(pack.defCalls.map((d) => d.coverage)),
    roles: new Set([
      ROLE_MAN,
      ROLE_RUSH,
      ROLE_SPY,
      ...pack.coverages.flatMap((c) => c.zones.map((z) => z.role)),
      ...pack.defCalls.flatMap((d) => Object.values(d.assignments).map((a) => a.role)),
    ]),
  };
  const out: RefIssue[] = [];
  const warn = (file: string, where: string, id: string, by: string) =>
    out.push({ severity: 'warning', file, where, message: `${id} is not used by any ${by}` });

  for (const f of pack.formations) {
    if (!used.formations.has(f.id)) warn(`formations/${f.id}.json`, 'id', f.id, 'play');
  }
  const list = <T extends { id: string }>(
    items: readonly T[],
    set: Set<string>,
    file: string,
    key: string,
    by: string,
  ) =>
    items.forEach((item, i) => {
      if (!set.has(item.id)) warn(file, `${key}[${i}]`, item.id, by);
    });
  list(pack.routes, used.routes, 'routes.json', 'routes', 'play');
  list(pack.runConcepts, used.concepts, 'run_concepts.json', 'concepts', 'play');
  list(pack.fronts, used.fronts, 'fronts.json', 'fronts', 'defensive call');
  list(pack.coverages, used.coverages, 'coverages.json', 'coverages', 'defensive call');
  list(pack.roles, used.roles, 'coverages.json', 'roles', 'coverage or call');
  return out;
}
