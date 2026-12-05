import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CoveragesFileSchema,
  DefCallSchema,
  FormationSchema,
  FrontsFileSchema,
  OffPlaySchema,
  RoutesFileSchema,
  RunConceptsFileSchema,
  checkContentRefs,
  findUnusedContent,
  type RefIssue,
  type ContentPack,
} from '../src/index.ts';
import {
  coveragesExample,
  defCallExample,
  frontsExample,
  insideZoneExample,
  routesExample,
  runConceptsExample,
  shotgunExample,
} from './fixtures.ts';

function quickSlant(): Record<string, unknown> {
  return {
    id: 'SG_SLANT',
    name: 'Slant',
    nameJa: 'スラント',
    formation: 'SHOTGUN',
    personnel: '11',
    kind: 'PASS',
    family: 'QUICK',
    drop: 'SG_QUICK',
    protection: 'FIVE',
    routes: {
      X: { route: 'SLANT' },
      SL: { route: 'SLANT' },
      Y: { route: 'GO' },
      Z: { route: 'SLANT' },
      RB: { route: 'BUBBLE' },
    },
    progression: ['X', 'Z', 'SL'],
    aiTags: [],
    baseWeight: 3,
  };
}

function pack(
  off: Record<string, unknown>[] = [quickSlant()],
  def: unknown[] = [defCallExample()],
): ContentPack {
  const cov = CoveragesFileSchema.parse(coveragesExample());
  const formations = [
    FormationSchema.parse(shotgunExample()),
    FormationSchema.parse({ ...shotgunExample(), id: 'I_FORM' }),
  ];
  return {
    formations,
    fronts: FrontsFileSchema.parse(frontsExample()).fronts,
    routes: RoutesFileSchema.parse(routesExample()).routes,
    roles: cov.roles,
    coverages: cov.coverages,
    runConcepts: RunConceptsFileSchema.parse(runConceptsExample()).concepts,
    offPlays: off.map((p) => OffPlaySchema.parse(p)),
    defCalls: def.map((d) => DefCallSchema.parse(d)),
  };
}

/** One line per issue: `file where: message`. */
const lines = (issues: RefIssue[]) => issues.map((i) => `${i.file} ${i.where}: ${i.message}`);
const refs = (p: ContentPack) => lines(checkContentRefs(p));

const iz = (): Record<string, unknown> => ({
  ...insideZoneExample(),
  formation: 'SHOTGUN',
  personnel: '11',
});

describe('checkContentRefs', () => {
  it('reports nothing for consistent content', () => {
    assert.deepEqual(refs(pack([quickSlant(), iz()])), []);
  });

  it('finds unknown formations, personnel, routes and slots', () => {
    const s = quickSlant();
    const routes = s.routes as Record<string, unknown>;
    const problems = refs(
      pack(
        [
          { ...s, id: 'A', formation: 'NOPE' },
          { ...s, id: 'B', personnel: '12' },
          { ...s, id: 'C', routes: { ...routes, X: { route: 'NOPE' } } },
          // SR is not in Shotgun Doubles 11 (SL is).
          {
            ...s,
            id: 'D',
            routes: { ...routes, SL: undefined, SR: { route: 'SLANT' } },
            progression: ['X'],
          },
        ].map((p) => JSON.parse(JSON.stringify(p)) as Record<string, unknown>),
      ),
    );
    assert.equal(problems.length, 4, problems.join('\n'));
    assert.match(problems[0]!, /^plays\/offense\/A\.json formation: unknown formation "NOPE"/);
    assert.match(problems[1]!, /^plays\/offense\/B\.json personnel: .*no 12 personnel/);
    assert.match(problems[2]!, /^plays\/offense\/C\.json routes\.X\.route: unknown route "NOPE"/);
    assert.match(problems[3]!, /^plays\/offense\/D\.json routes\.SR: SR is not in SHOTGUN/);
  });

  it('ties SCREEN to a screen route and DRAW to the DRAW concept', () => {
    const s = quickSlant();
    const noScreen = { ...(s.routes as object), RB: { route: 'SLANT' } };
    const problems = refs(
      pack([
        { ...s, id: 'A', family: 'SCREEN', routes: noScreen },
        { ...iz(), id: 'B', family: 'DRAW' },
      ]),
    );
    assert.equal(problems.length, 2, problems.join('\n'));
    assert.match(problems[0]!, /A\.json family: SCREEN family needs/);
    assert.match(problems[1]!, /B\.json run\.concept: the DRAW family and the DRAW concept/);
  });

  it('checks defensive calls against the front and the coverage', () => {
    const d = defCallExample();
    const a = d.assignments;
    const problems = refs(
      pack(
        [quickSlant()],
        [
          { ...d, id: 'A', front: 'NOPE' },
          // CF R replaced by a second HK R: coverage zones no longer match.
          { ...d, id: 'B', assignments: { ...a, OLB_R: { role: 'HK', side: 'R' } } },
          // 5 rushers is outside Cover 3's 4–4.
          { ...d, id: 'C', blitz: 'SAM', assignments: { ...a, OLB_R: { role: 'RUSH' } } },
          // Man defender in a zone coverage.
          {
            ...d,
            id: 'E',
            assignments: { ...a, OLB_R: { role: 'MAN', manTarget: { kind: 'TE' } } },
          },
        ],
      ),
    );
    const text = problems.join('\n');
    assert.match(text, /defense\/A\.json front: unknown front/);
    assert.match(text, /defense\/B\.json assignments: coverage C3 needs CF \(R\)/);
    assert.match(text, /defense\/B\.json assignments: extra roles HK:R only fit man coverages/);
    assert.match(text, /defense\/C\.json assignments: 5 rushers, C3 expects 4–4/);
    assert.match(text, /defense\/E\.json assignments\.OLB_R: C3 is a zone coverage, no MAN/);
  });

  it('lists unused library items as warnings', () => {
    // quickSlant uses SLANT, GO, BUBBLE; no run play, so IZ and COUNTER are unused.
    const unused = lines(findUnusedContent(pack([quickSlant()])));
    assert.ok(
      unused.includes('run_concepts.json concepts[0]: IZ is not used by any play'),
      unused.join('\n'),
    );
    assert.ok(unused.includes('run_concepts.json concepts[1]: COUNTER is not used by any play'));
    assert.ok(unused.includes('formations/I_FORM.json id: I_FORM is not used by any play'));
    assert.ok(
      unused.every((u) => !u.includes('SLANT') && !u.includes('BASE_43') && !u.includes(' C3 ')),
    );
    assert.ok(findUnusedContent(pack([quickSlant()])).every((i) => i.severity === 'warning'));
  });
  it('the QB spy is used by the game plan, not by a call: never listed as unused', () => {
    const base = pack([quickSlant()]);
    const spy = { ...base.roles[0]!, id: 'SPY', kind: 'SPY' as const, cells: [] };
    const odd = { ...spy, id: 'ODD' };
    const unused = lines(findUnusedContent({ ...base, roles: [...base.roles, spy, odd] }));
    assert.ok(unused.every((u) => !u.includes('SPY')), unused.join('\n'));
    assert.ok(unused.some((u) => u.includes('ODD is not used by any coverage or call')));
  });
});
