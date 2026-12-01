/**
 * Report output of the validation tools (docs/05 §2.1): Markdown and CSV tables, a self-contained
 * HTML page (no network), heat-map colours and a small SVG line chart. Written under `reports/`
 * (ignored by git) unless `--out` says otherwise.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** A Markdown table. */
export function mdTable(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  return [line(head), `|${head.map(() => '---').join('|')}|`, ...rows.map(line)].join('\n');
}

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

/** CSV text with a header line (RFC 4180 quoting). */
export function csvText(head: readonly string[], rows: readonly (readonly string[])[]): string {
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

export function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** A complete HTML page with light and dark styling. */
export function htmlPage(title: string, body: string): string {
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark;--fg:#1d2330;--muted:#5b6475;--line:#d5d9e0;--bg:#fff}
@media (prefers-color-scheme:dark){:root{--fg:#e6e8ee;--muted:#9aa3b2;--line:#3a4150;--bg:#151821}}
body{font:14px/1.5 system-ui,sans-serif;color:var(--fg);background:var(--bg);margin:24px}
h1{font-size:20px}h2{font-size:16px;margin-top:28px}p{color:var(--muted)}
table{border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{border:1px solid var(--line);padding:4px 8px;text-align:right}
th:first-child,td:first-child{text-align:left}
svg text{fill:var(--fg);font-size:12px}
</style></head><body><h1>${escapeHtml(title)}</h1>
${body}
</body></html>
`;
}

/**
 * Diverging heat-map colour for `diff` (blue below 0, orange above), saturated at ±`scale`.
 * The same colour for the same diff / scale ratio.
 */
export function heatColor(diff: number, scale: number): string {
  const t = Math.max(-1, Math.min(1, scale > 0 ? diff / scale : 0));
  const [r, g, b] = t >= 0 ? [230, 120, 40] : [50, 110, 210];
  const a = Math.abs(t);
  const mix = (c: number) =>
    Math.round(255 + (c - 255) * a * 0.85)
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

export interface LineChart {
  readonly xs: readonly number[];
  readonly series: readonly {
    readonly name: string;
    readonly ys: readonly number[];
    readonly err?: readonly number[];
  }[];
  /** Target ranges drawn as bars behind the series. */
  readonly bands?: readonly { readonly x: number; readonly min: number; readonly max: number }[];
  readonly xLabel: string;
  readonly yLabel: string;
}

/** A small SVG line chart with optional error bars and target bands. */
export function lineChartSvg(c: LineChart): string {
  const W = 640;
  const H = 360;
  const L = 56;
  const R = 16;
  const T = 16;
  const B = 44;
  const allY = [
    ...c.series.flatMap((s) =>
      s.ys.map((y, i) => [y - (s.err?.[i] ?? 0), y + (s.err?.[i] ?? 0)]).flat(),
    ),
    ...(c.bands ?? []).flatMap((b) => [b.min, b.max]),
  ].filter(Number.isFinite);
  const y0 = Math.floor(Math.min(...allY) / 10) * 10;
  const y1 = Math.ceil(Math.max(...allY) / 10) * 10 || y0 + 10;
  const x0 = Math.min(...c.xs);
  const x1 = Math.max(...c.xs) === x0 ? x0 + 1 : Math.max(...c.xs);
  const px = (x: number) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const py = (y: number) => H - B - ((y - y0) / (y1 - y0)) * (H - T - B);
  const parts: string[] = [];
  for (let y = y0; y <= y1; y += 10)
    parts.push(
      `<line x1="${L}" x2="${W - R}" y1="${py(y)}" y2="${py(y)}" stroke="currentColor" stroke-opacity="0.15"/>`,
      `<text x="${L - 8}" y="${py(y) + 4}" text-anchor="end">${y}</text>`,
    );
  for (const x of c.xs)
    parts.push(`<text x="${px(x)}" y="${H - B + 18}" text-anchor="middle">${x}</text>`);
  for (const b of c.bands ?? [])
    parts.push(
      `<rect x="${px(b.x) - 10}" y="${py(b.max)}" width="20" height="${Math.max(2, py(b.min) - py(b.max))}" fill="#2f9e6e" fill-opacity="0.3"/>`,
    );
  const colors = ['#3266d2', '#e07828', '#7a4fc9'];
  c.series.forEach((s, k) => {
    const color = colors[k % colors.length];
    const pts = c.xs.map((x, i) => `${px(x)},${py(s.ys[i]!)}`).join(' ');
    parts.push(`<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2"/>`);
    c.xs.forEach((x, i) => {
      const e = s.err?.[i];
      if (e)
        parts.push(
          `<line x1="${px(x)}" x2="${px(x)}" y1="${py(s.ys[i]! - e)}" y2="${py(s.ys[i]! + e)}" stroke="${color}"/>`,
        );
      parts.push(
        `<circle cx="${px(x)}" cy="${py(s.ys[i]!)}" r="4" fill="${color}"><title>${escapeHtml(s.name)} ${x}: ${s.ys[i]!.toFixed(1)}</title></circle>`,
      );
    });
  });
  parts.push(
    `<text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">${escapeHtml(c.xLabel)}</text>`,
    `<text x="14" y="${(T + H - B) / 2}" text-anchor="middle" transform="rotate(-90 14 ${(T + H - B) / 2})">${escapeHtml(c.yLabel)}</text>`,
  );
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" role="img">${parts.join('')}</svg>`;
}

/** Writes the files into `dir` (created when missing) and prints where they went. */
export function writeReports(dir: string, files: Readonly<Record<string, string>>): void {
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(dir, name), text);
    console.log(`wrote ${resolve(dir, name)}`);
  }
}
