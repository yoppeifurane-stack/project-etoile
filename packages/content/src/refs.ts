/**
 * Cross-file checks that a single schema cannot do (missing ids, slots that are not in the
 * formation, defensive calls that do not match their front and coverage).
 * Pure: takes already-parsed content, returns human-readable problems (empty = OK).
 * tools/content-lint (T0-07) loads the files and reports these.
 * @see docs/08_data_model.md §12, docs/03_football_engine.md §6.2.1, §6.5.2, §16
 */
import type { Coverage, RoleTemplate } from './schemas/coverage.ts';
import type { Formation } from './schemas/formation.ts';
import type { Front } from './schemas/front.ts';
import type { DefCall, OffPlay } from './schemas/play.ts';
import type { Route } from './schemas/route.ts';
import type { RunConcept } from './schemas/run-concept.ts';
import { ROLE_MAN, ROLE_RUSH } from './schemas/coverage.ts';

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

const byId = <T extends { id: string }>(items: readonly T[]) =>
  new Map(items.map((i) => [i.id, i]));

/** Sorted multiset key of zone assignments, e.g. `D3:L,D3M:M`. */
const zoneKey = (zones: readonly { role: string; side?: string | undefined }[]) =>
  zones
    .map((z) => `${z.role}:${z.side ?? '-'}`)
    .sort()
    .join(',');

function checkOffPlay(p: OffPlay, maps: Maps, out: string[]): void {
  const at = `plays/offense/${p.id}`;
  const formation = maps.formations.get(p.formation);
  if (!formation) {
    out.push(`${at}: unknown formation "${p.formation}"`);
    return;
  }
  const variant = formation.variants[p.personnel];
  if (!variant) {
    out.push(`${at}: formation ${formation.id} has no ${p.personnel} personnel`);
    return;
  }
  for (const [slot, r] of Object.entries(p.routes ?? {})) {
    if (!(slot in variant)) out.push(`${at}: ${slot} is not in ${formation.id} (${p.personnel})`);
    if (!maps.routes.has(r.route)) out.push(`${at}: unknown route "${r.route}" for ${slot}`);
  }
  if (p.family === 'SCREEN') {
    const hasScreen = Object.values(p.routes ?? {}).some(
      (r) => maps.routes.get(r.route)?.class === 'SCREEN',
    );
    if (!hasScreen) out.push(`${at}: SCREEN family needs a SCREEN-class route`);
  }
  if (p.run) {
    if (!maps.runConcepts.has(p.run.concept))
      out.push(`${at}: unknown run concept "${p.run.concept}"`);
    if (!(p.run.carrier in variant))
      out.push(`${at}: carrier ${p.run.carrier} is not in the formation`);
    if ((p.family === 'DRAW') !== (p.run.concept === 'DRAW')) {
      out.push(`${at}: the DRAW family and the DRAW concept go together`);
    }
  }
}

function checkDefCall(d: DefCall, maps: Maps, out: string[]): void {
  const at = `plays/defense/${d.id}`;
  const front = maps.fronts.get(d.front);
  const coverage = maps.coverages.get(d.coverage);
  if (!front) out.push(`${at}: unknown front "${d.front}"`);
  if (!coverage) out.push(`${at}: unknown coverage "${d.coverage}"`);
  if (!front || !coverage) return;

  const assigned = Object.keys(d.assignments).sort().join(',');
  const slots = front.slots
    .map((s) => s.slot)
    .sort()
    .join(',');
  if (assigned !== slots)
    out.push(`${at}: assignments ${assigned} do not match ${front.id} slots ${slots}`);

  const entries = Object.values(d.assignments);
  for (const a of entries) {
    if (!maps.roles.has(a.role)) out.push(`${at}: unknown role "${a.role}"`);
  }
  const isZone = (role: string) => {
    const kind = maps.roles.get(role)?.kind;
    return kind === 'DEEP_ZONE' || kind === 'UNDER_ZONE';
  };

  // Zone roles: exactly the coverage's zones. Man-under coverages may add a robber / spy.
  const zones = entries.filter((a) => isZone(a.role));
  const extras = [...zones];
  for (const want of coverage.zones) {
    const i = extras.findIndex((z) => z.role === want.role && z.side === want.side);
    if (i < 0) out.push(`${at}: coverage ${coverage.id} needs ${want.role} (${want.side})`);
    else extras.splice(i, 1);
  }
  const spies = entries.filter((a) => maps.roles.get(a.role)?.kind === 'SPY');
  if (coverage.under === 'ZONE' && extras.length + spies.length > 0) {
    out.push(`${at}: extra roles ${zoneKey([...extras, ...spies])} only fit man coverages`);
  }

  const rushers = entries.filter((a) => a.role === ROLE_RUSH).length;
  const { min, max } = coverage.typicalRush;
  if (rushers < min || rushers > max) {
    out.push(`${at}: ${rushers} rushers, ${coverage.id} expects ${min}–${max}`);
  }
  const man = entries.filter((a) => a.role === ROLE_MAN).length;
  if (coverage.under === 'ZONE' && man > 0)
    out.push(`${at}: ${coverage.id} is a zone coverage, no MAN`);
  if (coverage.under === 'MAN' && man === 0) out.push(`${at}: ${coverage.id} needs MAN defenders`);
}

interface Maps {
  formations: Map<string, Formation>;
  routes: Map<string, Route>;
  roles: Map<string, RoleTemplate>;
  coverages: Map<string, Coverage>;
  fronts: Map<string, Front>;
  runConcepts: Map<string, RunConcept>;
}

/**
 * Returns every cross-file problem in the pack (empty array = consistent).
 * @see docs/08 §12
 */
export function checkContentRefs(pack: ContentPack): string[] {
  const maps: Maps = {
    formations: byId(pack.formations),
    routes: byId(pack.routes),
    roles: byId(pack.roles),
    coverages: byId(pack.coverages),
    fronts: byId(pack.fronts),
    runConcepts: byId(pack.runConcepts),
  };
  const out: string[] = [];
  for (const [kind, items] of [
    ['plays/offense', pack.offPlays],
    ['plays/defense', pack.defCalls],
  ] as const) {
    const seen = new Set<string>();
    for (const i of items) {
      if (seen.has(i.id)) out.push(`${kind}: duplicate id "${i.id}"`);
      seen.add(i.id);
    }
  }
  for (const p of pack.offPlays) checkOffPlay(p, maps, out);
  for (const d of pack.defCalls) checkDefCall(d, maps, out);
  return out;
}
