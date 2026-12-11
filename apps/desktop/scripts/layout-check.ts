/**
 * The layouts' check (docs/06 §9, T6-06): the app in a real browser at 1280×800 (landscape) and
 * 390×844 (portrait), and on the iPhones' portrait screens (T8-03). A new game; then the stage, an event (T6-09), the roster, a picture full screen (T9-10), the learning screen, the schedule and
 * the match viewer (week 1, watched on the portrait screen and turned):
 * the page never scrolls sideways, the stage's commands are on screen, and on the portrait screen
 * the tabs are there and every tap target of the stage and the tabs is at least 44 px. On the iPhones
 * (T12-18, ADR-015 revised) every screen of the tour: nothing sideways, every target 44 px, and the
 * four one-screen screens (the stage, an event, the match viewer, the word session) fit one screen;
 * the other screens may scroll up and down.
 * Needs Playwright with its Chromium (not a dependency of the repo): `pnpm layout-check [--out DIR]`.
 * @see docs/06_ui_ux.md §9
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { testPng } from './test-png.ts';
import { judgeRules, screenRules, type RulesConfig, type ScreenFindings } from './screen-rules.ts';
import { createServer } from 'vite';

type Loc = {
  click(o?: object): Promise<void>;
  count(): Promise<number>;
  waitFor(o?: object): Promise<void>;
  first(): Loc;
  last(): Loc;
  isEnabled(): Promise<boolean>;
  isVisible(): Promise<boolean>;
  selectOption(v: string): Promise<unknown>;
  setInputFiles(f: { name: string; mimeType: string; buffer: Buffer } | { name: string; mimeType: string; buffer: Buffer }[]): Promise<void>;
  fill(v: string): Promise<void>;
  hover(): Promise<void>;
};
type Page = {
  goto(url: string): Promise<unknown>;
  getByRole(role: string, o: { name: string | RegExp; exact?: boolean }): Loc;
  locator(sel: string, o?: { hasText: string | RegExp }): Loc;
  evaluate<T>(f: () => T): Promise<T>;
  evaluate<T, A>(f: (a: A) => T, arg: A): Promise<T>;
  screenshot(o: { path: string }): Promise<unknown>;
  setViewportSize(v: { width: number; height: number }): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  keyboard: { press(key: string): Promise<void> };
  close(): Promise<void>;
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

/**
 * `--doc` (T10-10): for the screenshots of the docs (`docs/reports/T10/`): no test picture is added
 * (the players keep their generated portraits) and every screen watches the match.
 */
const doc = process.argv.includes('--doc');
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
/**
 * Where to write the phone report (T10-02, ADR-015; T12-18: sideways, 44 px, the four one-screen screens). A violation fails the run (T10-10: the
 * default); `--no-strict-scroll` only reports it (`--strict-scroll` is still taken, as before).
 */
const reportAt = process.argv.indexOf('--scroll-report');
const scrollReport = reportAt > 0 ? process.argv[reportAt + 1] : undefined;
const strictScroll = !process.argv.includes('--no-strict-scroll');
/** T23-08: dummy study photos of four shapes (made here, rule 10), all in her first tier. */
const STUDY_SHAPES = [
  [600, 900, '2:3'],
  [800, 800, '1:1'],
  [540, 960, '9:16'],
  [600, 1000, '3:5'],
] as const;
/** Her photo as drawn in the study session (T23-08), by screen and shape, for the summary. */
const studyPhotos: { view: string; at: string; shape: string; frame: string; photo: string; top: number; side: number; under: number | null }[] = [];
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1]!.split(',') : undefined;

/** What a screen must hold, measured in the page. */
interface Measure {
  scrollWidth: number;
  innerWidth: number;
  innerHeight: number;
  tabbar: boolean;
  small: string[];
  commandsBottom: number;
  /** The home's steps (T18-03): the recommendation's bottom, and the primary buttons shown. */
  stepsBottom: number;
  primaries: number;
  talking: boolean;
  /** The learning screen (T9-06): tap targets under 44 px, and how far down the answers reach. */
  learnSmall: string[];
  answersBottom: number;
  floor: number;
  /** Open dialogs (T12-11) whose panel or buttons reach off the screen. */
  dialogOff: string[];
  /** The home (T25-01): the picture's size; a tile's words over its icon or word; the record or the
   * topics over the picture; text under WCAG AA (4.5:1, 3:1 large). */
  picture: { w: number; h: number } | null;
  tileOverlaps: string[];
  chipsOverPicture: string[];
  lowContrast: string[];
}

/** The pictures' sizes on the home (T25-01), printed and kept for the summary. */
const pictureSizes: { view: string; screen: string; w: number; h: number }[] = [];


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

/**
 * The phone rule (ADR-015, revised by T12-18): nothing goes sideways — the document and no element
 * scroll sideways, nothing in the screen is wider than the screen (a tab row may scroll sideways inside
 * itself, T16-03). Up and down the screens scroll,
 * except the four that stay one screen (the stage with its events, the match viewer, the word
 * session): they hold the fixed frame (`.main` without `.scrolls`), and there nothing scrolls up and
 * down either (a sheet or dialog over them scrolls inside, as everywhere).
 */
const scrollViolations = () => {
  const out: string[] = [];
  const name = (e: Element) => {
    const label = e.getAttribute('aria-label') ?? '';
    const cls = typeof e.className === 'string' ? e.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
    return `${e.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${label ? `「${label.slice(0, 20)}」` : ''}`;
  };
  const d = document.documentElement;
  const one = document.querySelector('.app-game #main:not(.scrolls)') !== null;
  if (one && d.scrollHeight > window.innerHeight + 1) out.push(`one screen, but the page scrolls ↕ (${d.scrollHeight} > ${window.innerHeight})`);
  if (d.scrollWidth > window.innerWidth + 1) out.push(`page scrolls ↔ (${d.scrollWidth} > ${window.innerWidth})`);
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('.image-viewer')) continue;
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const cs = getComputedStyle(e);
    const scrolls = (o: string) => o === 'auto' || o === 'scroll';
    const over = e.closest('.sheet, [role=dialog]') !== null;
    if (one && !over && scrolls(cs.overflowY) && e.scrollHeight > e.clientHeight + 1) out.push(`one screen, but ${name(e)} scrolls ↕ (${e.scrollHeight} > ${e.clientHeight})`);
    // A tab row on a phone is one row that scrolls sideways inside itself when it is too long (T16-03, by design).
    const tabRow = e.matches('.tabs, .ui-tabs');
    if (!tabRow && scrolls(cs.overflowX) && e.scrollWidth > e.clientWidth + 1) out.push(`${name(e)} scrolls ↔ (${e.scrollWidth} > ${e.clientWidth})`);
    // An element split over pages has one box a page: each must fit the screen's width.
    const wide = Math.max(...[...e.getClientRects()].map((x) => x.width));
    // The study session's photo zooms in slowly by design (T17-03) inside a stage as wide as the screen that clips it (T17-08).
    if (wide > window.innerWidth + 1 && e.closest('.main, .sheet') && !e.closest('[aria-hidden=true], .study-stage .study-shot')) out.push(`${name(e)} wider than the screen (${Math.round(wide)} > ${window.innerWidth})`);
    // The match viewer's pages (it still pages): content taller than a page cannot be seen.
    if ((e.classList.contains('paged-flow-cols') || e.classList.contains('pager-view')) && e.closest('.paged-flow.on, .pager.on') && e.scrollHeight > e.clientHeight + 1)
      out.push(`${name(e)} cut at the foot (${e.scrollHeight} > ${e.clientHeight})`);
    if (one && e.id === 'main' && e.scrollHeight > e.clientHeight + 1) out.push(`one screen, but ${name(e)} cut at the foot (${e.scrollHeight} > ${e.clientHeight})`);
  }
  // A tap target under 44 px (T10-10, ADR-015), anywhere up or down the screen: a button, a tab, a link, a choice.
  // A small box inside a label (a checkbox) counts the label's height.
  for (const e of document.querySelectorAll<HTMLElement>('button, [role=tab], a[href], select, input[type=checkbox], input[type=radio], summary')) {
    if (e.closest('[aria-hidden=true], .image-viewer') || (e as HTMLButtonElement).disabled) continue;
    const r = e.getBoundingClientRect();
    // Not the skip link waiting above the screen (it comes in on focus).
    if (r.width === 0 || r.height === 0 || r.right <= 0 || r.left >= window.innerWidth || r.bottom <= 0) continue;
    if (getComputedStyle(e).visibility === 'hidden') continue;
    const box = e.closest('label, tr')?.getBoundingClientRect() ?? r;
    const h = Math.max(r.height, box.height);
    if (h < 43.5) out.push(`${name(e)}「${(e.textContent ?? '').trim().slice(0, 12)}」 under 44 px (${Math.round(h)})`);
  }
  // One line per element (the widest message first), nested wide elements counted once.
  return [...new Set(out)].slice(0, 30);
};

const measure = () => {
  const visible = (e: Element) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
  };
  const tabbar = document.querySelector('.tabbar');
  /** The tabs under another layer: what is hit at their middle is not theirs. */
  const tabsCovered = (e: Element) => {
    const r = e.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && !e.contains(hit);
  };
  const targets = [...document.querySelectorAll('.stage button, .tabbar button')].filter(visible);
  const small = targets
    .filter((e) => {
      const r = e.getBoundingClientRect();
      return r.height < 44 - 0.5 || r.width < 44 - 0.5;
    })
    .map((e) => `${e.textContent?.trim().slice(0, 20)} ${Math.round(e.getBoundingClientRect().width)}×${Math.round(e.getBoundingClientRect().height)}`);
  const commands = document.querySelector('.stage-commands');
  const learnSmall = [...document.querySelectorAll('.learn-question button, .message-card button, .learn-end button, .learn-start button, .collab-draw button, .collab-today button, .album button')]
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
    stepsBottom: document.querySelector('.home-steps')?.getBoundingClientRect().bottom ?? 0,
    primaries: [...document.querySelectorAll('.stage [data-primary]')].filter(visible).length,
    // someone talks on the stage: the commands step aside (T11-01)
    talking: Boolean(document.querySelector('.stage.talking')),
    learnSmall,
    dialogOff: [...document.querySelectorAll('[role=dialog][aria-modal=true]')]
      .filter(visible)
      .flatMap((d) => [d, ...d.querySelectorAll('button')])
      .filter(visible)
      // A button in the dialog's own scrolling part (the learning partner's 16 face cards, T24-04) is
      // reached by scrolling it: that part is judged instead (on the screen).
      .map((e) => {
        for (let a = e.parentElement; a && !a.matches('[role=dialog]'); a = a.parentElement) {
          const o = getComputedStyle(a).overflowY;
          if ((o === 'auto' || o === 'scroll') && a.scrollHeight > a.clientHeight + 1) return a;
        }
        return e;
      })
      .filter((e, i, all) => all.indexOf(e) === i)
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.top < -1 || r.left < -1 || r.bottom > window.innerHeight + 1 || r.right > window.innerWidth + 1;
      })
      .map((e) => `${e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 20)} (${Math.round(e.getBoundingClientRect().bottom)} > ${window.innerHeight})`),
    answersBottom,
    // where the screen ends for the answers: the tabs' top on a portrait screen, unless a layer covers
    // the tabs (the study together's whole screen, T23-06): then the screen's foot (T23-09)
    floor: tabbar && visible(tabbar) && !tabsCovered(tabbar) ? tabbar.getBoundingClientRect().top : window.innerHeight,
    ...homeLook(),
  };
  /**
   * The home's look (T25-01, docs/06 §4.0): the picture's size; the tiles' words (the preview) never
   * over the icon or the word; the record and the topics never over the picture; every text of the
   * home at WCAG AA against what is under it — the backgrounds of its boxes down to the stage's
   * backdrop (a gradient's every stop; text over a picture with no box of its own is not judged).
   */
  function homeLook() {
    const home = document.querySelector('.stage.ds-home');
    const pic = home?.querySelector('.stage-picture');
    const box = (e: Element) => e.getBoundingClientRect();
    const meet = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const words = (e: Element) => (e.textContent ?? '').trim().slice(0, 16);
    const tileOverlaps: string[] = [];
    for (const tile of home?.querySelectorAll('.stage-commands .ds-tile') ?? []) {
      const parts = [...tile.querySelectorAll('.icon, .ds-tile-label')].filter(visible);
      for (const note of [...tile.querySelectorAll('.ds-tile-note, .badge, [class*=badge]')].filter(visible))
        for (const p of parts) if (meet(box(note), box(p))) tileOverlaps.push(`「${words(note)}」 over 「${words(tile.querySelector('.ds-tile-label') ?? tile)}」's ${p.classList.contains('icon') ? 'icon' : 'word'}`);
    }
    const chipsOverPicture: string[] = [];
    if (pic && visible(pic))
      for (const chip of [...(home?.querySelectorAll('.stage-record, .topic-count, .home-cash') ?? [])].filter(visible))
        if (meet(box(chip), box(pic))) chipsOverPicture.push(`「${words(chip)}」`);
    // The colours: [r, g, b, a] from a computed colour.
    type C = readonly [number, number, number, number];
    const parse = (s: string): C[] => [...s.matchAll(/rgba?\(([^)]+)\)/g)].map((m) => {
      const v = m[1]!.split(/[ ,/]+/).filter(Boolean).map(Number);
      return [v[0]!, v[1]!, v[2]!, v[3] ?? 1] as const;
    });
    const over = (top: C, under: C): C => [top[0] * top[3] + under[0] * (1 - top[3]), top[1] * top[3] + under[1] * (1 - top[3]), top[2] * top[3] + under[2] * (1 - top[3]), 1];
    const lum = (c: C) => {
      const ch = (x: number) => {
        const v = x / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
    };
    const ratio = (a: C, b: C) => {
      const [x, y] = [lum(a), lum(b)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    /** What a box paints over `under`: its colour, then its image (a gradient's stops; a picture: unknown). */
    const paint = (e: Element, under: C[] | null): C[] | null => {
      const cs = getComputedStyle(e);
      let now = under;
      const color = parse(cs.backgroundColor)[0];
      if (color && color[3] >= 0.999) now = [color];
      else if (color && color[3] > 0 && now) now = now.map((u) => over(color, u));
      const image = cs.backgroundImage;
      if (image && image !== 'none') {
        if (/url\(/.test(image)) now = null;
        else {
          const stops = parse(image);
          if (stops.length && now) now = stops.flatMap((s) => now!.map((u) => over(s, u)));
          else if (stops.length && stops.every((s) => s[3] >= 0.999)) now = stops;
        }
      }
      return now;
    };
    const lowContrast: string[] = [];
    const backdrop = home?.querySelector('.stage-backdrop');
    const ground = backdrop ? [...backdrop.querySelectorAll('.backdrop-layer')].filter((l) => getComputedStyle(l).opacity !== '0').reduce<C[] | null>((u, l) => paint(l, u), [[0, 0, 0, 1]]) : null;
    if (home)
      for (const e of home.querySelectorAll('*')) {
        if (!(e instanceof HTMLElement) || !visible(e) || e.closest('.stage-backdrop, .stage-picture, :disabled, [disabled]')) continue;
        if (![...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim())) continue;
        const r = box(e);
        if (r.width * r.height < 4 || getComputedStyle(e).opacity === '0') continue;
        const chain: Element[] = [];
        for (let a: Element | null = e; a && a !== home; a = a.parentElement) chain.unshift(a);
        const under = chain.reduce<C[] | null>((u, a) => paint(a, u), paint(home, ground));
        if (!under) continue;
        const cs = getComputedStyle(e);
        const fg = parse(cs.color)[0];
        if (!fg) continue;
        const size = parseFloat(cs.fontSize);
        const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
        const worst = Math.min(...under.map((u) => ratio(fg[3] < 1 ? over(fg, u) : fg, u)));
        if (worst < (large ? 3 : 4.5) - 0.005) lowContrast.push(`「${words(e)}」 ${worst.toFixed(2)}:1`);
      }
    const p = pic && visible(pic) ? box(pic) : null;
    return { picture: p ? { w: Math.round(p.width), h: Math.round(p.height) } : null, tileOverlaps, chipsOverPicture, lowContrast: [...new Set(lowContrast)] };
  }
};

/**
 * The backgrounds by the screen (AS-12): a made-up manifest (every place and time, a portrait
 * picture, and for one desktop run also a `_wide` one) on the three iPhones and the desktop. The
 * phones lay the portrait picture over the screen (cover); the desktop the `_wide` one (cover), or
 * without it the portrait one at full height with blurred sides (pillar). Shots: `bg-<screen>.png`.
 */
async function backgrounds(browser: Browser, url: string, failures: string[]): Promise<void> {
  const { readFileSync } = await import('node:fs');
  const vocab = JSON.parse(readFileSync(join(root, '../../content/assets/vocabulary.json'), 'utf8')) as { bg: { locations: string[]; times: string[] } };
  const cases = [
    ...VIEWS.filter((x) => x.phone).map((x) => ({ view: x, wide: false, name: x.name, want: 'cover' as const })),
    ...VIEWS.filter((x) => x.layout === 'landscape').flatMap((x) => [
      { view: x, wide: true, name: `${x.name}-wide`, want: 'cover' as const },
      { view: x, wide: false, name: `${x.name}-portrait-only`, want: 'pillar' as const },
    ]),
  ].filter((c) => !only || only.includes(c.view.name));
  for (const c of cases) {
    const bg: Record<string, object[]> = {};
    for (const l of vocab.bg.locations)
      for (const t of vocab.bg.times)
        bg[`${l}_${t}`] = [
          { file: 'bg/layout_portrait.webp', bytes: 1, width: 1024, height: 1536, orientation: 'portrait' },
          ...(c.wide ? [{ file: 'bg/layout_wide.webp', bytes: 1, width: 1536, height: 864, orientation: 'landscape' }] : []),
        ];
    const manifest = { version: 1, totalBytes: 0, bg, bgm: {}, jingle: {}, fx: {} };
    const page = (await browser.newPage({
      viewport: { width: c.view.width, height: c.view.height },
      ...(c.view.phone ? { hasTouch: true, isMobile: true } : {}),
    })) as Page & {
      addInitScript(f: (m: unknown) => void, arg: unknown): Promise<void>;
      route(pattern: string, f: (r: { request(): { url(): string }; fulfill(o: object): Promise<void> }) => Promise<void>): Promise<void>;
    };
    await page.addInitScript((m) => {
      (globalThis as { __etoileAssetManifest?: unknown }).__etoileAssetManifest = m;
    }, manifest);
    await page.route('**/assets/bg/layout_*.webp', (r) =>
      r.fulfill({ contentType: 'image/png', body: r.request().url().includes('wide') ? testPng(1536, 864) : testPng(1024, 1536) }),
    );
    await page.goto(url);
    await page.getByRole('button', { name: 'ニューゲーム' }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: 'この設定で始める' }).click();
    await page.getByRole('region', { name: '舞台' }).waitFor({ timeout: 120_000 });
    await page.waitForTimeout(1200);
    const got: { fit: string | null; image: string; size: string; fill: boolean } = await page.evaluate(() => {
      const layers = document.querySelectorAll('.stage-backdrop .backdrop-layer');
      const l = layers[layers.length - 1] as HTMLElement | undefined;
      const pic = (l?.querySelector('.backdrop-pillar') as HTMLElement | null) ?? l;
      const cs = pic ? getComputedStyle(pic) : null;
      return { fit: l?.getAttribute('data-fit') ?? null, image: cs?.backgroundImage ?? '', size: cs?.backgroundSize ?? '', fill: Boolean(l?.querySelector('.backdrop-fill')) };
    });
    if (out) await page.screenshot({ path: join(out, `bg-${c.name}.png`) });
    const file = c.want === 'cover' && c.wide ? 'layout_wide' : 'layout_portrait';
    if (got.fit !== c.want || !got.image.includes(file) || got.fill !== (c.want === 'pillar') || got.size !== (c.want === 'pillar' ? 'contain' : 'cover'))
      failures.push(`background ${c.name}: ${JSON.stringify(got)} (want ${c.want} ${file})`);
    await page.close();
  }
  console.log(`✓ backgrounds checked on ${cases.length} screens (AS-12)`);
}

async function main() {
  const server = await createServer({ root, logLevel: 'error', server: { port: 5188, strictPort: false } });
  await server.listen();
  const url = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch();
  const failures: string[] = [];
  const scrollFound: { view: string; where: string; found: string[] }[] = [];
  // The screen rules (T18-04, docs/06 §3.3): every screen checked, on the portrait views.
  const { readFileSync: read } = await import('node:fs');
  const rulesCfg = JSON.parse(read(join(root, 'scripts', 'screen-rules.allow.json'), 'utf8')) as RulesConfig;
  const rulesFound: ScreenFindings[] = [];
  try {
    for (const v of VIEWS.filter((x) => !only || only.includes(x.name))) {
      const page = await browser.newPage({
        viewport: { width: v.width, height: v.height },
        ...(v.phone ? { hasTouch: true, isMobile: true } : {}),
      });
      await page.goto(url);
      // Records the phone check of the screen shown (T10-02, ADR-015, T12-18), on the phones only.
      const record = async (where: string) => {
        if (!v.phone) return;
        await page.waitForTimeout(400);
        const found: string[] = await page.evaluate(scrollViolations);
        scrollFound.push({ view: v.name, where, found });
        rulesFound.push({ view: v.name, screen: where, found: await page.evaluate(screenRules, rulesCfg.limits) });
        if (out) await page.screenshot({ path: join(out, `${v.name}-tour-${where.replace(/[\/:*?"<>|\s]+/g, '_')}.png`) });
      };
      const clickText = (sel: string, text: string) =>
        page.evaluate(([q, x]) => [...document.querySelectorAll<HTMLElement>(q)].find((e) => e.textContent?.trim() === x)?.click(), [sel, text] as const);
      await page.getByRole('button', { name: 'ニューゲーム' }).waitFor({ timeout: 60_000 });
      if (v.phone) {
        // The title side (T10-04): the title, the saves and the data transfer.
        await record('title');
        for (const [name, where] of [['ロード', 'load'], ['データの受け渡し', 'transfer']] as const) {
          await clickText('button', name);
          await record(where);
          await clickText('button', '戻る');
          await page.waitForTimeout(300);
        }
      }
      await page.getByRole('button', { name: 'ニューゲーム' }).click({ timeout: 60_000 });
      await page.getByRole('button', { name: 'この設定で始める' }).click();
      await page.getByRole('region', { name: '舞台' }).waitFor({ timeout: 120_000 });
      const check = async (screen: string, stage: boolean, view: string = v.name, layout: View['layout'] = v.layout, learn = false) => {
        await page.waitForTimeout(300);
        const m: Measure = await page.evaluate(measure);
        if (out) await page.screenshot({ path: join(out, `${view}-${screen}.png`) });
        if (v.phone && layout === 'portrait') scrollFound.push({ view: v.name, where: screen, found: await page.evaluate(scrollViolations) });
        if (layout === 'portrait') rulesFound.push({ view, screen, found: await page.evaluate(screenRules, rulesCfg.limits) });
        const fail = (msg: string) => failures.push(`${view} ${screen}: ${msg}`);
        if (m.scrollWidth > m.innerWidth + 1) fail(`scrolls sideways (${m.scrollWidth} > ${m.innerWidth})`);
        if (layout === 'portrait' && !m.tabbar) fail('no tabs');
        if (layout === 'landscape' && m.tabbar) fail('tabs on a landscape screen');
        if (stage && !m.talking) {
          if (m.commandsBottom > m.innerHeight + 1 || m.commandsBottom === 0) fail(`commands off screen (${m.commandsBottom} > ${m.innerHeight})`);
          // T25-01: the home's targets 44 px on the landscape screen too.
          if (m.small.length) fail(`tap targets under 44px: ${m.small.join(', ')}`);
          // T25-01: the tiles' words never over their icon or word; the record and the topics off the picture; AA contrast.
          if (m.tileOverlaps.length) fail(`a tile's words over its icon or word: ${m.tileOverlaps.join(', ')}`);
          if (m.chipsOverPicture.length) fail(`over the picture: ${m.chipsOverPicture.join(', ')}`);
          if (m.lowContrast.length) fail(`text under WCAG AA: ${m.lowContrast.slice(0, 6).join(', ')}`);
          if (m.picture) {
            pictureSizes.push({ view, screen, ...m.picture });
            console.log(`  ${view} ${screen}: picture ${m.picture.w}×${m.picture.h}`);
          }
          // The home as a model screen (T18-03): the recommendation on screen, the one primary button.
          if (m.stepsBottom > m.innerHeight + 1 || m.stepsBottom === 0) fail(`the recommendation off screen (${m.stepsBottom} > ${m.innerHeight})`);
          if (m.primaries !== 1) fail(`${m.primaries} primary buttons on the home (one: the recommendation)`);
        }
        if (m.dialogOff.length) fail(`a dialog off the screen: ${m.dialogOff.join(', ')}`);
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
      /** Today's study (T24-04): the learning screen opens on the training; its link at the bottom. */
      const normalStudy = async () => {
        await page.locator('.training-start, .learn-other').first().waitFor({ timeout: 60_000 });
        if ((await page.locator('.learn-normal-link').count()) > 0) await page.locator('.learn-normal-link').click();
        await page.locator('.learn-other').waitFor({ timeout: 60_000 });
      };
      await open('チーム', /^ROSTER/, /^ロースター/);
      await check('roster', false);
      if (!doc) {
        // The visual tab's pictures full screen (T9-10): a picture added to the first player, opened, measured, closed.
        await page.locator('.roster .team-card').first().click();
        await page.getByRole('button', { name: 'ビジュアル', exact: true }).click();
        await page.locator('.visual-tab input[type=file]').first().setInputFiles({ name: 'layout.png', mimeType: 'image/png', buffer: testPng() });
        await page.locator('.crop-layout').waitFor({ timeout: 60_000 });
        await page.locator('section:has(.crop-layout) > .toolbar button').first().click();
        // T21-02: a new picture opens at the UNLOCK tier, on the whole screen; a tap closes it.
        {
          const unlock = page.locator('.ceremony-unlock');
          await unlock.waitFor({ timeout: 60_000 });
          const whole = await page.evaluate(() => {
            const r = document.querySelector('.ceremony-unlock')?.getBoundingClientRect();
            return !!r && r.width >= innerWidth - 1 && r.height >= innerHeight - 1;
          });
          if (!whole) failures.push(`${v.name} unlock: not on the whole screen`);
          if (out) await page.screenshot({ path: join(out, `${v.name}-unlock.png`) });
          await unlock.click();
          await unlock.waitFor({ state: 'detached', timeout: 10_000 });
        }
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
        // The pictures' sheet (T12-14) closed too.
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }
      await open('学習', /^VOCABULARY/, /学習|語彙/);
      // T24-04: the screen opens on the training (with an open save); today's study is the link at the bottom.
      await page.locator('.training-start, .learn-other').first().waitFor({ timeout: 60_000 });
      // The assistant GM's note on the first visit, then a partner chosen (the first French speaker) so she stands beside the card.
      if ((await page.getByRole('button', { name: 'わかった' }).count()) > 0) await page.getByRole('button', { name: 'わかった' }).first().click();
      // The partner from the picker's sheet (T24-02): the first of the mains' face cards. On the training's
      // entrance (T24-04) the sheet opens from 「学習パートナーを選ぶ」 (none yet) or 「相手を変える」.
      const trainingPick = page.locator('.training-who.none button, .training-change');
      const pickedInTraining = (await page.locator('.training-start').count()) > 0 && (await trainingPick.count()) > 0;
      if (pickedInTraining) {
        await trainingPick.first().click();
        const first = page.locator('.partner-pick-sheet .partner-card');
        if (await first.first().waitFor({ timeout: 10_000 }).then(() => true, () => false)) {
          await page.waitForTimeout(400);
          await check('training-pick', false, v.name, v.layout);
          const pickRules = await page.evaluate(() => {
            const out: string[] = [];
            const sheet = document.querySelector('.partner-pick-sheet')!.getBoundingClientRect();
            if (sheet.top < -0.5 || sheet.bottom > window.innerHeight + 0.5) out.push(`the sheet off the screen (${Math.round(sheet.top)}–${Math.round(sheet.bottom)})`);
            const small = [...document.querySelectorAll('.partner-pick-sheet button')].filter((b) => b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().height < 43.5).length;
            if (small) out.push(`${small} buttons under 44px`);
            return out;
          });
          if (pickRules.length && v.phone) failures.push(`${v.name} training-pick: ${pickRules.join(', ')}`);
          await first.first().click();
        } else {
          failures.push(`${v.name} training-pick: no face cards`);
          await page.keyboard.press('Escape');
        }
        await page.waitForTimeout(500);
      }
      if ((await page.locator('.learn-normal-link').count()) > 0) {
        const linkLast = await page.evaluate(() => {
          const start = document.querySelector('.training-start');
          const kids = start ? [...start.children].filter((e) => !e.matches('.sheet-backdrop, [role=dialog]')) : [];
          return kids[kids.length - 1]?.classList.contains('learn-normal-link') ?? false;
        });
        if (!linkLast) failures.push(`${v.name} training-entrance: 「ふつうの学習（カードだけ）」 not at the bottom`);
        await page.locator('.learn-normal-link').click();
        await page.locator('.learn-other').waitFor({ timeout: 60_000 });
      }
      const partnerPick = page.locator('.partner .partner-pick');
      if (!pickedInTraining && (await partnerPick.count()) > 0) {
        await partnerPick.first().click();
        const first = page.locator('.partner-pick-sheet .partner-card');
        if (await first.first().waitFor({ timeout: 10_000 }).then(() => true, () => false)) await first.first().click();
        else await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      }
      await check('learning', false, v.name, v.layout, true);
      // The courses (T18-02): the start's one main step; 「ほかの学び方」 opens the other ways in a sheet.
      if ((await page.locator('.learn-courses .learn-course').count()) < 2) failures.push(`${v.name} learning: no 3/10 minute courses`);
      await page.locator('.learn-other').click();
      await page.locator('.learn-other-sheet').waitFor({ timeout: 60_000 });
      await check('learning-other', false, v.name, v.layout, true);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      // A session (T9-06): the recommended course, a card answered, then quit to the end screen.
      await page.locator('.learn-course').first().click();
      await page.locator('.learn-question').waitFor({ timeout: 60_000 });
      await check('learning-session', false, v.name, v.layout, true);
      await page.locator('.learn-choices button').first().click();
      await page.locator('.learn-feedback').waitFor({ timeout: 60_000 });
      await check('learning-answer', false, v.name, v.layout, true);
      // A message (T15-04): after every answer while the dev hook says so (an open save only).
      const messageHook = await page.evaluate(() => (globalThis as unknown as Record<string, Record<string, () => Promise<unknown>>>)['__etoileDev']?.['messagesNow']?.() ?? false);
      await page.locator('.learn-next').click();
      if (messageHook && !doc && (await page.locator('.message-card').waitFor({ timeout: 15_000 }).then(() => true, () => false))) {
        await check('learning-message', false, v.name, v.layout, true);
        await page.locator('.message-replies button').first().click();
        await page.locator('.message-result').waitFor({ timeout: 60_000 });
        await check('learning-message-answer', false, v.name, v.layout, true);
        await page.getByRole('button', { name: '学習にもどる' }).click();
        await page.locator('.learn-question').waitFor({ timeout: 60_000 });
      }
      if (messageHook) await page.evaluate(() => (globalThis as unknown as Record<string, Record<string, () => Promise<unknown>>>)['__etoileDev']?.['messagesOff']?.());
      await page.getByRole('button', { name: 'やめる' }).click();
      await page.locator('.learn-end').waitFor({ timeout: 60_000 });
      await check('learning-end', false, v.name, v.layout, true);
      await page.getByRole('button', { name: '学習の最初へ' }).click();
      // The study session (T17-08): the entrance, then a question and its answer, judged as the word
      // session (one screen on a phone, 44px, the answers above the tabbar); no photo is needed for its frame.
      const together = page.locator('.learn-twomodes .learn-mode-big.study');
      if (await together.waitFor({ timeout: 30_000 }).then(() => true, () => false)) {
        await together.click();
        await page.locator('.study-entrance').waitFor({ timeout: 60_000 });
        await check('study-entrance', false, v.name, v.layout);
        // T17-10: 「写真 n ＋」 beside each card, 44px; it opens her photos' sheet (a row a tier, 「＋」 44px).
        const small = await page.evaluate(() =>
          [...document.querySelectorAll('.study-entrance .study-card-photos')].map((e) => e.getBoundingClientRect()).filter((r) => r.height < 43.5).length,
        );
        if (small) failures.push(`${v.name} study-entrance: 「写真 n ＋」 under 44px (${small})`);
        const photosBtn = page.locator('.study-entrance .study-card-photos');
        if ((await photosBtn.count()) > 0) {
          await photosBtn.first().click();
          await page.locator('.study-photo-sheet .study-tier-row').first().waitFor({ timeout: 30_000 });
          await check('study-photo-sheet', false, v.name, v.layout);
          const plusSmall = await page.evaluate(() =>
            [...document.querySelectorAll('.study-photo-sheet .study-plus')].map((e) => e.getBoundingClientRect()).filter((r) => r.height < 43.5 || r.width < 43.5).length,
          );
          if (plusSmall) failures.push(`${v.name} study-photo-sheet: 「＋」 under 44px (${plusSmall})`);
          // T23-08: her four photos of four shapes, in the first tier (every scene's photo falls back to it).
          await page
            .locator('.study-photo-sheet .study-tier-row[data-tier="1"] input[type=file]')
            .setInputFiles(STUDY_SHAPES.map(([w, h, n]) => ({ name: `study_shape_${n.replace(':', 'x')}.png`, mimeType: 'image/png', buffer: testPng(w, h) })));
          const unlock = page.locator('.ceremony-unlock');
          if (await unlock.waitFor({ timeout: 30_000 }).then(() => true, () => false)) await unlock.click();
          await page.waitForTimeout(500);
          // T24-03: her training photos (9:16 and 2:3) and a clear image (9:16), for the training below.
          for (const [tier, shapes] of [
            [5, [STUDY_SHAPES[2], STUDY_SHAPES[0]]],
            [6, [STUDY_SHAPES[2]]],
          ] as const) {
            await page
              .locator(`.study-photo-sheet .study-tier-row[data-tier="${tier}"] input[type=file]`)
              .setInputFiles(shapes.map(([w, h, n]) => ({ name: `training_${tier}_${n.replace(':', 'x')}.png`, mimeType: 'image/png', buffer: testPng(w + tier, h) })));
            if (await unlock.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await unlock.click();
            await page.waitForTimeout(500);
          }
          await page.locator('.study-photo-sheet .sheet-foot button, .study-photo-sheet footer button').last().click();
          await page.locator('.study-photo-sheet').waitFor({ state: 'detached', timeout: 30_000 });
        } else failures.push(`${v.name} study-entrance: no 「写真 n ＋」`);
        // T23-08: short sessions (the development server's hook), so the toast and the last photo are reached.
        await page.evaluate(() => (globalThis as unknown as Record<string, Record<string, (n: number) => Promise<unknown>>>)['__etoileDev']?.['studyShort']?.(3));
        /** Her photo whole (T23-08): contained, not zoomed, inside its frame, above the word; the blurred copy behind; the card's top clear, the answers glass. */
        const photoWhole = async (at: string) => {
          const r = await page.evaluate(() => {
            const out: string[] = [];
            const img = document.querySelector<HTMLImageElement>('.study-session img.study-photo');
            if (!img || !img.naturalWidth) return { out: ['no photo'], info: null };
            const stage = document.querySelector('.study-stage')!.getBoundingClientRect();
            const box = img.getBoundingClientRect();
            const cs = getComputedStyle(img);
            if (cs.objectFit !== 'contain') out.push(`object-fit ${cs.objectFit}`);
            for (let e: Element | null = img; e && !e.classList.contains('study-session'); e = e.parentElement) {
              const tr = getComputedStyle(e).transform;
              if (tr === 'none') continue;
              const m = new DOMMatrix(tr);
              if (Math.hypot(m.a, m.b) > 1.001 || Math.hypot(m.c, m.d) > 1.001) out.push(`zoomed (${e.className})`);
            }
            const k = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
            const w = img.naturalWidth * k;
            const h = img.naturalHeight * k;
            const [px, py] = cs.objectPosition.split(' ').map((x) => parseFloat(x) / 100) as [number, number];
            const left = box.left + (box.width - w) * px;
            const top = box.top + (box.height - h) * py;
            if (left < stage.left - 0.5 || top < stage.top - 0.5 || left + w > stage.right + 0.5 || top + h > stage.bottom + 0.5) out.push('cut (outside its frame)');
            if (py < 0.999) out.push(`not at the frame's foot (${cs.objectPosition})`);
            const glass = document.querySelector('.study-glass');
            // T24-05: down to just above the answers' part (the white choices, the written answer); the
            // word above them lies on the photo's foot, over the shade.
            const answersEl = glass?.querySelector('.learn-answers') ?? null;
            const answersTop = answersEl ? answersEl.getBoundingClientRect().top : window.innerHeight;
            if (window.innerWidth <= 700 && answersEl && top + h > answersTop + 0.5) out.push(`over the answers (${Math.round(top + h)} > ${Math.round(answersTop)})`);
            if (window.innerWidth <= 700 && glass) {
              const shade = document.querySelector('.study-session .study-shade');
              const sh = shade?.getBoundingClientRect();
              const wordH = answersEl ? answersTop - glass.getBoundingClientRect().top : 0;
              if (!sh || getComputedStyle(shade!).display === 'none') out.push('no shade under the word');
              else if (Math.abs(sh.bottom - stage.bottom) > 1.5 || sh.height < wordH - 0.5) out.push(`the shade not under the word (${Math.round(sh.top)}–${Math.round(sh.bottom)}, the word ${Math.round(wordH)}px)`);
            }
            // The last photo's tap over it keeps no colour (with a mouse on it too).
            const fin = document.querySelector('.study-final');
            if (fin && (getComputedStyle(fin).backgroundColor !== 'rgba(0, 0, 0, 0)' || getComputedStyle(fin).backgroundImage !== 'none')) out.push('covered by the tap to finish');
            const blur = document.querySelector<HTMLImageElement>('.study-backdrop img.study-photo-blur');
            if (!blur || blur.src !== img.src) out.push('no blurred copy of the photo behind');
            if (glass) {
              const g = getComputedStyle(glass);
              if (g.backgroundColor !== 'rgba(0, 0, 0, 0)' || g.backdropFilter !== 'none') out.push('the card top is glass');
              const answers = glass.querySelector('.learn-choices, .learn-typed');
              if (answers && getComputedStyle(answers).backdropFilter === 'none') out.push('the answers are not glass');
            }
            return {
              out,
              info: {
                shape: `${img.naturalWidth}x${img.naturalHeight}`,
                frame: `${Math.round(stage.width)}x${Math.round(stage.height)}`,
                stage: [stage.left, stage.top, stage.right, stage.bottom],
                photo: `${Math.round(w)}x${Math.round(h)}`,
                top: Math.round(top - stage.top),
                side: Math.round(left - stage.left),
                // To the answers (portrait, while they are there; T24-05); none on the wide screen (the card is at the side).
                under: window.innerWidth <= 700 && answersEl ? Math.round(answersTop - (top + h)) : null,
              },
            };
          });
          if (r.out.length) failures.push(`${v.name} ${at}: her photo ${r.out.join(', ')}`);
          if (r.info) {
            // The shape by its ratio (the training's photos are a few px wider than the study's, T24-03).
            const [nw, nh] = r.info.shape.split('x').map(Number) as [number, number];
            const shape = STUDY_SHAPES.find(([w, h]) => Math.abs(w / h - nw / nh) < 0.02)?.[2] ?? r.info.shape;
            studyPhotos.push({ view: v.name, at, shape, frame: r.info.frame, photo: r.info.photo, top: r.info.top, side: r.info.side, under: r.info.under });
          }
          return r.info;
        };
        await page.locator('.study-card-pick').first().click();
        await page.locator('.study-session .learn-question').waitFor({ timeout: 60_000 });
        await page.waitForTimeout(400);
        await check('study-session', false, v.name, v.layout, true);
        const quizPhoto = await photoWhole('study-session');
        // T23-06: the session is the whole screen, only the photo and the quiz: the heading and the tabs are under it.
        const chrome = await page.evaluate(() => {
          const s = document.querySelector('.study-session')!.getBoundingClientRect();
          const out: string[] = [];
          if (s.top > 0.5 || s.left > 0.5 || s.bottom < window.innerHeight - 0.5 || s.right < window.innerWidth - 0.5) out.push(`not the whole screen (${Math.round(s.left)},${Math.round(s.top)} ${Math.round(s.width)}×${Math.round(s.height)})`);
          for (const sel of ['.topbar', '.tabbar', '.sidebar']) {
            const e = document.querySelector(sel);
            const r = e?.getBoundingClientRect();
            if (!e || !r || r.width === 0 || r.height === 0 || getComputedStyle(e).display === 'none') continue;
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (hit && !hit.closest('.study-session')) out.push(`${sel} shows`);
          }
          // T23-07 (portrait): her photo's frame ends above the card, and the card reaches the screen's right side.
          if (window.innerWidth <= 700) {
            const stage = document.querySelector('.study-stage')!.getBoundingClientRect();
            const glass = document.querySelector('.study-glass')!.getBoundingClientRect();
            // T24-05: the frame's foot just above the answers' part (the word lies on the photo).
            const answers = document.querySelector('.study-glass .learn-answers')?.getBoundingClientRect();
            if (!answers) out.push('no answers part (.learn-answers)');
            else if (stage.bottom > answers.top + 0.5) out.push(`the photo under the answers (${Math.round(stage.bottom)} > ${Math.round(answers.top)})`);
            else if (answers.top - stage.bottom > 12) out.push(`the photo short of the answers (${Math.round(answers.top - stage.bottom)}px)`);
            if (glass.right < window.innerWidth - 16) out.push(`the card short of the right side (${Math.round(glass.right)} of ${window.innerWidth})`);
          }
          return out;
        });
        if (chrome.length) failures.push(`${v.name} study-session: ${chrome.join(', ')}`);
        // T17-09 (docs/06 §4.15): the card at most about 40% of a portrait screen; after a right answer
        // nothing over the photo (no explanation, no 「次へ」); a miss is one line of 56px at most.
        const portrait = v.layout === 'portrait';
        const cardTall = () => page.evaluate(() => (document.querySelector('.study-glass')?.getBoundingClientRect().height ?? 0) / window.innerHeight);
        const tooTall = (at: string, r: number) => portrait && r > 0.42 && failures.push(`${v.name} ${at}: the card is ${Math.round(r * 100)}% of the screen's height (about 40% at most)`);
        tooTall('study-session', await cardTall());
        const right = page.locator('.study-session .learn-choices button[data-dev-right]');
        const choices = page.locator('.study-session .learn-choices button');
        if ((await right.count()) > 0) await right.first().click();
        else if ((await choices.count()) > 0) await choices.first().click();
        else {
          await page.locator('.study-session .learn-typed input').fill('x');
          await page.keyboard.press('Enter');
        }
        await page.locator('.study-session .learn-question.answered').waitFor({ timeout: 60_000 });
        const over = await page.evaluate(() => ['.learn-feedback', '.learn-next', '.study-bubble'].filter((sel) => document.querySelector(`.study-session ${sel}`) !== null));
        if (over.length) failures.push(`${v.name} study-answer: over the photo after the answer: ${over.join(', ')}`);
        tooTall('study-answer', await cardTall());
        await page.waitForTimeout(300); // the photo's shake (at most 400 ms) is over
        await check('study-answer', false, v.name, v.layout, true);
        // The one line of a miss: a wrong choice on the next question (or the line already there).
        await page.waitForTimeout(800);
        if ((await page.locator('.study-session .study-wrong').count()) === 0) {
          const wrong = page.locator('.study-session .learn-choices button:not([data-dev-right])');
          if ((await wrong.count()) > 0) await wrong.first().click();
          else await page.locator('.study-session .learn-giveup').click();
        }
        const line = page.locator('.study-session .study-wrong');
        if (await line.waitFor({ timeout: 30_000 }).then(() => true, () => false)) {
          const h = await page.evaluate(() => document.querySelector('.study-session .study-wrong')?.getBoundingClientRect().height ?? 0);
          if (h > 56.5) failures.push(`${v.name} study-wrong: the answer's line is ${Math.round(h)}px (56px at most)`);
          await check('study-wrong', false, v.name, v.layout, true);
          await page.waitForTimeout(300);
          await line.click();
        } else failures.push(`${v.name} study-wrong: no line of the answer after a miss`);
        // T23-08: on to the toast and the last photo (3 cards and the missed one again): her photo where it was, whole.
        const toastUp = async () => (await page.locator('.study-session .study-toast').count()) > 0;
        for (let i = 0; i < 12 && !(await toastUp()); i++) {
          const q = page.locator('.study-session .learn-question:not(.answered)');
          if (!(await q.waitFor({ timeout: 5_000 }).then(() => true, () => false))) continue;
          const good = page.locator('.study-session .learn-choices button[data-dev-right]');
          if ((await good.count()) > 0) await good.first().click();
          else {
            await page.locator('.study-session .learn-typed input').fill('x');
            await page.keyboard.press('Enter');
            const miss = page.locator('.study-session .study-wrong');
            if (await miss.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await miss.click();
          }
          // The toast stays 1.5 s: on as soon as the next question or the toast is up.
          for (let k = 0; k < 20; k++) {
            await page.waitForTimeout(150);
            if ((await toastUp()) || (await q.count()) > 0) break;
          }
        }
        const sameFrame = (at: string, info: Awaited<ReturnType<typeof photoWhole>>) => {
          if (!quizPhoto || !info) return;
          const moved = info.stage.some((x, i) => Math.abs(x - quizPhoto.stage[i]!) > 1);
          if (moved) failures.push(`${v.name} ${at}: her photo's frame moved from the questions' (${quizPhoto.frame} → ${info.frame})`);
        };
        if (await page.locator('.study-session .study-toast').waitFor({ timeout: 30_000 }).then(() => true, () => false)) {
          await page.waitForTimeout(200);
          sameFrame('study-toast', await photoWhole('study-toast'));
          // The toast goes on to the last photo by itself (TOAST_MS).
          await page.locator('.study-session .study-final').waitFor({ timeout: 30_000 });
          await page.locator('.study-session .study-final').hover();
          await page.waitForTimeout(900);
          sameFrame('study-final', await photoWhole('study-final'));
          await page.locator('.study-session .study-final').click();
        } else {
          failures.push(`${v.name} study: no toast after the short session`);
          await page.locator('.study-quit').click().catch(() => undefined);
        }
        const backToStudy = async () => {
          if (await page.locator('.study-entrance').waitFor({ timeout: 10_000 }).then(() => true, () => false)) return;
          await open('学習', /^VOCABULARY/, /学習|語彙/);
          await page.locator('.learn-twomodes .learn-mode-big.study').click({ timeout: 30_000 });
          await page.locator('.study-entrance').waitFor({ timeout: 30_000 });
        };
        await backToStudy();
        // T23-08: each of the four shapes in a session of its own (a session starts on a photo not seen yet);
        // T24-05: each one under a question (the frame down to the answers), not only at the toast or the end.
        const asked = () => new Set(studyPhotos.filter((x) => x.view === v.name && /session|shape/.test(x.at)).map((x) => x.shape)).size;
        for (let i = 0; i < 8 && asked() < STUDY_SHAPES.length; i++) {
          await page.locator('.study-card-pick').first().click();
          await page.locator('.study-session .learn-question').waitFor({ timeout: 60_000 });
          await page.waitForTimeout(500);
          await photoWhole('study-shape');
          await page.locator('.study-quit').click();
          await backToStudy();
        }
        if (asked() < STUDY_SHAPES.length) failures.push(`${v.name} study: her photo seen under a question in ${asked()} of ${STUDY_SHAPES.length} shapes`);
        await page.evaluate(() => (globalThis as unknown as Record<string, Record<string, (n: number) => Promise<unknown>>>)['__etoileDev']?.['studyShort']?.(0));
        // The training (T24-03, docs/06 §4.15): the study's stage, calmer. Her training photo whole above the
        // word, the thin bar under 「やめる」; the clear image in the same frame, 「今日はここまで」 the one main step.
        const trainingBtn = page.locator('.learn-twomodes .learn-mode-big.training');
        if (await trainingBtn.waitFor({ timeout: 30_000 }).then(() => true, () => false)) {
          await trainingBtn.click();
          await page.locator('.training-start').waitFor({ timeout: 60_000 });
          await check('training-entrance', false, v.name, v.layout, true);
          // T24-04: one main step (the recommended course), the two big buttons, today's study a link at the bottom.
          const entrance = await page.evaluate(() => {
            const out: string[] = [];
            const start = document.querySelector('.training-start')!;
            const primaries = [...start.querySelectorAll('.primary')].filter((b) => !b.closest('[role=dialog]')).length;
            if (primaries !== 1) out.push(`${primaries} primary buttons`);
            const big = [...start.querySelectorAll('.learn-mode-big')].map((b) => b.textContent);
            if (big[0] !== 'トレーニング' || big.length > 2) out.push(`big buttons ${big.join('/')}`);
            if (start.querySelector('.learn-mode-big.training')?.getAttribute('aria-pressed') !== 'true') out.push('the training not chosen');
            if (!start.querySelector('.learn-pace')) out.push('no pace line');
            const link = start.querySelector('.learn-normal-link')?.getBoundingClientRect();
            if (!link) out.push('no 「ふつうの学習（カードだけ）」');
            else if (link.height < 43.5) out.push(`the link under 44px (${Math.round(link.height)})`);
            return out;
          });
          if (entrance.length) failures.push(`${v.name} training-entrance: ${entrance.join(', ')}`);
          const course = page.locator('.training-start .learn-course');
          if (await course.first().waitFor({ timeout: 30_000 }).then(() => true, () => false)) {
            await course.first().click();
            await page.locator('.study-session.training .learn-question').waitFor({ timeout: 60_000 });
            await page.waitForTimeout(1200); // the first photo's fade
            await check('training-session', false, v.name, v.layout, true);
            const trainingPhoto = await photoWhole('training-session');
            if (!trainingPhoto) failures.push(`${v.name} training-session: no training photo of her`);
            const bar = await page.evaluate(() => {
              const out: string[] = [];
              const s = document.querySelector('.study-session.training')!.getBoundingClientRect();
              if (s.top > 0.5 || s.left > 0.5 || s.bottom < window.innerHeight - 0.5 || s.right < window.innerWidth - 0.5) out.push('not the whole screen');
              const top = document.querySelector('.study-session.training .study-top')?.getBoundingClientRect();
              const b = document.querySelector('.study-session.training .training-bar')?.getBoundingClientRect();
              if (!top || !b) out.push('no bar under 「やめる」');
              else if (b.top < top.bottom - 0.5 || b.top - top.bottom > 16) out.push(`the bar not just under 「やめる」 (${Math.round(b.top - top.bottom)}px)`);
              for (const sel of ['.study-gauge', '.study-flash', '.study-toast']) if (document.querySelector(`.study-session.training ${sel}`)) out.push(`${sel} shows`);
              if (window.innerWidth <= 700) {
                const stage = document.querySelector('.study-session.training .study-stage')!.getBoundingClientRect();
                // T24-05: the frame's foot just above the answers' part, as in the study.
                const answers = document.querySelector('.study-session.training .study-glass .learn-answers')?.getBoundingClientRect();
                if (!answers) out.push('no answers part (.learn-answers)');
                else if (stage.bottom > answers.top + 0.5) out.push(`the photo under the answers (${Math.round(stage.bottom)} > ${Math.round(answers.top)})`);
                else if (answers.top - stage.bottom > 12) out.push(`the photo short of the answers (${Math.round(answers.top - stage.bottom)}px)`);
              }
              return out;
            });
            if (bar.length) failures.push(`${v.name} training-session: ${bar.join(', ')}`);
            // One right answer, then 「やめる」: the clear.
            const good = page.locator('.study-session.training .learn-choices button[data-dev-right]');
            if ((await good.count()) > 0) {
              await good.first().click();
              await page.locator('.study-session.training .learn-question:not(.answered)').waitFor({ timeout: 10_000 }).catch(() => undefined);
            }
            await page.locator('.study-session.training .study-quit').click();
            await page.locator('.study-session.training .training-clear').waitFor({ timeout: 30_000 });
            await page.waitForTimeout(1200); // the clear image's fade
            await check('training-clear', false, v.name, v.layout, true);
            const clearPhoto = await photoWhole('training-clear');
            if (trainingPhoto && clearPhoto && clearPhoto.stage.some((x, i) => Math.abs(x - trainingPhoto.stage[i]!) > 1)) failures.push(`${v.name} training-clear: her photo's frame moved (${trainingPhoto.frame} → ${clearPhoto.frame})`);
            const clear = await page.evaluate(() => {
              const out: string[] = [];
              const panel = document.querySelector('.training-clear')!.getBoundingClientRect();
              if (panel.bottom > window.innerHeight + 0.5 || panel.top < -0.5) out.push(`the panel off the screen (${Math.round(panel.top)}–${Math.round(panel.bottom)})`);
              const primaries = document.querySelectorAll('.training-clear .primary').length;
              if (primaries !== 1) out.push(`${primaries} primary buttons`);
              const small = [...document.querySelectorAll('.training-clear button')].filter((b) => b.getBoundingClientRect().height < 43.5).length;
              if (small) out.push(`${small} buttons under 44px`);
              return out;
            });
            if (clear.length) failures.push(`${v.name} training-clear: ${clear.join(', ')}`);
            // 「もう少し続ける」 (the next course; the day does not end here), then 「やめる」 with no answer: back.
            await page.getByRole('button', { name: 'もう少し続ける' }).click();
            await page.locator('.study-session.training .learn-question').waitFor({ timeout: 60_000 });
            await page.locator('.study-session.training .study-quit').click();
            await page.locator('.training-start').waitFor({ timeout: 30_000 });
          } else failures.push(`${v.name} training-entrance: no course`);
          await page.locator('.learn-normal-link').click();
          await page.locator('.learn-other').waitFor({ timeout: 60_000 });
        } else failures.push(`${v.name} training: no 「トレーニング」 button`);
      } else failures.push(`${v.name} study: no 「ふたりきりの勉強会」 button`);
      // The Paris map (T15-06): the tab, then a district's words in its sheet.
      await page.getByRole('tab', { name: 'パリの地図' }).click();
      await page.locator('.paris-row').first().waitFor({ timeout: 60_000 });
      await check('paris-map', false, v.name, v.layout, true);
      await page.locator('.paris-row.locked').first().click();
      await page.locator('.paris-sheet').waitFor({ timeout: 60_000 });
      await check('paris-district', false, v.name, v.layout, true);
      await page.locator('.paris-sheet .sheet-close').click();
      await page.getByRole('tab', { name: '学習' }).click();
      if (!doc) {
        // Collab (T12-08–T12-10, ADR-016): a ticket given by the dev server's hook (`src/dev/hooks.ts`),
        // its three cards turned, a request made (its sheet), a picture taken in, the list of requests,
        // today's picture big, and the album's collab tab.
        const dev = (f: string) => page.evaluate((name) => (globalThis as unknown as Record<string, Record<string, (n?: number) => Promise<unknown>>>)['__etoileDev']?.[name]?.(1), f);
        await dev('grantCollabTickets');
        await open('試合', /^MATCHES/, '日程と結果');
        await open('学習', /^VOCABULARY/, /学習|語彙/);
        await normalStudy();
        await page.getByRole('button', { name: '依頼券を使う' }).click({ timeout: 60_000 });
        await page.getByRole('button', { name: 'めくる' }).click({ timeout: 60_000 });
        await page.waitForTimeout(900);
        await check('collab-cards', false, v.name, v.layout, true);
        await page.locator('.collab-card').first().click();
        await page.getByRole('button', { name: 'この案で依頼書を作る' }).click();
        await page.getByRole('dialog', { name: 'コラボ依頼書' }).waitFor({ timeout: 60_000 });
        await check('collab-sheet', false, v.name, v.layout, true);
        await page.locator('.collab-sheet input[type=file]').setInputFiles({ name: 'collab_1.png', mimeType: 'image/png', buffer: testPng() });
        await page.locator('.ceremony-unlock').click({ timeout: 60_000 });
        await page.locator('.collab-sheet-art').waitFor({ timeout: 60_000 });
        await check('collab-sheet-art', false, v.name, v.layout, true);
        await page.getByRole('button', { name: '閉じる' }).last().click();
        await page.getByRole('button', { name: /^依頼書 \d+件$/ }).click();
        await page.getByRole('dialog', { name: 'コラボ依頼書の一覧' }).waitFor({ timeout: 60_000 });
        await check('collab-requests', false, v.name, v.layout, true);
        await page.locator('.collab-draw-actions button').last().click();
        await dev('pickCollabToday');
        await open('試合', /^MATCHES/, '日程と結果');
        await open('学習', /^VOCABULARY/, /学習|語彙/);
        await normalStudy();
        await page.locator('.learn-today-open').click({ timeout: 60_000 });
        await page.locator('.collab-today').waitFor({ timeout: 60_000 });
        await check('collab-today', false, v.name, v.layout, true);
        await page.locator('.collab-today button').last().click();
        if (v.layout === 'portrait') {
          await page.locator('.tabbar button', { hasText: /^他$/ }).click();
          await page.locator('.sidebar button:not([disabled])', { hasText: /^CHARACTERS/ }).first().click();
        } else await page.getByRole('button', { name: /^CHARACTERS/ }).first().click();
        await page.waitForTimeout(600);
        await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.main [role=tab]')].find((e) => e.textContent?.trim() === 'アルバム・回想')?.click());
        await page.waitForTimeout(400);
        // The character book first (T21-01): the cards, then one main's sheet.
        await page.locator('.book-card').first().waitFor({ timeout: 60_000 });
        await check('album-book', false, v.name, v.layout, true);
        await page.locator('.book-card').first().click();
        await page.locator('.book-sheet').waitFor({ timeout: 60_000 });
        await check('album-book-sheet', false, v.name, v.layout, true);
        await page.getByRole('button', { name: '閉じる' }).last().click();
        await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.album [role=tab]')].find((e) => e.textContent?.trim() === 'コラボ')?.click());
        await page.locator('.album-count').waitFor({ timeout: 60_000 });
        await check('album-collab', false, v.name, v.layout, true);
        // The relation map (T22-02): the first main's profile, then her sheet.
        await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.main [role=tab]')].find((e) => e.textContent?.trim() === '一覧')?.click());
        await page.locator('.character-grid button').first().click({ timeout: 60_000 });
        await page.locator('.character-relations').click({ timeout: 60_000 });
        await page.locator('.relation-sheet').waitFor({ timeout: 60_000 });
        await check('relation-sheet', false, v.name, v.layout, true);
        await page.getByRole('button', { name: '閉じる' }).last().click();
      }
      await open('試合', /^MATCHES/, '日程と結果');
      await check('matches', false);
      await open('ホーム', /^DASHBOARD/, '舞台');
      await check('stage-again', true);
      // An event (or what came of a plain talk) in the dialogue box (T6-09): a talk on the first night.
      for (let i = 0; i < 4 && (await page.locator('.event-dialogue').count()) === 0; i++) {
        // T25-01: the talk tile has its preview under the word; 「次へ」・「休む」 are beside the main button.
        const talk = page.locator('.stage-commands button:not([disabled])', { hasText: /^(会話|短い会話)( |$)/ });
        if ((await talk.count()) > 0) await talk.click();
        else await page.locator('.stage .home-rest').click();
        await page.waitForTimeout(500);
      }
      await page.locator('.event-dialogue').waitFor({ timeout: 60_000 });
      await check('event', true);
      for (let i = 0; i < 12 && (await page.locator('.event-dialogue .choices button').count()) > 0; i++) {
        await page.locator('.event-dialogue .choices button').first().click();
        await page.waitForTimeout(300);
      }
      // A scene locked on the stage (T15-03): the bubble under her line keeps the home one screen.
      const devCall = (f: string) => page.evaluate((name) => (globalThis as unknown as Record<string, Record<string, () => Promise<unknown>>>)['__etoileDev']?.[name]?.() ?? false, f);
      // What came of the event and the assistant's guide are read to their end first (the bubble shows on her plain line).
      for (let i = 0; i < 40; i++) {
        const more = await page.evaluate(() => {
          const box = document.querySelector('.stage-dialogue:not(.home-talk)');
          const b = box?.querySelector<HTMLButtonElement>('.event-more') ?? [...(box?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((x) => /^(閉じる|続ける|次へ|はじめる|わかった)/.test(x.textContent?.trim() ?? '')) ?? box?.querySelector<HTMLButtonElement>('.choices button');
          b?.click();
          return Boolean(b);
        });
        if (!more) break;
        await page.waitForTimeout(250);
      }
      if (await devCall('lockScene')) {
        // With a promise too (T15-04): the bubble and the promise's card under her line.
        const promised = await devCall('addPromise');
        await open('試合', /^MATCHES/, '日程と結果');
        await open('ホーム', /^DASHBOARD/, '舞台');
        await page.locator('.locked-scene').waitFor({ timeout: 60_000 });
        if (promised) await page.locator('.promise-card').waitFor({ timeout: 60_000 });
        await check('stage-locked', true);
        // Pressing it starts the short study (T15-03; wired to the home in T15-06); 「終える」 leaves it locked.
        await page.locator('.locked-scene').click();
        await page.locator('.quick-study').waitFor({ timeout: 60_000 });
        await page.locator('.quick-study .learn-quit').click();
        await page.locator('.quick-study').waitFor({ state: 'detached', timeout: 60_000 });
        await devCall('clearScenes');
        await devCall('clearPromises');
        await open('試合', /^MATCHES/, '日程と結果');
        await open('ホーム', /^DASHBOARD/, '舞台');
      }
      // A decision card (T21-06): the tag on the home and its three choices (the save is put back after).
      if (await devCall('decisionNow')) {
        await open('試合', /^MATCHES/, '日程と結果');
        await open('ホーム', /^DASHBOARD/, '舞台');
        await page.locator('.home-decision').waitFor({ timeout: 60_000 });
        await page.locator('.home-decision').click();
        await page.locator('.decision-sheet .ds-choice').first().waitFor({ timeout: 60_000 });
        await check('decision', false);
        await page.locator('.decision-sheet .sheet-close').click();
        await page.locator('.decision-sheet').waitFor({ state: 'detached', timeout: 30_000 });
        await devCall('decisionOff');
        await open('試合', /^MATCHES/, '日程と結果');
        await open('ホーム', /^DASHBOARD/, '舞台');
      }
      // The resource screen from the home's topic count (T22-04), on the home out of an event.
      if (await page.locator('button.topic-count').first().isVisible()) {
        await page.locator('button.topic-count').first().click();
        await page.locator('.resources-list').waitFor({ timeout: 60_000 });
        await check('resources-sheet', false, v.name, v.layout, true);
        await page.getByRole('button', { name: '閉じる' }).last().click();
      } else console.log(`(no topic count on the home: ${v.name})`);
      if (v.phone) {
        // The phone tour (T10-02, ADR-015, T12-18): every section of the menu, the tabs in it, and a player's detail.
        const sections = ['DASHBOARD', 'ROSTER', 'PLAYERS', 'TACTICS', 'TRAINING', 'MATCHES', 'LEAGUE', 'SCOUTING', 'CONTRACTS', 'FINANCE', 'CHARACTERS', 'VOCABULARY', 'HISTORY', 'SETTINGS'];
        for (const sec of sections) {
          await page.locator('.tabbar button', { hasText: /^他$/ }).click();
          const item = page.locator('.sidebar button:not([disabled])', { hasText: new RegExp(`^${sec}`) });
          if ((await item.count()) === 0) {
            await page.locator('.tabbar button', { hasText: /^他$/ }).click();
            continue;
          }
          await item.first().click();
          await page.waitForTimeout(600);
          // The assistant GM's note on a first visit is read first.
          for (let i = 0; i < 4; i++) {
            const read = await page.evaluate(() => {
              const b = document.querySelector<HTMLButtonElement>('.guide-card .choices button, .guide-dialogue .choices button');
              b?.click();
              return Boolean(b);
            });
            if (!read) break;
            await page.waitForTimeout(200);
          }
          await record(sec);
          const tabs: string[] = await page.evaluate(() =>
            [...document.querySelectorAll('.main [role=tab]:not([disabled])')].map((e) => e.textContent?.trim() ?? '').filter(Boolean),
          );
          // Tabs are clicked in the page (one behind the tabs or off a page is still a screen to check).
          const clickTab = (sel: string, i: number) =>
            page.evaluate(([q, n]) => document.querySelectorAll<HTMLElement>(q)[n]?.click(), [sel, i] as const);
          const clickNamed = (sel: string, text: string) =>
            page.evaluate(([q, x]) => [...document.querySelectorAll<HTMLElement>(q)].find((e) => e.textContent?.trim() === x)?.click(), [sel, text] as const);
          for (let i = 1; i < tabs.length; i++) {
            await clickNamed('.main [role=tab]:not([disabled])', tabs[i]!);
            await record(`${sec}/${tabs[i]}`);
          }
          if (sec === 'CHARACTERS') {
            // A character's profile (T10-04), its tabs and back.
            await clickTab('.main [role=tab]', 0);
            await page.waitForTimeout(300);
            if (await page.evaluate(() => Boolean(document.querySelector<HTMLElement>('.main button.character-card')))) {
              await clickTab('.main button.character-card', 0);
              await record('CHARACTERS/profile');
              const ctabs: string[] = await page.evaluate(() =>
                [...document.querySelectorAll('.main [role=tab]:not([disabled])')].map((e) => e.textContent?.trim() ?? '').filter(Boolean),
              );
              for (let i = 1; i < ctabs.length; i++) {
                await clickNamed('.main [role=tab]:not([disabled])', ctabs[i]!);
                await record(`CHARACTERS/profile/${ctabs[i]}`);
              }
            }
          }
          if (sec === 'SETTINGS') {
            // The 「素材」 screen (AS-13b): every kind's tab, a cell's screen, a page of places.
            if (await page.evaluate(() => Boolean(document.querySelector<HTMLElement>('.main .settings-assets')))) {
              await clickTab('.main .settings-assets', 0);
              await page.locator('.asset-lib').waitFor({ timeout: 30_000 });
              await record('SETTINGS/assets');
              for (const k of ['BGM', 'ジングル', '演出動画', '背景']) {
                await clickNamed('.asset-lib [role=tab]', k);
                if (k !== '背景') await record(`SETTINGS/assets/${k}`);
              }
              await clickTab('.asset-lib .asset-cell', 0);
              await page.locator('.asset-key-sheet').waitFor({ timeout: 10_000 });
              await record('SETTINGS/assets/cell');
              await page.keyboard.press('Escape');
              await page.waitForTimeout(300);
              await clickTab('.asset-lib .asset-group', 0);
              await clickNamed('.ds-pick-list [role=radio]', '外出');
              await page.waitForTimeout(300);
              await record('SETTINGS/assets/outing');
            }
          }
          if (sec === 'ROSTER') {
            await clickTab('.main [role=tab]', 0);
            // A main character's page (her pair word book is on the profile, T15-07).
            const mainCard = page.locator('.roster .team-card.main').first();
            const link = (await mainCard.count()) > 0 ? mainCard : page.locator('.roster .team-card').first();
            if ((await link.count()) > 0) {
              await link.click();
              await record('ROSTER/player');
              const ptabs: string[] = await page.evaluate(() =>
                [...document.querySelectorAll('.player-detail .cd-tabs [role=radio]:not([disabled])')].map((e) => e.textContent?.trim() ?? '').filter(Boolean),
              );
              for (let i = 1; i < ptabs.length; i++) {
                await clickNamed('.player-detail .cd-tabs [role=radio]:not([disabled])', ptabs[i]!);
                await record(`ROSTER/player/${ptabs[i]}`);
              }
              const book = page.locator('.player-detail .cd-more', { hasText: 'ふたりの単語帳' });
              if ((await book.count()) > 0) {
                await book.first().click();
                await page.locator('.pair-sheet').waitFor({ timeout: 30_000 });
                await record('ROSTER/player/pairWords');
                await page.locator('.pair-sheet .sheet-close').click();
                await page.waitForTimeout(250);
              }
            }
          }
        }
        // The help and the glossary (T10-04).
        await page.locator('.help-button').first().click();
        await page.locator('.help-panel').waitFor({ timeout: 60_000 });
        await record('help');
        await clickText('.help-panel [role=tab]', '用語集');
        await record('help/glossary');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        await page.locator('.tabbar button', { hasText: /^ホーム$/ }).click();
      }
      if (v.match || doc) {
        // The match viewer: on through the off-season to week 1, watched on the portrait screen, then turned.
        // What is said on the stage is read through first (the commands step aside meanwhile, T11-01).
        for (let i = 0; i < 30 && (await page.locator('.stage.talking .stage-dialogue .choices button').count()) > 0; i++) {
          await page.locator('.stage-dialogue .choices button').first().click();
          await page.waitForTimeout(250);
        }
        await page.getByRole('button', { name: 'チームの状況' }).click();
        let grew = false;
        // 「今週の成長」 after a week with practice (T10-08): checked once, then shown whole and closed.
        let resulted = false;
        const growth = async () => {
          // The practice day's result (T12-13): checked once, then 「次へ」.
          if ((await page.locator('.practice-result').count()) > 0) {
            if (!resulted) {
              resulted = true;
              await page.waitForTimeout(900);
              await record('practice-result');
              if (out) await page.screenshot({ path: join(out, `${v.name}-practice-result.png`) });
            }
            await clickText('.practice-result .result-foot button', '次へ');
            await page.waitForTimeout(300);
          }
          if ((await page.locator('.week-growth').count()) === 0) return;
          await clickText('.week-growth .sheet-foot button', 'まとめて見る');
          if (!grew) {
            grew = true;
            await record('week-growth');
            if (out) await page.screenshot({ path: join(out, `${v.name}-week-growth.png`) });
          }
          await clickText('.week-growth .sheet-foot button', 'OK');
          await page.waitForTimeout(300);
        };
        // 「観戦する」 once it can be pressed: the growth panel can open late over it (the week's work ends after the click).
        const toWatch = async () => {
          for (let i = 0; i < 240; i++) {
            await growth();
            const b = page.getByRole('button', { name: '観戦する' });
            if ((await page.locator('.week-growth, .practice-result').count()) === 0 && (await b.count()) > 0 && (await b.first().isEnabled())) {
              await b.first().click();
              // 「今日の鍵」 (T20-01): checked as a screen, then the coach's card.
              await page.locator('.match-keys').waitFor({ timeout: 60_000 });
              await check('match-keys', false);
              await page.locator('.match-key-card').first().click();
              return;
            }
            await page.waitForTimeout(500);
          }
          throw new Error('「観戦する」 never became pressable');
        };
        for (let i = 0; i < 9; i++) {
          await page.getByRole('button', { name: /^次へ進む/ }).click({ timeout: 120_000 });
          await page.waitForTimeout(500);
          await growth();
        }
        await toWatch();
        await page.getByRole('region', { name: '試合観戦' }).waitFor({ timeout: 120_000 });
        await check('match', false);
        if (v.phone) {
          // To the final score and the report (T10-04), then back to the viewer to turn the screen.
          // On to the end: the halftime panel stops it once.
          // The viewer playing (T10-09): the guide over it, then this play and the commentary.
          await clickText('button', '×4');
          await page.waitForTimeout(2500);
          await record('match-viewer');
          await clickText('.guide-card button', 'わかった');
          await clickText('.match-panes button', '実況');
          await record('match-viewer/log');
          await clickText('.match-panes button', 'このプレー');
          await record('match-viewer/play');
          let half = false;
          for (let i = 0; i < 240 && (await page.getByRole('button', { name: '試合結果を見る' }).count()) === 0; i++) {
            if (!half && (await page.getByRole('region', { name: 'ハーフタイム' }).count()) > 0) {
              half = true;
              await record('match-halftime');
            }
            await clickText('button', '後半へ');
            await clickText('button', '結果だけ見る');
            await page.waitForTimeout(500);
          }
          await record('match-final');
          await page.getByRole('button', { name: '試合結果を見る' }).click({ timeout: 60_000 });
          await page.waitForTimeout(600);
          await record('match-report');
          const rtabs: string[] = await page.evaluate(() =>
            [...document.querySelectorAll('.main [role=tab]:not([disabled])')].map((e) => e.textContent?.trim() ?? '').filter(Boolean),
          );
          for (let i = 1; i < rtabs.length; i++) {
            await clickText('.main [role=tab]:not([disabled])', rtabs[i]!);
            await record(`match-report/${rtabs[i]}`);
          }
          // On to the next week: the first growth of the season by week 1 → 2 at the latest (T10-08;
          // since T12-04 the preseason's week can already bring one).
          await page.locator('.tabbar button', { hasText: /^ホーム$/ }).click();
          {
            // The press conference after the game (T15-09): its card on the home (after the game night's
            // scene, if one plays), the sheet, and a question answered.
            for (let i = 0; i < 40 && !(await page.locator('.press-card').count()); i++) {
              await page.evaluate(() => {
                const box = document.querySelector('.stage-dialogue:not(.home-talk)');
                const b = box?.querySelector<HTMLButtonElement>('.event-more') ?? [...(box?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((x) => /^(閉じる|続ける|次へ|はじめる|わかった)/.test(x.textContent?.trim() ?? '')) ?? box?.querySelector<HTMLButtonElement>('.choices button');
                b?.click();
              });
              await page.waitForTimeout(300);
            }
            if (await page.locator('.press-card').count()) {
              await check('stage-press', true);
              await page.locator('.press-card').click();
              await page.locator('.press-sheet').waitFor({ timeout: 30_000 });
              await check('press', false);
              await page.locator('.press-answer').first().click();
              await check('press-answered', false);
              await page.locator('.press-sheet .sheet-close').click();
              await page.locator('.press-sheet').waitFor({ state: 'detached', timeout: 30_000 });
            } else failures.push(`${v.name}: no press conference card after week 1`);
          }
          await page.evaluate(() => { const b = document.querySelector<HTMLElement>('.home-status'); b?.click(); return Boolean(b); });
          await page.getByRole('button', { name: /^次へ進む/ }).click({ timeout: 120_000 });
          if (!grew) await page.locator('.week-growth').waitFor({ timeout: 120_000 }).catch(() => {});
          await growth();
          if (!grew) failures.push(`${v.name}: 「今週の成長」 did not come after week 1`);
          await toWatch();
          await page.getByRole('region', { name: '試合観戦' }).waitFor({ timeout: 120_000 });
        }
        await page.setViewportSize({ width: 1280, height: 800 });
        await check('match', false, `${v.name}-turned`, 'landscape');
      }
    }
    await backgrounds(browser, url, failures);
  } finally {
    await browser.close();
    await server.close();
  }
  const bad = scrollFound.filter((x) => x.found.length);
  if (scrollReport) {
    const { writeFileSync } = await import('node:fs');
    const lines = [
      '# 縦画面の違反（layout-check、ADR-015・T12-18：横のはみ出し・44px・1画面の4画面）',
      '',
      `画面の数：${scrollFound.length}、違反のある画面：${bad.length}`,
      '',
      '| 機種 | 画面 | 違反 |',
      '|---|---|---|',
      ...bad.map((x) => `| ${x.view} | ${x.where} | ${x.found.slice(0, 6).join('<br>')}${x.found.length > 6 ? `<br>…ほか${x.found.length - 6}` : ''} |`),
      '',
    ];
    writeFileSync(scrollReport, lines.join('\n'));
  }
  // T25-01: the home's picture on each screen (the first home out of the guide).
  const homePics = pictureSizes.filter((x, i, all) => all.findIndex((y) => y.view === x.view) === i);
  if (homePics.length) console.log(`the home's picture (T25-01): ${homePics.map((x) => `${x.view} ${x.w}×${x.h}`).join(', ')}`);
  if (scrollFound.length) console.log(`${bad.length ? '•' : '✓'} no sideways, 44 px, one screen where it must be: ${bad.length} of ${scrollFound.length} phone screens go sideways, have a small target or overflow a one-screen screen`);
  if (strictScroll) for (const x of bad) failures.push(`${x.view} ${x.where}: ${x.found.join(' / ')}`);
  // The screen rules (T18-04): the reworked screens fail; the report lists every screen's.
  if (rulesFound.length) {
    const { mkdirSync, writeFileSync: write } = await import('node:fs');
    const verdict = judgeRules(rulesFound, rulesCfg);
    // reports/ is not in the repository (.gitignore): made on a fresh clone.
    mkdirSync(join(root, '..', '..', 'reports'), { recursive: true });
    write(join(root, '..', '..', 'reports', 'screen-rules.md'), verdict.report.join('\n'));
    const left = rulesFound.reduce((n, x) => n + x.found.length, 0) - verdict.failures.length;
    console.log(`${verdict.failures.length ? '✗' : '✓'} the screen rules: ${verdict.failures.length} on the reworked screens, ${left} on the others (reports/screen-rules.md)`);
    failures.push(...verdict.failures);
  }
  // T24-05: on the 16 Pro Max a 9:16 photo of a question is as wide as the screen (±2px), the rest a band on top.
  for (const x of studyPhotos.filter((p) => p.view === 'iphone-16-pro-max' && p.shape === '9:16' && /session|shape/.test(p.at))) {
    const fw = Number(x.frame.split('x')[0]);
    const pw = Number(x.photo.split('x')[0]);
    if (Math.abs(fw - pw) > 2 || x.side > 2) failures.push(`${x.view} ${x.at}: the 9:16 photo not the screen's width (${x.photo} in ${x.frame})`);
    if (x.top <= 0) failures.push(`${x.view} ${x.at}: no band on top of the 9:16 photo (${x.photo} in ${x.frame})`);
  }
  if (studyPhotos.length) {
    console.log(`✓ the study photos (T23-08, T24-05): ${studyPhotos.length} measured — screen · at · shape: frame, photo, band on top, band at each side, gap to the answers`);
    const seen = new Set<string>();
    for (const x of studyPhotos) {
      const key = `${x.view}|${x.shape}|${x.at === 'study-shape' || x.at === 'study-session' ? 'q' : x.at}`;
      if (seen.has(key)) continue;
      seen.add(key);
      console.log(`  ${x.view} · ${x.at} · ${x.shape}: frame ${x.frame}, photo ${x.photo}, top ${x.top}, side ${x.side}, under ${x.under ?? '—'}`);
    }
  }
  for (const f of failures) console.log(`✗ ${f}`);
  console.log(failures.length ? `✗ ${failures.length} problem(s)` : '✓ the stage, an event, the match viewer and the word session fit one screen; the other screens scroll up and down only');
  process.exit(failures.length ? 1 : 0);
}

await main();
