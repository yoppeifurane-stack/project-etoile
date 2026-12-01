/**
 * Shared report helpers of the validation tools (T1-23).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { csvText, escapeHtml, heatColor, lineChartSvg, mdTable } from '../lib/report.ts';
import { scaledBalance, balanceNumber } from '../lib/balance-path.ts';
import { loadContent } from '../../packages/content/src/index.ts';
import { readContentDir } from '../lib/content-files.ts';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const { balance } = loadContent(readContentDir(join(root, 'content')));

describe('report helpers', () => {
  it('markdown tables and CSV (quoted when needed)', () => {
    assert.equal(mdTable(['a', 'b'], [['1', '2']]), '| a | b |\n|---|---|\n| 1 | 2 |');
    assert.equal(csvText(['k', 'v'], [['x,y', 'say "hi"']]), 'k,v\n"x,y","say ""hi"""\n');
  });

  it('HTML escaping, heat colours and the line chart', () => {
    assert.equal(escapeHtml('<a & "b">'), '&lt;a &amp; &quot;b&quot;&gt;');
    assert.match(heatColor(1, 1), /^#/);
    assert.notEqual(heatColor(1, 1), heatColor(-1, 1));
    assert.equal(heatColor(0, 1), heatColor(0, 2));
    const svg = lineChartSvg({
      xs: [0, 5, 10],
      series: [{ name: 'measured', ys: [50, 60, 70] }],
      bands: [{ x: 5, min: 55, max: 65 }],
      xLabel: 'diff',
      yLabel: 'win %',
    });
    assert.match(svg, /^<svg/);
    assert.match(svg, /<polyline/);
  });
});

describe('balance keys (pnpm sensitivity)', () => {
  it('reads and scales a numeric key without touching the original', () => {
    const before = balanceNumber(balance, 'fg.center');
    const b = scaledBalance(balance, 'fg.center', 1.1);
    assert.ok(Math.abs(balanceNumber(b, 'fg.center') - before * 1.1) < 1e-9);
    assert.equal(balanceNumber(balance, 'fg.center'), before);
  });

  it('array indexes work; unknown or non-numeric keys are refused', () => {
    assert.equal(typeof balanceNumber(balance, 'injury.severity.0.share'), 'number');
    assert.throws(() => balanceNumber(balance, 'fg.nope'), /not a number/);
    assert.throws(() => balanceNumber(balance, 'fg'), /not a number/);
  });
});
