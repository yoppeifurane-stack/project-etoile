/** T10-03: a wide table on a portrait screen hides its least needed columns; a row's every column for its sheet. */
import { describe, expect, it } from 'vitest';
import { fitTable, rowPairs } from './fit.ts';

const W: Record<string, number> = { '#': 30, 名前: 120, POS: 40, 年齢: 40, OVR: 40, スタイル: 100, 年俸: 80, 操作: 60 };

function table(headers: string[], buttonCol = -1) {
  const t = document.createElement('table');
  t.innerHTML = `<thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody><tr>${headers
    .map((h, i) => `<td>${i === buttonCol ? '<button>契約</button>' : `v-${h}`}</td>`)
    .join('')}</tr></tbody>`;
  document.body.append(t);
  // jsdom has no layout: the header row is as wide as its visible cells.
  const head = t.tHead!.rows[0]!;
  head.getBoundingClientRect = () =>
    ({ width: [...head.cells].filter((c) => !c.classList.contains('col-hidden')).reduce((s, c) => s + (W[c.textContent!.replace(/[▲▼]/g, '').trim()] ?? 50), 0) }) as DOMRect;
  return t;
}
const hidden = (t: HTMLTableElement) => [...t.tHead!.rows[0]!.cells].filter((c) => c.classList.contains('col-hidden')).map((c) => c.textContent);

describe('fitTable', () => {
  it('a table that fits is left as it is', () => {
    const t = table(['#', '名前', 'POS']);
    expect(fitTable(t, 400)).toEqual([]);
    expect(t.classList.contains('has-hidden')).toBe(false);
  });

  it('hides from the right, keeping the name, POS, OVR and the column with a button', () => {
    const t = table(['#', '名前', 'POS', '年齢', 'OVR ▲', 'スタイル', '年俸', '操作'], 7);
    fitTable(t, 340);
    expect(hidden(t)).toEqual(['スタイル', '年俸']);
    expect(t.classList.contains('has-hidden')).toBe(true);
    // Wider again: everything back.
    fitTable(t, 1000);
    expect(hidden(t)).toEqual([]);
  });

  it('still too wide: the kept words go too, never the first column, the name or a button', () => {
    const t = table(['#', '名前', 'POS', 'OVR', '操作'], 4);
    fitTable(t, 200);
    expect(hidden(t)).toEqual(['POS', 'OVR']);
  });

  it("a row's sheet: every header with its cell", () => {
    const t = table(['#', '名前', '年俸']);
    expect(rowPairs(t.tBodies[0]!.rows[0]!)).toEqual([
      { label: '#', value: 'v-#' },
      { label: '名前', value: 'v-名前' },
      { label: '年俸', value: 'v-年俸' },
    ]);
  });
});
