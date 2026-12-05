/**
 * Fitting a portrait screen's width without scrolling (ADR-015, T10-03): a table too wide hides
 * its least needed columns, from the right (the names, POS, OVR, the rank and any column with a
 * button stay), and a tap on a row shows every column in a sheet; a wide figure (`.fit-width`) is
 * shrunk to the width; a text box grows to its text instead of scrolling.
 * @see docs/06_ui_ux.md §9
 */

/** Headers that stay (a short list of what is needed to tell a row and act on it). */
const KEEP = /^(#|No\.?|背番号|名前|氏名|選手|POS|ポジション|OVR|ランク|チーム|順位|勝|敗|分|勝率|週|日付|相手|結果|語|単語|意味|項目|金額|操作|状態)$/;

const cellsOf = (row: HTMLTableRowElement) => [...row.cells];

/** Whether a column holds something to press or fill in (it must stay visible). */
function interactive(table: HTMLTableElement, col: number): boolean {
  for (const row of table.tBodies[0]?.rows ?? []) {
    const c = row.cells[col];
    if (c?.querySelector('button, select, input, a, textarea')) return true;
  }
  return false;
}

function hideColumn(table: HTMLTableElement, col: number, hide: boolean) {
  for (const row of table.rows) row.cells[col]?.classList.toggle('col-hidden', hide);
}

/** Hides columns of `table` until it fits `width`; returns the columns hidden. */
export function fitTable(table: HTMLTableElement, width: number): number[] {
  const head = table.tHead?.rows[0] ?? table.rows[0];
  if (!head) return [];
  const n = head.cells.length;
  for (let c = 0; c < n; c++) hideColumn(table, c, false);
  table.classList.remove('has-hidden');
  // A table with joined cells is left as it is.
  if ([...table.rows].some((r) => cellsOf(r).some((c) => c.colSpan > 1))) return [];
  // The header row's width (a table split over pages has a box as wide as all of them).
  const wide = () => head.getBoundingClientRect().width;
  if (wide() <= width + 1) return [];
  const keep = new Set<number>();
  cellsOf(head).forEach((c, i) => {
    const label = (c.textContent ?? '').replace(/[▲▼△▽↑↓]/g, '').trim();
    if (KEEP.test(label) || interactive(table, i)) keep.add(i);
  });
  const hidden: number[] = [];
  for (let c = n - 1; c >= 0 && wide() > width + 1; c--) {
    if (keep.has(c)) continue;
    hideColumn(table, c, true);
    hidden.push(c);
  }
  // Still too wide: the kept columns that are only words go too, from the right (never the first or one to press).
  const NAME = /^(名前|氏名|選手|語|単語|チーム|項目)$/;
  for (let c = n - 1; c > 0 && wide() > width + 1; c--) {
    if (hidden.includes(c) || interactive(table, c) || NAME.test((head.cells[c]?.textContent ?? '').trim())) continue;
    hideColumn(table, c, true);
    hidden.push(c);
  }
  if (hidden.length) table.classList.add('has-hidden');
  return hidden;
}

/** A text box as tall as its text (it does not scroll). */
export function growTextarea(t: HTMLTextAreaElement) {
  t.style.overflow = 'hidden';
  t.style.height = 'auto';
  t.style.height = `${t.scrollHeight + 2}px`;
}

/**
 * A figure shrunk to the width (CSS zoom keeps it in the flow). The zoom is also `--fit-zoom`, so a
 * tap target inside can stay 44 px on the screen (T10-10).
 */
export function fitWide(e: HTMLElement, width: number) {
  e.style.zoom = '';
  e.style.removeProperty('--fit-zoom');
  const w = e.scrollWidth;
  if (w > width + 1) {
    const z = Math.max(0.4, width / w);
    e.style.zoom = String(z);
    e.style.setProperty('--fit-zoom', String(z));
  }
}

/** Everything under `root` made to fit `width`. */
export function fitAll(root: HTMLElement, width: number) {
  for (const t of root.querySelectorAll('table')) fitTable(t, width);
  for (const e of root.querySelectorAll<HTMLElement>('.fit-width')) fitWide(e, width);
  for (const t of root.querySelectorAll('textarea')) growTextarea(t);
}

/** The header and the cell of every column of a row (the sheet of a row with hidden columns). */
export function rowPairs(row: HTMLTableRowElement): { label: string; value: string }[] {
  const table = row.closest('table');
  const head = table?.tHead?.rows[0];
  if (!head) return [];
  return cellsOf(row)
    .map((c, i) => ({ label: (head.cells[i]?.textContent ?? '').trim(), value: (c.textContent ?? '').trim() }))
    .filter((x) => x.label || x.value);
}
