/**
 * The layouts' check (docs/06 §9, T6-06): the app in a real browser at 1280×800 (landscape) and
 * 390×844 (portrait), and on the iPhones' portrait screens (T8-03). A new game; then the stage, an event (T6-09), the roster, a picture full screen (T9-10), the learning screen, the schedule and
 * the match viewer (week 1, watched on the portrait screen and turned):
 * the page never scrolls sideways, the stage's commands are on screen, and on the portrait screen
 * the tabs are there and every tap target of the stage and the tabs is at least 44 px.
 * Needs Playwright with its Chromium (not a dependency of the repo): `pnpm layout-check [--out DIR]`.
 * @see docs/06_ui_ux.md §9
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { createServer } from 'vite';

type Loc = {
  click(o?: object): Promise<void>;
  count(): Promise<number>;
  waitFor(o?: object): Promise<void>;
  first(): Loc;
  selectOption(v: string): Promise<unknown>;
  setInputFiles(f: { name: string; mimeType: string; buffer: Buffer }): Promise<void>;
};
type Page = {
  goto(url: string): Promise<unknown>;
  getByRole(role: string, o: { name: string | RegExp; exact?: boolean }): Loc;
  locator(sel: string, o?: { hasText: string | RegExp }): Loc;
  evaluate<T>(f: () => T): Promise<T>;
  screenshot(o: { path: string }): Promise<unknown>;
  setViewportSize(v: { width: number; height: number }): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  keyboard: { press(key: string): Promise<void> };
};
type Browser = { newPage(o: object): Promise<Page>; close(): Promise<void> };

const require = createRequire(import.meta.url);
let chromium: { launch(o?: object): Promise<Browser> };
try {
  ({ chromium } = require('playwright') as { chromium: typeof chromium });
} catch {
  console.error('layout-check: Playwright is not installed (npm i -g playwright && npx playwright install chromium).');
  process.exit(2);
}

const outAt = process.argv.indexOf('--out');
const out = outAt > 0 ? process.argv[outAt + 1] : undefined;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The screens: the desktop window, the reference portrait screen, and the iPhones (T8-03, in
 * points, with touch): the smallest (SE), a common one (16) and the largest (16 Pro Max). The match
 * viewer (a long way in) is checked on the reference portrait screen and the smallest iPhone.
 * The iPhone is held upright only (Info.ios.plist): turned, it would get the desktop layout at a
 * height of under 400 pt. `--only a,b` runs some of the screens.
 */
interface View {
  readonly name: string;
  readonly layout: 'landscape' | 'portrait';
  readonly width: number;
  readonly height: number;
  readonly phone?: boolean;
  readonly match?: boolean;
}
const VIEWS: readonly View[] = [
  { name: 'landscape', layout: 'landscape', width: 1280, height: 800 },
  { name: 'portrait', layout: 'portrait', width: 390, height: 844, match: true },
  { name: 'iphone-se', layout: 'portrait', width: 375, height: 667, phone: true, match: true },
  { name: 'iphone-16', layout: 'portrait', width: 393, height: 852, phone: true },
  { name: 'iphone-16-pro-max', layout: 'portrait', width: 440, height: 956, phone: true },
];
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1]!.split(',') : undefined;

/** What a screen must hold, measured in the page. */
interface Measure {
  scrollWidth: number;
  innerWidth: number;
  innerHeight: number;
  tabbar: boolean;
  small: string[];
  commandsBottom: number;
  /** The learning screen (T9-06): tap targets under 44 px, and how far down the answers reach. */
  learnSmall: string[];
  answersBottom: number;
  floor: number;
}

/** A real 3:4 picture (a gradient PNG) for the visual tab and the viewer (T9-10). */
function testPng(w = 600, h = 800): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) raw.set([(x * 255) / w, (y * 255) / h, 160], y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** The viewer (T9-10): the picture inside the screen and filling one side; the close button on screen, 44 px or more. */
const measureViewer = () => {
  const img = document.querySelector('.image-viewer-img');
  const close = document.querySelector('.image-viewer-close');
  const r = img?.getBoundingClientRect();
  const c = close?.getBoundingClientRect();
  return {
    w: window.innerWidth,
    h: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    img: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null,
    close: c ? { left: c.left, top: c.top, right: c.right, bottom: c.bottom, width: c.width, height: c.height } : null,
  };
};

const measure = () => {
  const visible = (e: Element) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
  };
  const tabbar = document.querySelector('.tabbar');
  const targets = [...document.querySelectorAll('.stage button, .tabbar button')].filter(visible);
  const small = targets
    .filter((e) => {
      const r = e.getBoundingClientRect();
      return r.height < 44 - 0.5 || r.width < 44 - 0.5;
    })
    .map((e) => `${e.textContent?.trim().slice(0, 20)} ${Math.round(e.getBoundingClientRect().width)}×${Math.round(e.getBoundingClientRect().height)}`);
  const commands = document.querySelector('.stage-commands');
  const learnSmall = [...document.querySelectorAll('.learn-question button, .learn-end button, .learn-start button')]
    .filter(visible)
    .filter((e) => e.closest('.learn-accents') === null)
    .filter((e) => {
      const r = e.getBoundingClientRect();
      return r.height < 44 - 0.5 || r.width < 44 - 0.5;
    })
    .map((e) => `${e.textContent?.trim().slice(0, 20)} ${Math.round(e.getBoundingClientRect().width)}×${Math.round(e.getBoundingClientRect().height)}`);
  const answers = [...document.querySelectorAll('.learn-choices button, .learn-typed button[type=submit]')].filter(visible);
  const answersBottom = answers.reduce((b, e) => Math.max(b, e.getBoundingClientRect().bottom), 0);
  return {
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    tabbar: Boolean(tabbar && visible(tabbar)),
    small,
    commandsBottom: commands ? commands.getBoundingClientRect().bottom : 0,
    learnSmall,
    answersBottom,
    // where the screen ends for the answers: the tabs' top on a portrait screen
    floor: tabbar && visible(tabbar) ? tabbar.getBoundingClientRect().top : window.innerHeight,
  };
};

async function main() {
  const server = await createServer({ root, logLevel: 'error', server: { port: 5188, strictPort: false } });
  await server.listen();
  const url = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch();
  const failures: string[] = [];
  try {
    for (const v of VIEWS.filter((x) => !only || only.includes(x.name))) {
      const page = await browser.newPage({
        viewport: { width: v.width, height: v.height },
        ...(v.phone ? { hasTouch: true, isMobile: true } : {}),
      });
      await page.goto(url);
      await page.getByRole('button', { name: 'ニューゲーム' }).click({ timeout: 60_000 });
      await page.getByRole('button', { name: 'この設定で始める' }).click();
      await page.getByRole('region', { name: '舞台' }).waitFor({ timeout: 120_000 });
      const check = async (screen: string, stage: boolean, view: string = v.name, layout: View['layout'] = v.layout, learn = false) => {
        await page.waitForTimeout(300);
        const m: Measure = await page.evaluate(measure);
        if (out) await page.screenshot({ path: join(out, `${view}-${screen}.png`) });
        const fail = (msg: string) => failures.push(`${view} ${screen}: ${msg}`);
        if (m.scrollWidth > m.innerWidth + 1) fail(`scrolls sideways (${m.scrollWidth} > ${m.innerWidth})`);
        if (layout === 'portrait' && !m.tabbar) fail('no tabs');
        if (layout === 'landscape' && m.tabbar) fail('tabs on a landscape screen');
        if (stage) {
          if (m.commandsBottom > m.innerHeight + 1 || m.commandsBottom === 0) fail(`commands off screen (${m.commandsBottom} > ${m.innerHeight})`);
          if (layout === 'portrait' && m.small.length) fail(`tap targets under 44px: ${m.small.join(', ')}`);
        }
        if (learn) {
          if (layout === 'portrait' && m.learnSmall.length) fail(`tap targets under 44px: ${m.learnSmall.join(', ')}`);
          // the answers are on screen without scrolling (T9-06)
          if (m.answersBottom > m.floor + 1) fail(`answers below the screen (${Math.round(m.answersBottom)} > ${Math.round(m.floor)})`);
        }
      };
      await check('stage', true);
      // The assistant GM's guide on the first visit (T7-04): read through, as a player does.
      for (let i = 0; i < 5 && (await page.locator('.guide-dialogue').count()) > 0; i++) {
        await page.locator('.guide-dialogue .choices button').click();
        await page.waitForTimeout(200);
      }
      const open = async (tab: string, section: RegExp, region: string | RegExp) => {
        if (v.layout === 'portrait') await page.locator('.tabbar button', { hasText: new RegExp(`^${tab}$`) }).click();
        else await page.getByRole('button', { name: section }).first().click();
        await page.getByRole('region', { name: region }).first().waitFor({ timeout: 60_000 });
      };
      await open('チーム', /^ROSTER/, /^ロースター/);
      await check('roster', false);
      // The visual tab's pictures full screen (T9-10): a picture added to the first player, opened, measured, closed.
      await page.locator('.roster tbody button.link').first().click();
      await page.getByRole('tab', { name: 'ビジュアル' }).click();
      await page.locator('.visual-tab input[type=file]').first().setInputFiles({ name: 'layout.png', mimeType: 'image/png', buffer: testPng() });
      await page.locator('.crop-layout').waitFor({ timeout: 60_000 });
      await page.locator('section:has(.crop-layout) > .toolbar button').first().click();
      await page.locator('.visual-images button').first().click({ timeout: 60_000 });
      await page.locator('.image-viewer-img').waitFor({ timeout: 60_000 });
      await page.waitForTimeout(500);
      {
        const m = await page.evaluate(measureViewer);
        if (out) await page.screenshot({ path: join(out, `${v.name}-viewer.png`) });
        const fail = (msg: string) => failures.push(`${v.name} viewer: ${msg}`);
        if (m.scrollWidth > m.w + 1) fail(`scrolls sideways (${m.scrollWidth} > ${m.w})`);
        if (!m.img) fail('no picture');
        else {
          if (m.img.left < -1 || m.img.top < -1 || m.img.right > m.w + 1 || m.img.bottom > m.h + 1) fail(`the picture goes off the screen (${JSON.stringify(m.img)})`);
          if (m.img.width < m.w - 2 && m.img.height < m.h - 2) fail(`the picture does not fill the screen (${Math.round(m.img.width)}×${Math.round(m.img.height)})`);
        }
        if (!m.close) fail('no close button');
        else {
          if (m.close.width < 44 - 0.5 || m.close.height < 44 - 0.5) fail(`close button under 44px (${Math.round(m.close.width)}×${Math.round(m.close.height)})`);
          if (m.close.top < 0 || m.close.right > m.w + 1) fail('close button off the screen');
        }
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      if ((await page.locator('.image-viewer').count()) > 0) failures.push(`${v.name} viewer: Esc did not close it`);
      await open('学習', /^VOCABULARY/, /学習|語彙/);
      await page.locator('.learn-today').waitFor({ timeout: 60_000 });
      // The assistant GM's note on the first visit, then a partner chosen (the first French speaker) so she stands beside the card.
      if ((await page.getByRole('button', { name: 'わかった' }).count()) > 0) await page.getByRole('button', { name: 'わかった' }).first().click();
      const partnerSelect = page.locator('.partner select');
      if ((await partnerSelect.count()) > 0) {
        const value = await page.evaluate(() => (document.querySelector('.partner select option:nth-child(2)') as HTMLOptionElement | null)?.value ?? '');
        if (value) await partnerSelect.first().selectOption(value);
        await page.waitForTimeout(500);
      }
      await check('learning', false, v.name, v.layout, true);
      // A session (T9-06): a card, answered, then quit to the end screen.
      await page.getByRole('button', { name: '5分' }).click();
      await page.locator('.learn-question').waitFor({ timeout: 60_000 });
      await check('learning-session', false, v.name, v.layout, true);
      await page.locator('.learn-choices button').first().click();
      await page.locator('.learn-feedback').waitFor({ timeout: 60_000 });
      await check('learning-answer', false, v.name, v.layout, true);
      await page.locator('.learn-next').click();
      await page.getByRole('button', { name: '終える' }).click();
      await page.locator('.learn-end').waitFor({ timeout: 60_000 });
      await check('learning-end', false, v.name, v.layout, true);
      await page.getByRole('button', { name: '学習の最初へ' }).click();
      await open('試合', /^MATCHES/, '日程と結果');
      await check('matches', false);
      await open('ホーム', /^DASHBOARD/, '舞台');
      await check('stage-again', true);
      // An event (or what came of a plain talk) in the dialogue box (T6-09): a talk on the first night.
      for (let i = 0; i < 4 && (await page.locator('.event-dialogue').count()) === 0; i++) {
        const talk = page.locator('.stage-commands button', { hasText: /^会話$/ });
        if ((await talk.count()) > 0) await talk.click();
        else await page.locator('.stage-commands button', { hasText: /^次へ$/ }).click();
        await page.waitForTimeout(500);
      }
      await page.locator('.event-dialogue').waitFor({ timeout: 60_000 });
      await check('event', true);
      for (let i = 0; i < 12 && (await page.locator('.event-dialogue .choices button').count()) > 0; i++) {
        await page.locator('.event-dialogue .choices button').first().click();
        await page.waitForTimeout(300);
      }
      if (v.match) {
        // The match viewer: on through the off-season to week 1, watched on the portrait screen, then turned.
        await page.getByRole('button', { name: 'チームの状況' }).click();
        for (let i = 0; i < 9; i++) {
          await page.getByRole('button', { name: /^次へ進む/ }).click({ timeout: 120_000 });
          await page.waitForTimeout(500);
        }
        await page.getByRole('button', { name: '観戦する' }).click({ timeout: 120_000 });
        await page.getByRole('region', { name: '試合観戦' }).waitFor({ timeout: 120_000 });
        await check('match', false);
        await page.setViewportSize({ width: 1280, height: 800 });
        await check('match', false, `${v.name}-turned`, 'landscape');
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  for (const f of failures) console.log(`✗ ${f}`);
  console.log(failures.length ? `✗ ${failures.length} problem(s)` : '✓ the stage, an event, the roster, the pictures full screen, the learning screen (start, session, answer, end), the schedule and the match viewer fit every screen');
  process.exit(failures.length ? 1 : 0);
}

await main();
