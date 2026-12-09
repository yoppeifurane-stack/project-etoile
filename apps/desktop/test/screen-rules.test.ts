/** T18-04: each screen rule finds its violation on a small sample page (docs/06 §3.3). */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { judgeRules, screenRules, type RuleFinding } from '../scripts/screen-rules.ts';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright') as typeof import('playwright');
const limits = { paren: 12, chars: 200 };
let browser: import('playwright').Browser;
let page: import('playwright').Page;
before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 390, height: 844 } });
});
after(async () => browser?.close());

const run = async (html: string): Promise<RuleFinding[]> => {
  await page.setContent(`<!doctype html><html><body>${html}</body></html>`);
  return page.evaluate(screenRules, limits);
};
const rules = (fs: readonly RuleFinding[]) => [...new Set(fs.map((f) => f.rule))].sort();

describe('the screen rules (T18-04)', () => {
  it('a clean screen has none', async () => {
    assert.deepEqual(await run('<p>今日のおすすめ</p><button class="ds-btn primary" data-primary data-feel="decide">会話</button><p>資金 $12.4M</p>'), []);
  });
  it('① two primary buttons on a screen; one in a sheet over it is its own', async () => {
    assert.deepEqual(rules(await run('<button data-primary data-feel>A</button><button data-primary data-feel>B</button>')), [1]);
    assert.deepEqual(await run('<button data-primary data-feel>A</button><div class="sheet"><button data-primary data-feel>B</button></div>'), []);
  });
  it('② a decimal, but not money or the analysis layer', async () => {
    assert.deepEqual(rules(await run('<p>体力 72.5</p>')), [2]);
    assert.deepEqual(await run('<p>年俸 $1.2M</p><div data-analysis><p>EPA 0.42</p></div>'), []);
  });
  it('③ a parenthesis explaining more than 12 characters', async () => {
    assert.deepEqual(rules(await run('<p>守備（相手のパスを止めるための並び方の決まり）</p>')), [3]);
    assert.deepEqual(await run('<p>守備（アウェイ）</p>'), []);
  });
  it('④ a main button not wired to the tap feel', async () => {
    const f = await run('<button class="ds-btn">決める</button><button class="ds-tile" data-feel="tap">会話</button>');
    assert.deepEqual(rules(f), [4]);
    assert.equal(f[0]!.text, '決める');
  });
  it("⑤ over 200 characters on a portrait screen; her lines don't count", async () => {
    const long = 'あ'.repeat(210);
    assert.deepEqual(rules(await run(`<p>${long}</p>`)), [5]);
    assert.deepEqual(await run(`<div class="ds-bubble"><p>${long}</p></div>`), []);
    assert.deepEqual(await run(`<div data-content><p>${long}</p></div><p data-dialogue>${long}</p>`), []);
    // With a sheet open, only the sheet's characters are read.
    assert.deepEqual(await run(`<p>${long}</p><div class="sheet"><p>短い</p></div>`), []);
  });
  it('hidden things are not seen', async () => {
    assert.deepEqual(await run('<div hidden><p>72.5</p></div><div style="display:none"><button data-primary>A</button><button data-primary>B</button></div>'), []);
  });
  it('the verdict: a reworked screen fails, another is listed, an allowed one passes', () => {
    const found: RuleFinding[] = [{ rule: 2, where: 'p', text: '72.5' }];
    const cfg = { limits, reworked: ['stage'], allow: [{ screen: 'roster', rule: 2 as const, match: '72', reason: 'test' }] };
    const r = judgeRules(
      [
        { view: 'iphone-se', screen: 'stage', found },
        { view: 'iphone-se', screen: 'matches', found },
        { view: 'iphone-se', screen: 'roster', found },
      ],
      cfg,
    );
    assert.equal(r.failures.length, 1);
    assert.match(r.failures[0]!, /stage: rule 2/);
    assert.ok(r.report.some((l) => l.includes('| matches |') && l.includes('直し残し')));
    assert.ok(r.report.some((l) => l.includes('| roster |') && l.includes('許可（test）')));
  });
  it('a reworked `a/*` takes the screens under a/ (T21-08)', () => {
    const found: RuleFinding[] = [{ rule: 2, where: 'p', text: '72.5' }];
    const r = judgeRules(
      [
        { view: 'iphone-se', screen: 'ROSTER/player/能力', found },
        { view: 'iphone-se', screen: 'ROSTER/一覧', found },
      ],
      { limits, reworked: ['ROSTER/player/*'], allow: [] },
    );
    assert.equal(r.failures.length, 1);
    assert.match(r.failures[0]!, /ROSTER\/player\/能力/);
  });
  it('`*` takes every screen (T22-08); an allowed finding still passes', () => {
    const found: RuleFinding[] = [{ rule: 5, where: 'screen', text: '250字' }];
    const r = judgeRules(
      [
        { view: 'iphone-se', screen: 'MATCHES', found },
        { view: 'iphone-se', screen: 'help/glossary', found },
      ],
      { limits, reworked: ['*'], allow: [{ screen: 'help/glossary', rule: 5, reason: 'reading' }] },
    );
    assert.deepEqual(r.failures.map((f) => f.split(':')[0]), ['iphone-se MATCHES']);
    assert.ok(r.report.some((l) => l.includes('全画面')));
  });
  it('⑤ names where the characters are', async () => {
    const f = await run(`<ul>${'<li class="row">あいうえおかきくけこ</li>'.repeat(25)}</ul><h2>見出し</h2>`);
    const five = f.find((x) => x.rule === 5);
    assert.ok(five);
    assert.match(five.text, /^253字 li\.row 250・h2 3$/);
  });
});
