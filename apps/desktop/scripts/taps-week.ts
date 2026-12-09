/**
 * Taps a week (T22-08, docs/05 §14: recorded only, no target): a new game on an iPhone's portrait
 * screen, then the shortest path pressed as a player would — an event's first choice and its
 * lines, a sheet's main button, the practice day's result, the home's 「次の予定へ」 — counting every
 * tap until the save's week has moved on `--weeks N` times (a new game's weeks from O1). A week with
 * more than 50 taps stops the count (a screen the path does not know); the weeks before are kept.
 * Needs Playwright with its Chromium (not a dependency of the repo): `node apps/desktop/scripts/taps-week.ts [--weeks 3]`.
 * @see docs/05_balance.md §14
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

type Page = {
  goto(url: string): Promise<unknown>;
  getByRole(role: string, o: { name: string | RegExp }): { click(o?: object): Promise<void>; waitFor(o?: object): Promise<void> };
  evaluate<T, A>(f: (a: A) => T, a: A): Promise<T>;
  waitForTimeout(ms: number): Promise<void>;
  screenshot(o: { path: string }): Promise<unknown>;
};
type Browser = { newPage(o: object): Promise<Page>; close(): Promise<void> };

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const weeksArg = argv.indexOf('--weeks');
const weeks = weeksArg >= 0 ? Number(argv[weeksArg + 1]) : 3;

/** One tap of the recommended path, in the page; what was pressed ('' when nothing could be). */
const tapOnce = (): string => {
  const shown = (e: Element | null): e is HTMLElement => {
    if (!e || !(e instanceof HTMLElement)) return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !(e as HTMLButtonElement).disabled && !e.closest('[aria-hidden=true], [hidden]');
  };
  const press = (e: HTMLElement, why: string) => {
    e.click();
    return `${why}:${e.textContent?.trim().slice(0, 16) ?? ''}`;
  };
  const first = (sel: string, text?: RegExp) => [...document.querySelectorAll(sel)].find((e) => shown(e) && (!text || text.test(e.textContent?.trim() ?? ''))) as HTMLElement | undefined;
  // 1. An event: its first choice, else its next line.
  const choice = first('.event-dialogue .choices button, .stage-dialogue .choices button');
  if (choice) return press(choice, 'choice');
  const more = first('.stage-dialogue:not(.home-talk) .event-more') ?? first('.stage-dialogue:not(.home-talk) button', /^(閉じる|続ける|次へ|はじめる|わかった)/);
  if (more) return press(more, 'line');
  // 2. A sheet or a dialog: its main button, else its close.
  const dialog = [...document.querySelectorAll('[role=dialog][aria-modal=true], .sheet')].filter(shown).at(-1);
  if (dialog) {
    const b = ([...dialog.querySelectorAll('[data-primary], button.primary')].find(shown) ?? [...dialog.querySelectorAll('button')].find((x) => shown(x) && /^(閉じる|OK|わかった|次へ)/.test(x.textContent?.trim() ?? ''))) as HTMLElement | undefined;
    if (b) return press(b, 'sheet');
  }
  // 3. The practice day's result.
  const result = first('.practice-result .result-foot button', /^次へ/);
  if (result) return press(result, 'result');
  // 4. The home's next step (the day goes on).
  const next = first('button', /^(次へ進む|次の予定へ)/) ?? first('.stage-commands button', /^次へ$/);
  if (next) return press(next, 'next');
  return '';
};

async function main(): Promise<void> {
  const require = createRequire(import.meta.url);
  const { chromium } = require('playwright') as { chromium: { launch(): Promise<Browser> } };
  const server = await createServer({ root, logLevel: 'error', server: { port: 5189, strictPort: false } });
  await server.listen();
  const url = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
    await page.goto(url);
    await page.getByRole('button', { name: 'ニューゲーム' }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: 'この設定で始める' }).click();
    await page.getByRole('region', { name: '舞台' }).waitFor({ timeout: 120_000 });
    await page.waitForTimeout(1500);
    const turn = () => page.evaluate(() => (globalThis as unknown as { __etoileDev?: { turnIndex(): Promise<number> } }).__etoileDev?.turnIndex() ?? Promise.resolve(-1), null);
    const start = await turn();
    if (start < 0) throw new Error('the dev hook turnIndex is missing');
    const perWeek: number[] = [];
    const kinds = new Map<string, number>();
    let taps = 0;
    let idle = 0;
    let at = start;
    const log: string[] = [];
    for (let i = 0; i < 2000 && perWeek.length < weeks; i++) {
      const what = await page.evaluate(tapOnce, null);
      if (!what) {
        if (++idle > 40) {
          const shot = process.env['TAPS_SHOT'];
          if (shot) await page.screenshot({ path: shot });
          throw new Error(`stuck after ${taps} taps (${log.slice(-6).join(' → ')})`);
        }
        await page.waitForTimeout(500);
        continue;
      }
      idle = 0;
      taps++;
      log.push(what);
      const kind = what.split(':')[0]!;
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      await page.waitForTimeout(350);
      if (taps > 50) {
        console.log(`stopped: more than 50 taps in one week (${log.slice(-4).join(' → ')}); the weeks before are kept`);
        break;
      }
      const now = await turn();
      if (now !== at) {
        perWeek.push(taps);
        taps = 0;
        at = now;
      }
    }
    const mean = perWeek.reduce((a, b) => a + b, 0) / Math.max(1, perWeek.length);
    console.log(`taps a week (from O1, shortest path): ${perWeek.join(' / ')} — mean ${mean.toFixed(1)}`);
    console.log(`by kind: ${[...kinds].map(([k, n]) => `${k} ${n}`).join('・')}`);
  } finally {
    await browser.close();
    await server.close();
  }
}

await main();
