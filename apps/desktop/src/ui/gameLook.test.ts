import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = join(__dirname, '..');
const pub = join(__dirname, '../../public');

describe('the game look (T12-01, ADR-016)', () => {
  it('bundles its fonts: every face is a local file, with its licence (no network, rule 8)', () => {
    const css = readFileSync(join(src, 'fonts.css'), 'utf8');
    const urls = [...css.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]!);
    expect(urls.length).toBeGreaterThan(10);
    for (const u of urls) {
      expect(u.startsWith('/fonts/')).toBe(true);
      expect(existsSync(join(pub, u))).toBe(true);
    }
    for (const f of ['m-plus-rounded-1c', 'rubik']) expect(readFileSync(join(pub, 'fonts', f, 'OFL.txt'), 'utf8')).toContain('SIL Open Font License');
  });
  it('keeps the main colour apart from the rank colours (ADR-015)', () => {
    const look = readFileSync(join(src, 'game-look.css'), 'utf8');
    const action = /--action:\s*(#[0-9a-f]{6})/i.exec(look)![1]!.toLowerCase();
    const ranks = [...readFileSync(join(src, 'style.css'), 'utf8').matchAll(/--rank-color:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1]!.toLowerCase());
    expect(ranks.length).toBeGreaterThanOrEqual(8);
    expect(ranks).not.toContain(action);
  });
});
