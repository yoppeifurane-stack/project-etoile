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

const iz = (): Record<string, unknown> => ({
  ...insideZoneExample(),
  formation: 'SHOTGUN',
  personnel: '11',
});

describe('checkContentRefs', () => {
  it('reports nothing for consistent content', () => {
    assert.deepEqual(checkContentRefs(pack([quickSlant(), iz()])), []);
  });

  it('finds unknown formations, personnel, routes and slots', () => {
    const s = quickSlant();
    const routes = s.routes as Record<string, unknown>;
    const problems = checkContentRefs(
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
    assert.match(problems[0]!, /plays\/offense\/A: unknown formation/);
    assert.match(problems[1]!, /B: .*no 12 personnel/);
    assert.match(problems[2]!, /C: unknown route "NOPE"/);
    assert.match(problems[3]!, /D: SR is not in SHOTGUN/);
  });

  it('ties SCREEN to a screen route and DRAW to the DRAW concept', () => {
    const s = quickSlant();
    const noScreen = { ...(s.routes as object), RB: { route: 'SLANT' } };
    const problems = checkContentRefs(
      pack([
        { ...s, id: 'A', family: 'SCREEN', routes: noScreen },
        { ...iz(), id: 'B', family: 'DRAW' },
      ]),
    );
    assert.equal(problems.length, 2, problems.join('\n'));
    assert.match(problems[0]!, /A: SCREEN family needs/);
    assert.match(problems[1]!, /B: the DRAW family and the DRAW concept/);
  });

  it('checks defensive calls against the front and the coverage', () => {
    const d = defCallExample();
    const a = d.assignments;
    const problems = checkContentRefs(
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
    assert.match(text, /defense\/A: unknown front/);
    assert.match(text, /defense\/B: coverage C3 needs CF \(R\)/);
    assert.match(text, /defense\/B: extra roles HK:R only fit man coverages/);
    assert.match(text, /defense\/C: 5 rushers, C3 expects 4–4/);
    assert.match(text, /defense\/E: C3 is a zone coverage, no MAN/);
  });

  it('reports duplicate play ids', () => {
    const problems = checkContentRefs(pack([quickSlant(), quickSlant()]));
    assert.deepEqual(problems, ['plays/offense: duplicate id "SG_SLANT"']);
  });
});
