import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = join(__dirname, '..');
const pub = join(__dirname, '../../public');

describe('the design rules (T12-12, docs/06 「デザインの決まり」)', () => {
  it('bundles its fonts: every face is a local file, with its licence (no network, rule 8)', () => {
    const css = readFileSync(join(src, 'fonts.css'), 'utf8');
    const urls = [...css.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]!);
    expect(urls.length).toBeGreaterThan(10);
    for (const u of urls) {
      expect(u.startsWith('/fonts/')).toBe(true);
      expect(existsSync(join(pub, u))).toBe(true);
    }
    for (const w of [500, 700, 800]) expect(css).toContain(`font-family: 'M PLUS Rounded 1c'; font-style: normal; font-weight: ${w};`);
    for (const w of [700, 800]) expect(css).toContain(`font-family: 'Baloo 2'; font-style: normal; font-weight: ${w};`);
    for (const f of ['m-plus-rounded-1c', 'baloo-2']) expect(readFileSync(join(pub, 'fonts', f, 'OFL.txt'), 'utf8')).toContain('SIL Open Font License');
  });
  it('keeps the rules as variables, with the given values', () => {
    const css = readFileSync(join(src, 'design.css'), 'utf8').toLowerCase();
    const want: Record<string, string> = {
      '--ds-bg': '#f4f0fa',
      '--ds-rim': '#e3d9f2',
      '--ds-ink': '#2a2340',
      '--ds-ink-2': '#6b6380',
      '--ds-ink-3': '#b8adcb',
      '--ds-violet-1': '#8a5fd1',
      '--ds-violet-2': '#6a37b0',
      '--ds-violet-3': '#5b2d8e',
      '--ds-violet-edge': '#3f1d66',
      '--ds-violet-soft': '#f3ecff',
      '--ds-groove': '#f1ecf8',
      '--ds-gold-1': '#f6d77a',
      '--ds-gold-2': '#d9a93a',
      '--ds-gold-edge': '#a57a1c',
      '--ds-gold-ink': '#3a2c00',
      '--ds-up': '#3b82c4',
      '--ds-ok': '#2f9e5b',
      '--ds-bond': '#d2557a',
      '--ds-fem': '#b23a62',
      '--ds-masc': '#1f5fa8',
    };
    for (const [k, v] of Object.entries(want)) expect(css).toMatch(new RegExp(`${k}:\\s*${v};`));
    expect(css).toContain('repeating-linear-gradient(135deg, rgba(91, 45, 142, 0.035) 0 10px, transparent 10px 20px)');
  });
  it('has no checkerboard behind, and keeps the main colour apart from the rank colours (ADR-015)', () => {
    const all = ['style.css', 'design.css'].map((f) => readFileSync(join(src, f), 'utf8')).join('\n');
    expect(all).not.toMatch(/linear-gradient\(45deg, var\(--pattern\)/);
    const ranks = [...all.matchAll(/--rank-color:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1]!.toLowerCase());
    expect(ranks.length).toBeGreaterThanOrEqual(8);
    expect(ranks).not.toContain('#6a37b0');
  });
});
