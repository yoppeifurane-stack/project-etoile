import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { lintContent, type ContentFile, type LintIssue } from '../src/index.ts';

const contentDir = new URL('../../../content/', import.meta.url).pathname;

/** The real content as `{ path, text }`, paths relative to content/ with `/`. */
function realFiles(): ContentFile[] {
  const out: ContentFile[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.json')) {
        out.push({
          path: relative(contentDir, p).split(sep).join('/'),
          text: readFileSync(p, 'utf8'),
        });
      }
    }
  };
  walk(contentDir);
  return out;
}

/** Real content with one file replaced (or added / removed when `text` is null). */
function withFile(
  path: string,
  edit: ((json: Record<string, unknown>) => unknown) | string | null,
): ContentFile[] {
  const files = realFiles().filter((f) => f.path !== path);
  if (edit === null) return files;
  if (typeof edit === 'string') return [...files, { path, text: edit }];
  const original = realFiles().find((f) => f.path === path);
  assert.ok(original, `no such file ${path}`);
  const json = JSON.parse(original.text) as Record<string, unknown>;
  return [...files, { path, text: JSON.stringify(edit(json) ?? json) }];
}

const errors = (issues: LintIssue[]) => issues.filter((i) => i.severity === 'error');
const show = (issues: LintIssue[]) =>
  issues.map((i) => `${i.file} ${i.where}: ${i.message}`).join('\n');

function expectError(issues: LintIssue[], file: string, where: string, message: RegExp): void {
  const hit = errors(issues).some(
    (i) => i.file === file && i.where === where && message.test(i.message),
  );
  assert.ok(hit, `expected ${file} ${where}: ${message}\ngot:\n${show(issues)}`);
}

describe('lintContent on the real content', () => {
  it('has no errors', () => {
    const issues = lintContent(realFiles());
    assert.deepEqual(errors(issues), [], show(issues));
  });

  it('every library item is used (the QB spy by the game plan, docs/03 §6.5.2)', () => {
    const warnings = lintContent(realFiles())
      .filter((i) => i.severity === 'warning')
      .map((i) => i.message);
    assert.deepEqual(warnings, []);
  });
});

describe('lintContent on broken content', () => {
  it('reports JSON syntax errors with the line', () => {
    const issues = lintContent(
      withFile('routes.json', '{\n  "version": "0.1.0",\n  "routes": [,]\n}'),
    );
    expectError(issues, 'routes.json', '(json)', /line 3/);
  });

  it('reports schema errors with the path inside the file', () => {
    const issues = lintContent(
      withFile('routes.json', (j) => {
        const routes = j.routes as Record<string, unknown>[];
        routes[0]!.depth = 'two';
        delete routes[1]!.readyTime;
      }),
    );
    expectError(issues, 'routes.json', 'routes[0].depth', /expected number/);
    expectError(issues, 'routes.json', 'routes[1].readyTime', /expected number/);
  });

  it('reports unknown keys (typos)', () => {
    const issues = lintContent(
      withFile('balance.json', (j) => {
        (j.zone as Record<string, unknown>).Z00 = 1;
      }),
    );
    expectError(issues, 'balance.json', 'zone', /Z00/);
  });

  it('reports a talk whose partner can never be cast (T6-19: the stage shows main characters only)', () => {
    const issues = lintContent(
      withFile('events/generic.json', (j) => {
        (j.events as { trigger: string }[])[0]!.trigger = 'TALK';
      }),
    );
    expectError(issues, 'events', 'generic_leader_01', /role A can never be cast/);
  });

  it('reports an asset place that is not a place of the game (docs/12 §2)', () => {
    const issues = lintContent(
      withFile('assets/vocabulary.json', (j) => {
        (j.bg as { locations: string[] }).locations.push('moon');
      }),
    );
    expectError(issues, 'assets/vocabulary.json', 'bg.locations', /moon is not a place/);
  });

  it('reports a reference to a route that does not exist', () => {
    const issues = lintContent(
      withFile('plays/offense/SG_MESH.json', (j) => {
        (j.routes as Record<string, { route: string }>).SL!.route = 'DRAGG';
      }),
    );
    expectError(issues, 'plays/offense/SG_MESH.json', 'routes.SL.route', /unknown route "DRAGG"/);
  });

  it('reports a file name that does not match the id', () => {
    const issues = lintContent(
      withFile('plays/offense/SG_MESH.json', (j) => {
        j.id = 'SG_MESH_2';
      }),
    );
    expectError(issues, 'plays/offense/SG_MESH.json', 'id', /file name/);
  });

  it('reports the same id in two files, also across offense and defense', () => {
    const mesh = realFiles().find((f) => f.path === 'plays/offense/SG_MESH.json')!;
    const dup = lintContent([
      ...realFiles(),
      { path: 'plays/offense/SG_MESH_COPY.json', text: mesh.text },
    ]);
    expectError(
      dup,
      'plays/offense/SG_MESH_COPY.json',
      'id',
      /also used by plays\/offense\/SG_MESH\.json/,
    );

    const asDefenseId = JSON.stringify({ ...JSON.parse(mesh.text), id: 'BASE43_C3' });
    const cross = lintContent([
      ...realFiles(),
      { path: 'plays/offense/BASE43_C3.json', text: asDefenseId },
    ]);
    expectError(
      cross,
      'plays/offense/BASE43_C3.json',
      'id',
      /also used by plays\/defense\/BASE43_C3\.json/,
    );
  });

  it('reports files in places that have no schema, and missing required files', () => {
    const stray = lintContent(withFile('formation/I_FORM.json', '{}'));
    expectError(stray, 'formation/I_FORM.json', '(file)', /no schema/);
    const missing = lintContent(withFile('rules.json', null));
    expectError(missing, 'rules.json', '(file)', /missing/);
  });

  it('skips the cross-file checks while a file fails its schema', () => {
    const issues = lintContent(
      withFile('formations/TRIPS.json', (j) => {
        j.qb = 'UNDER';
      }),
    );
    expectError(issues, 'formations/TRIPS.json', 'qb', /Invalid option/);
    // TRIPS plays would otherwise all report "unknown formation".
    assert.ok(!issues.some((i) => i.message.includes('unknown formation')), show(issues));
    assert.ok(issues.some((i) => i.severity === 'warning' && i.message.includes('skipped')));
  });
});

describe('main characters look like adults (T7-28)', () => {
  it('finds the words that make a description look young, not ordinary ones', async () => {
    const { youthfulWord } = await import('../src/lint.ts');
    assert.equal(youthfulWord('curvy petite figure'), 'petite');
    assert.equal(youthfulWord('a Teen idol look'), 'Teen');
    assert.equal(youthfulWord('a young-looking face'), 'young-looking');
    assert.equal(youthfulWord('long strawberry-blonde waves, a calm, warm big-sister smile'), undefined);
    assert.equal(youthfulWord('a glamorous showgirl dress'), undefined);
  });
});

describe('the old setting after the move to Paris (T14-09)', () => {
  it('finds the Las Vegas words in an event, a prompt and a place, whole words only', async () => {
    const { oldSettingWord, findOldSetting } = await import('../src/index.ts');
    assert.equal(oldSettingWord('ベガスの夜'), 'ベガス');
    assert.equal(oldSettingWord('a Casino floor'), 'Casino');
    assert.equal(oldSettingWord('the desert sky'), 'desert');
    assert.equal(oldSettingWord('a deserted street'), undefined);
    const ev = (id: string, text: string) => JSON.stringify({ id: 'x', events: [{ id, kind: 'DAILY', scenes: [{ text }] }] });
    const issues = findOldSetting([
      { path: 'events/x.json', text: ev('x_01', 'カジノの灯り') },
      { path: 'events/y.json', text: ev('bree_daily_10', 'ベガスの話') },
      { path: 'memorial_prompts.json', text: JSON.stringify({ BOWL: 'a parade on the Las Vegas Strip' }) },
      { path: 'collab/places.json', text: JSON.stringify({ places: [{ id: 'desert', prompt: 'the Seine at dusk' }] }) },
      { path: 'characters/bree.json', text: JSON.stringify({ hometownJa: '米ラスベガス' }) },
      { path: 'calendar.json', text: JSON.stringify({ climate: { clubs: { LVE: 'DESERT' } } }) },
      { path: 'vocab/core_a1.json', text: JSON.stringify({ notes: 'désert（砂漠）' }) },
    ]);
    assert.deepEqual(issues.map((i) => `${i.file} ${i.where}`), ['events/x.json events[0].scenes[0].text', 'memorial_prompts.json BOWL']);
  });

  it('the real content has only the allowed mentions (Bree\'s origin)', async () => {
    const { findOldSetting } = await import('../src/index.ts');
    assert.deepEqual(findOldSetting(realFiles()), []);
    assert.ok(findOldSetting(realFiles(), { files: [], events: [] }).length >= 6, 'Bree\'s origin is still there and only allowed');
  });
});

describe('the press conference (T15-09)', () => {
  it('one fitting answer, known slots, {player} only in player questions, French spacing, enough per result', async () => {
    const { checkPress } = await import('../src/index.ts');
    const a = (fr: string, right?: boolean) => ({ textFr: fr, textJa: 'x', ...(right ? { right: true } : {}) });
    const q = (id: string, when: 'WIN' | 'LOSS' | 'TIE' | 'ANY', fr: string, answers = [a('Oui.', true), a('Non.'), a('Peut-être.')], player?: boolean) => ({
      id, when, textFr: fr, textJa: 'x', answers, ...(player ? { player: true } : {}),
    });
    const ok = [q('a1', 'ANY', 'Un mot ?'), q('a2', 'ANY', 'Encore ?'), q('a3', 'ANY', 'Et {opp} ?'), q('p1', 'ANY', 'Et {player} ?', undefined, true)];
    assert.deepEqual(checkPress({ version: '1', popularity: [0, 1, 1, 2], questions: ok } as never), []);
    const bad = [
      ...ok,
      q('a1', 'WIN', 'Deux ?'),
      q('b1', 'WIN', 'Pourquoi?', [a('Oui.', true), a('Non.', true), a('Si.')]),
      q('b2', 'LOSS', 'Et {player} ? {coach}'),
      q('p2', 'TIE', 'Et elle ?', undefined, true),
    ];
    const msgs = checkPress({ version: '1', popularity: [0, 1, 1, 2], questions: bad } as never).map((i) => `${i.where}: ${i.message}`);
    assert.ok(msgs.some((m) => m.startsWith('a1: the id is used twice')), msgs.join('\n'));
    assert.ok(msgs.some((m) => m.startsWith('b1: 2 answers fit')));
    assert.ok(msgs.some((m) => m.startsWith('b1: French typography')));
    assert.ok(msgs.some((m) => m === 'b2: unknown slot {coach}'));
    assert.ok(msgs.some((m) => m.startsWith('b2: {player} in a question')));
    assert.ok(msgs.some((m) => m === 'p2: a player question names {player}'));
  });

  it('a question with no fitting answer is an error of the real lint', () => {
    const issues = lintContent(
      withFile('press.json', (j) => {
        const qs = j['questions'] as { answers: { right?: boolean }[] }[];
        delete qs[0]!.answers[0]!.right;
        return j;
      }),
    );
    assert.ok(errors(issues).some((i) => i.file === 'press.json' && /0 answers fit/.test(i.message)), show(issues));
  });
});
