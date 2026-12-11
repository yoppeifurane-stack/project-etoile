/**
 * The UI review's screenshots (Phase 11, T11-00): every screen and tab the menus reach, the panels
 * that open and the states in between — the title, a new game, the league being made, the stage
 * (day and night), an event (lines and choices), a match (before, watched, the result), learning
 * (the start, a card, the end), the points, the week's growth, the worker failing to load and the
 * empty states (no picture imported) — on the iPhone 16 Pro Max (440×956), the SE (375×667) and
 * the desktop (1280×800). JPEG (quality 70) in `docs/reports/ui-review/round-<N>/<device>/`.
 *
 *   pnpm ui-shots --round 0 [--only se,desktop] [--out <dir>]
 *   pnpm ui-shots --out docs/reports/ui-review/T23-08/2x3 --only pro-max,16,se,desktop --steps study --study-shape 2:3
 *   pnpm ui-shots --out docs/reports/ui-review/T24-04/9x16 --only pro-max,16,se,desktop --steps training --study-shape 9:16
 *   pnpm ui-shots --out docs/reports/ui-review/T24-05/9x16 --only pro-max,16,se,desktop --steps study,training --study-shape 9:16
 *   pnpm ui-shots --out docs/reports/ui-review/T25-01/after --only pro-max,16,se,desktop --steps home
 *
 * `--steps a,b` shoots only those steps after the new game (the title and the stage are shot all the
 * same); `--study-shape W:H` takes the study photos in at that shape and keeps the session short
 * (T23-08; the training's photos and clear images too, T24-04); `16` (the iPhone 16, 393×852) is shot
 * only when `--only` names it.
 *
 * The players keep their generated portraits (no picture is imported). A step that fails is
 * reported and the tour goes on.
 * @see docs/06_ui_ux.md §9, docs/reports/ui-review/
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import { createServer } from 'vite';
import { testPng } from './test-png.ts';

type Loc = {
  click(o?: object): Promise<void>;
  count(): Promise<number>;
  waitFor(o?: object): Promise<void>;
  inputValue(): Promise<string>;
  isEnabled(): Promise<boolean>;
  isVisible(): Promise<boolean>;
  first(): Loc;
  selectOption(v: string): Promise<unknown>;
  setInputFiles(f: { name: string; mimeType: string; buffer: Buffer } | { name: string; mimeType: string; buffer: Buffer }[]): Promise<void>;
  last(): Loc;
  nth(i: number): Loc;
  fill(v: string): Promise<void>;
  innerText(): Promise<string>;
  getAttribute(name: string): Promise<string | null>;
  filter(o: { hasText: string | RegExp }): Loc;
};
type Page = {
  goto(url: string): Promise<unknown>;
  getByRole(role: string, o: { name: string | RegExp; exact?: boolean }): Loc;
  locator(sel: string, o?: { hasText: string | RegExp }): Loc;
  evaluate<T>(f: () => T): Promise<T>;
  evaluate<T, A>(f: (a: A) => T, arg: A): Promise<T>;
  screenshot(o: { path: string; type?: 'jpeg' | 'png'; quality?: number; fullPage?: boolean }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  keyboard: { press(key: string): Promise<void> };
  route(url: string, f: (r: { fulfill(o: { status: number; contentType: string; body: string }): Promise<void> }) => Promise<void>): Promise<void>;
  close(): Promise<void>;
};
type Browser = { newPage(o: object): Promise<Page>; close(): Promise<void> };

const require = createRequire(import.meta.url);
const { chromium } = require('playwright') as { chromium: { launch(o?: object): Promise<Browser> } };

const arg = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const round = arg('--round') ?? '0';
const outDir = arg('--out') ?? join(root, '..', '..', 'docs', 'reports', 'ui-review', `round-${round}`);
const only = arg('--only')?.split(',');
/** Stop after this shot (to look at one screen quickly while working; one device with --only). */
const until = arg('--until');
/** Only these steps after the new game (T23-08). */
const steps = arg('--steps')?.split(',');
/** The study photos' shape, as `W:H` (T23-08): taken in at that shape, the session kept short. */
const studyShape = arg('--study-shape')?.split(':').map(Number) as [number, number] | undefined;

const DEVICES = [
  { name: 'pro-max', width: 440, height: 956, phone: true },
  { name: 'se', width: 375, height: 667, phone: true },
  { name: 'desktop', width: 1280, height: 800, phone: false },
  { name: '16', width: 393, height: 852, phone: true, extra: true },
] as const;

/** The menu's sections, in its order. */
const SECTIONS = ['DASHBOARD', 'ROSTER', 'PLAYERS', 'TACTICS', 'TRAINING', 'MATCHES', 'LEAGUE', 'SCOUTING', 'CONTRACTS', 'FINANCE', 'CHARACTERS', 'VOCABULARY', 'HISTORY', 'SETTINGS'];

async function tour(browser: Browser, url: string, d: (typeof DEVICES)[number]) {
  const dir = join(outDir, d.name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let n = 0;
  const failed: string[] = [];
  const opts = { viewport: { width: d.width, height: d.height }, ...(d.phone ? { hasTouch: true, isMobile: true } : {}) };

  // The worker failing to load (T10-01), on a page of its own.
  {
    const p = await browser.newPage(opts);
    await p.route('**/sim.worker.ts*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("ui-shots: no worker");' }));
    await p.goto(url);
    await p.waitForTimeout(3000);
    await p.screenshot({ path: join(dir, `${String(n++).padStart(2, '0')}-error-worker.jpg`), type: 'jpeg', quality: 70 });
    await p.close();
  }

  // The style guide (T12-12, the dev server only): every shared part, the whole page.
  {
    const p = await browser.newPage(opts);
    await p.goto(`${url}?styleguide`);
    await p.locator('.style-guide').waitFor({ timeout: 60_000 });
    await p.waitForTimeout(800);
    await p.screenshot({ path: join(dir, `${String(n++).padStart(2, '0')}-styleguide.jpg`), type: 'jpeg', quality: 75, fullPage: true });
    await p.close();
  }

  const page = await browser.newPage(opts);
  await page.goto(url);
  const shot = async (name: string) => {
    await page.waitForTimeout(350);
    // Not while a screen is still getting ready (T11-12: the vocabulary was shot as its spinner).
    for (let i = 0; i < 60 && (await page.locator('.main .loading').count()) > 0; i++) await page.waitForTimeout(250);
    await page.screenshot({ path: join(dir, `${String(n++).padStart(2, '0')}-${name.replace(/[\/:*?"<>|\s]+/g, '_')}.jpg`), type: 'jpeg', quality: 70 });
    if (until === name) {
      console.log(`stopped after ${name} → ${dir}`);
      process.exit(0);
    }
  };
  const step = async (name: string, f: () => Promise<void>) => {
    if (steps && !steps.includes(name)) return;
    try {
      await f();
    } catch (e) {
      failed.push(`${d.name} ${name}: ${(e instanceof Error ? e.message : String(e)).split('\n')[0]}`);
      await page.screenshot({ path: join(dir, `zz-failed-${name}.jpg`), type: 'jpeg', quality: 70 }).catch(() => {});
      // Leave no dialog open for the next step.
      for (let i = 0; i < 3; i++) await page.keyboard.press('Escape').catch(() => {});
      await page
        .evaluate(() => {
          for (const b of document.querySelectorAll<HTMLElement>('[role=dialog] button')) if (['閉じる', 'あとで'].includes(b.textContent?.trim() ?? '')) b.click();
        })
        .catch(() => {});
    }
  };
  const clickText = (sel: string, text: string | RegExp) =>
    page.evaluate(
      ([q, x, re]) => {
        const m = (s: string) => (re ? new RegExp(x).test(s) : s === x);
        const e = [...document.querySelectorAll<HTMLElement>(q)].find((el) => m(el.textContent?.trim() ?? ''));
        e?.click();
        return Boolean(e);
      },
      [sel, typeof text === 'string' ? text : text.source, typeof text !== 'string'] as const,
    );
  /** Today's study (T24-04): the learning screen opens on the training; its link at the bottom. */
  const normalStudy = async () => {
    await page.locator('.training-start, .learn-other').first().waitFor({ timeout: 60_000 });
    if ((await page.locator('.learn-normal-link').count()) > 0) await page.locator('.learn-normal-link').click();
    await page.locator('.learn-other').waitFor({ timeout: 60_000 });
  };
  const readGuide = async () => {
    for (let i = 0; i < 20; i++) {
      const read = await page.evaluate(() => {
        const b = document.querySelector<HTMLButtonElement>('.guide-card .choices button, .guide-dialogue .choices button, .guide-card button.primary');
        b?.click();
        return Boolean(b);
      });
      if (!read) break;
      await page.waitForTimeout(200);
    }
  };
  const tabs = () => page.evaluate(() => [...document.querySelectorAll('.main [role=tab]:not([disabled])')].map((e) => e.textContent?.trim() ?? '').filter(Boolean));
  /** The tabs selected as the screen opens (shot already with the screen itself, T11-12). */
  const selectedTabs = () =>
    page.evaluate(() => [...document.querySelectorAll('.main [role=tab][aria-selected=true]')].map((e) => e.textContent?.trim() ?? '').filter(Boolean));
  const go = async (sec: string) => {
    if (d.phone) {
      await page.locator('.tabbar button', { hasText: /^他$/ }).click();
      await page.waitForTimeout(200);
    }
    const ok = await clickText('.sidebar button:not([disabled])', new RegExp(`^${sec}`));
    if (!ok && d.phone) await page.locator('.tabbar button', { hasText: /^他$/ }).click();
    await page.waitForTimeout(600);
    return ok;
  };
  const home = async () => {
    await go('DASHBOARD');
    await page.getByRole('region', { name: '舞台' }).waitFor({ timeout: 60_000 });
    // A chapter's BIG ceremony (T19-02) can come up on the way home; closed by a tap.
    for (let k = 0; k < 3 && (await page.locator('.ceremony-big').count()) > 0; k++) {
      await page.locator('.ceremony-big').first().click().catch(() => {});
      await page.waitForTimeout(400);
    }
  };
  /** The practice day's result (T12-13): shot once, then 「次へ」. */
  let resultShot = false;
  const closeResult = async () => {
    for (let k = 0; k < 5 && (await page.locator('.practice-result').count()) > 0; k++) {
      await page.waitForTimeout(900);
      if (!resultShot) {
        resultShot = true;
        await shot('practice-result');
      }
      await clickText('.practice-result .result-foot button', '次へ');
      await page.waitForTimeout(300);
    }
  };
  /** The day on: a talk's event read through, the growth closed. */
  const settle = async () => {
    await closeResult();
    for (let i = 0; i < 30 && (await page.locator('.stage-dialogue .choices button').count()) > 0; i++) {
      await page.locator('.stage-dialogue .choices button').first().click();
      await page.waitForTimeout(250);
    }
    if ((await page.locator('.week-growth').count()) > 0) {
      await clickText('.week-growth .sheet-foot button', 'まとめて見る');
      await clickText('.week-growth .sheet-foot button', 'OK');
    }
  };

  await page.getByRole('button', { name: 'ニューゲーム' }).waitFor({ timeout: 60_000 });
  await shot('title');
  for (const [name, where] of [['ロード', 'title-load'], ['データの受け渡し', 'title-transfer']] as const) {
    await step(where, async () => {
      await clickText('button', name);
      await shot(where);
      await clickText('button', '戻る');
      await page.waitForTimeout(300);
    });
  }
  await page.getByRole('button', { name: 'ニューゲーム' }).click();
  await shot('newgame');
  await page.getByRole('button', { name: 'この設定で始める' }).click();
  await page.waitForTimeout(120);
  await page.screenshot({ path: join(dir, `${String(n++).padStart(2, '0')}-league-creating.jpg`), type: 'jpeg', quality: 70 });
  await page.getByRole('region', { name: '舞台' }).waitFor({ timeout: 120_000 });
  await shot('stage-opening');
  await settle();
  await readGuide();
  await settle();
  // T19-07: the club's first chapter (its BIG ceremony, T19-02) when it plays now; closed by a tap.
  if ((await page.locator('.ceremony-big').count()) > 0) {
    await shot('chapter-ceremony');
    await page.locator('.ceremony-big').first().click().catch(() => {});
    await page.waitForTimeout(400);
  }
  await shot('stage-day');
  // T25-01: the home on five days (docs/06 §4.0) — a day off, a decision card, a practice day, the eve
  // of the game and the game day. Only with `--steps home` (it moves the days on, the other steps want the first day).
  if (steps?.includes('home'))
    await step('home', async () => {
      const dev = (f: string) => page.evaluate((name) => (globalThis as unknown as Record<string, Record<string, () => Promise<unknown>>>)['__etoileDev']?.[name]?.() ?? false, f);
      const day = () =>
        page.evaluate(() => ({
          practice: Boolean(document.querySelector('.ds-weekstrip li.today.kind-practice')),
          weekPractice: Boolean(document.querySelector('.ds-weekstrip li.kind-practice')),
          countdown: document.querySelector('.home-countdown')?.getAttribute('aria-label') ?? '',
          watch: [...document.querySelectorAll('.stage button')].some((b) => /観戦する/.test(b.textContent ?? '') && !(b as HTMLButtonElement).disabled),
        }));
      // A day at a time (「休む」 in an action slot, else 「次へ」), or on to the next stop.
      const oneDay = () => clickText('.stage button:not([disabled])', /^(休む|次へ)$/);
      const nextStop = () => clickText('.stage button:not([disabled])', /^次の予定へ/);
      // A chapter's or a goal's ceremony (T19-01, T19-02) comes up on the way: closed by a tap.
      const clear = async () => {
        for (let k = 0; k < 4 && (await page.locator('.ceremony-big, .ceremony-medium').count()) > 0; k++) {
          await page.locator('.ceremony-big, .ceremony-medium').first().click().catch(() => {});
          await page.waitForTimeout(400);
        }
      };
      const on = async (go: () => Promise<boolean>) => {
        await go();
        await page.waitForTimeout(700);
        await settle();
        await readGuide();
        await clear();
      };
      // The picture's room on each home (T25-01: how much bigger it got), logged for docs/06 §4.0.
      const homeShot = async (name: string) => {
        await clear();
        await shot(name);
        const r = await page.evaluate(() => {
          const b = document.querySelector('.ds-home .stage-picture')?.getBoundingClientRect();
          return b ? `${Math.round(b.width)}x${Math.round(b.height)}` : 'none';
        });
        console.log(`  ${d.name} ${name}: picture ${r}`);
      };
      await home();
      await settle();
      await homeShot('home-off');
      if (await dev('decisionNow')) {
        try {
          await go('MATCHES');
          await home();
          await page.locator('.home-decision').waitFor({ timeout: 30_000 });
          await homeShot('home-decision');
        } finally {
          await dev('decisionOff');
          await go('MATCHES');
          await home();
        }
      }
      for (let i = 0; i < 80 && !(await day()).practice; i++) await on((await day()).weekPractice ? oneDay : nextStop);
      await homeShot('home-practice');
      for (let i = 0; i < 120 && !/あと1日/.test((await day()).countdown); i++) await on((await day()).countdown ? oneDay : nextStop);
      await homeShot('home-eve');
      for (let i = 0; i < 6 && !(await day()).watch; i++) await on(oneDay);
      await homeShot('home-gameday');
    });
  // T19-07: the goals' band opens the goals (today, this week, this season, T19-01).
  await step('goals', async () => {
    if ((await page.locator('.home-goal').count()) === 0) return;
    await page.locator('.home-goal').first().click();
    await page.locator('.goals-sheet').waitFor({ timeout: 5_000 });
    await shot('goals');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  });
  // T21-06: a decision card (the next season's O1 with the mains' contracts ending; the save is put back).
  await step('decision', async () => {
    const dev = (f: string) => page.evaluate((name) => (globalThis as unknown as Record<string, Record<string, () => Promise<unknown>>>)['__etoileDev']?.[name]?.() ?? false, f);
    if (!(await dev('decisionNow'))) return;
    try {
      await go('MATCHES');
      await home();
      await page.locator('.home-decision').waitFor({ timeout: 30_000 });
      await shot('stage-decision');
      await page.locator('.home-decision').click();
      await page.locator('.decision-sheet .ds-choice').first().waitFor({ timeout: 30_000 });
      await shot('decision');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    } finally {
      await dev('decisionOff');
      await home();
    }
  });

  // T21-05, T21-08: what is left to Hélène, in the settings.
  await step('delegate', async () => {
    await go('SETTINGS');
    const d = page.locator('.delegate-settings');
    if ((await d.count()) === 0) return;
    await page.evaluate(() => document.querySelector('.delegate-settings')?.scrollIntoView({ block: 'center' }));
    await shot('settings-delegate');
    await home();
  });

  // Every section, its tabs, and the panels in them.
  for (const sec of SECTIONS) {
    await step(sec, async () => {
      if (!(await go(sec))) return;
      await readGuide();
      // The dashboard opens on the stage (shot as stage-day): its team's state behind 「チームの状況」 (T11-12; T12-17: the stamina band).
      if (sec === 'DASHBOARD' && (await page.evaluate(() => { const b = document.querySelector<HTMLElement>('.home-status'); b?.click(); return Boolean(b); }))) await page.waitForTimeout(500);
      await shot(sec);
      const ts = await tabs();
      const opened = new Set(await selectedTabs());
      for (let i = 1; i < ts.length; i++) {
        if (opened.has(ts[i]!)) continue;
        // A tab inside another (the roster's カード under 一覧) shows only under its own: back to the first, then on.
        if (!(await clickText('.main [role=tab]:not([disabled])', ts[i]!))) {
          await clickText('.main [role=tab]:not([disabled])', ts[0]!);
          await page.waitForTimeout(300);
          if (!(await clickText('.main [role=tab]:not([disabled])', ts[i]!))) continue;
        }
        await readGuide();
        await shot(`${sec}-${ts[i]}`);
      }
      if (ts.length) await clickText('.main [role=tab]:not([disabled])', ts[0]!);
      if (sec === 'ROSTER') {
        // T12-14: the main characters' cards, a card's detail (its three views and the full attributes), the visual setup.
        await clickText('.team-filters button', '主要キャラ');
        await shot('ROSTER-main');
        const link = page.locator('.roster .team-card').first();
        if ((await link.count()) > 0) {
          await link.click();
          await shot('ROSTER-player');
          const pts = await page.evaluate(() => [...document.querySelectorAll('.player-detail .cd-tabs [role=radio]:not([disabled])')].map((e) => e.textContent?.trim() ?? '').filter(Boolean));
          for (let i = 1; i < pts.length; i++) {
            await clickText('.player-detail .cd-tabs [role=radio]:not([disabled])', pts[i]!);
            await shot(`ROSTER-player-${pts[i]}`);
          }
          await clickText('.player-detail .cd-tabs [role=radio]', pts[0] ?? '能力');
          if (await clickText('.player-detail .cd-more', /全能力/)) {
            await shot('ROSTER-player-attrs');
            await page.keyboard.press('Escape');
          }
          if (await clickText('.player-detail .cd-costume', /衣装/)) {
            await page.waitForTimeout(500);
            await shot('ROSTER-player-costume');
            await page.keyboard.press('Escape');
          }
          await clickText('.player-detail .cd-back', /戻る/);
          await page.waitForTimeout(300);
        }
        await page.evaluate(() => document.querySelector<HTMLElement>('.team-visual')?.click());
        await page.waitForTimeout(800);
        await shot('ROSTER-visual');
      }
      if (sec === 'CHARACTERS') {
        if (await page.evaluate(() => Boolean(document.querySelector<HTMLElement>('.main button.character-card')))) {
          await page.evaluate(() => document.querySelector<HTMLElement>('.main button.character-card')?.click());
          await shot('CHARACTERS-profile');
          const cts = await tabs();
          for (let i = 1; i < cts.length; i++) {
            await clickText('.main [role=tab]:not([disabled])', cts[i]!);
            await shot(`CHARACTERS-profile-${cts[i]}`);
          }
        }
      }
    });
  }

  // Learning: the start, a card, the answer, the end.
  await step('learning', async () => {
    await go('VOCABULARY');
    await readGuide();
    // T24-04: the screen opens on the training; no partner yet, her pick first (the mains' face cards, T24-02).
    await page.locator('.training-start, .learn-other').first().waitFor({ timeout: 60_000 });
    if ((await page.locator('.training-who.none button').count()) > 0) {
      await shot('training-none');
      await page.locator('.training-who.none button').first().click();
      await page.locator('.partner-pick-sheet .partner-card').first().waitFor({ timeout: 30_000 });
      await shot('training-pick');
      await page.locator('.partner-pick-sheet .partner-card').first().click();
      await page.waitForTimeout(600);
    }
    if ((await page.locator('.training-start').count()) > 0) {
      await shot('training-entrance');
      await page.locator('.learn-normal-link').click();
    }
    // The partner from the picker's sheet (T24-02): the first of the mains' face cards.
    const partner = page.locator('.partner .partner-pick');
    if ((await page.locator('.partner .partner-pick .ds-picker-value').count()) > 0 && (await page.evaluate(() => document.querySelector('.partner .partner-pick .ds-picker-value')?.textContent === 'なし'))) {
      await partner.first().click();
      const first = page.locator('.partner-pick-sheet .partner-card');
      if (await first.first().waitFor({ timeout: 10_000 }).then(() => true, () => false)) await first.first().click();
      else await page.keyboard.press('Escape');
    }
    await page.locator('.learn-other').waitFor({ timeout: 60_000 });
    await shot('learn-start');
    await page.locator('.learn-other').click();
    await page.locator('.learn-other-sheet').waitFor({ timeout: 60_000 });
    await shot('learn-other');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.locator('.learn-course').first().click();
    await page.locator('.learn-question').waitFor({ timeout: 60_000 });
    await shot('learn-card');
    // The right answer's moment (T18-02): the dev server marks the right choice (`data-dev-right`).
    const right = async () => {
      const b = page.locator('.learn-choices [data-dev-right]:not([disabled])');
      await b.waitFor({ timeout: 60_000 });
      await b.click();
      await page.locator('.learn-feedback').waitFor({ timeout: 60_000 });
    };
    await right();
    await shot('learn-correct');
    await page.waitForTimeout(700);
    await shot('learn-answer');
    // Five right in a row: the streak's band (the medium tier, T18-02).
    for (let i = 1; i < 5; i++) {
      if ((await page.locator('.learn-next').count()) > 0) await page.locator('.learn-next').click().catch(() => {});
      await right();
    }
    await page.locator('.ceremony-medium').first().waitFor({ timeout: 10_000 }).catch(() => {});
    await shot('learn-streak');
    if ((await page.locator('.learn-next').count()) > 0) await page.locator('.learn-next').click().catch(() => {});
    await page.getByRole('button', { name: 'やめる' }).click();
    await page.locator('.learn-end').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(300); // the points fly to the balance (T18-02)
    await shot('learn-end-fly');
    await page.waitForTimeout(1500); // the balance counts up
    await shot('learn-end');
    // In an action slot the study ends the day (T23-03): 「今日はここまで」 goes to the next day's first slot, home.
    const dayEnd = page.locator('.learn-day-end');
    if ((await dayEnd.count()) > 0) {
      await dayEnd.click();
      await page.locator('.stage').waitFor({ timeout: 60_000 });
      await page.waitForTimeout(1500);
      await shot('learn-day-end-home');
    } else await page.getByRole('button', { name: '学習の最初へ' }).click();
  });

  // Collab (T12-08–T12-10): a ticket from the dev server's hook, its cards, a request's sheet (the
  // short line, T16-02), a picture taken in, the list, today's picture big, the album's collab tab.
  await step('collab', async () => {
    const dev = (f: string) => page.evaluate((name) => (globalThis as unknown as Record<string, Record<string, (n?: number) => Promise<unknown>>>)['__etoileDev']?.[name]?.(1), f);
    await dev('grantCollabTickets');
    await go('MATCHES');
    await go('VOCABULARY');
    await normalStudy();
    // The cards need a partner (T12-08): choose her here if the learning step could not.
    const partner = page.locator('.partner .partner-pick').first();
    await partner.waitFor({ timeout: 60_000 });
    // None chosen yet: 「なし」 on the picker; the mains' face cards in its sheet (T24-02).
    const none = await page.evaluate(() => document.querySelector('.partner .partner-pick .ds-picker-value')?.textContent === 'なし');
    if (none) {
      await partner.click();
      const first = page.locator('.partner-pick-sheet .partner-card');
      if (await first.first().waitFor({ timeout: 10_000 }).then(() => true, () => false)) await first.first().click();
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }
    await page.getByRole('button', { name: '依頼券を使う' }).click({ timeout: 60_000 });
    await page.locator('.collab-card').first().waitFor({ timeout: 60_000 });
    await shot('collab-cards-back');
    await page.getByRole('button', { name: 'めくる' }).click();
    await page.waitForTimeout(900);
    await page.locator('.collab-card').last().click();
    await shot('collab-cards');
    await page.getByRole('button', { name: 'この案で依頼書を作る' }).click();
    await page.getByRole('dialog', { name: 'コラボ依頼書' }).waitFor({ timeout: 60_000 });
    await shot('collab-sheet');
    await page.locator('.collab-sheet input[type=file]').setInputFiles({ name: 'collab_1.png', mimeType: 'image/png', buffer: testPng() });
    // T21-02: the new picture opens on the whole screen first; a tap closes it.
    await page.locator('.ceremony-unlock').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(700);
    await shot('art-unlock');
    await page.locator('.ceremony-unlock').click();
    await page.locator('.collab-sheet-art').waitFor({ timeout: 60_000 });
    await shot('collab-sheet-art');
    await page.getByRole('button', { name: '閉じる' }).last().click();
    await clickText('button', /^依頼書 \d+件$/);
    await shot('collab-requests');
    await clickText('.collab-draw-actions button', '閉じる');
    await dev('pickCollabToday');
    await go('MATCHES');
    await go('VOCABULARY');
    await page.locator('.learn-today-open').click({ timeout: 60_000 });
    await page.waitForTimeout(700);
    await shot('collab-today');
    await clickText('.collab-today button', '閉じる');
    await shot('learn-start-today');
    await go('CHARACTERS');
    await clickText('.main [role=tab]', 'アルバム・回想');
    // The character book first (T21-01, T21-08): the cards, then one main's sheet.
    await page.locator('.book-card').first().waitFor({ timeout: 60_000 });
    await shot('album-book');
    await page.locator('.book-card').first().click();
    await page.locator('.book-sheet').waitFor({ timeout: 60_000 });
    await shot('album-book-sheet');
    await page.getByRole('button', { name: '閉じる' }).last().click();
    await clickText('.album [role=tab]', 'コラボ');
    await shot('album-collab');
  });

  // The help and the glossary.
  await step('help', async () => {
    await page.locator('.help-button').first().click();
    await page.locator('.help-panel').waitFor({ timeout: 60_000 });
    await shot('help');
    await clickText('.help-panel [role=tab]', '用語集');
    await shot('help-glossary');
    await page.keyboard.press('Escape');
  });

  // An event: its lines, then its choices.
  await step('event', async () => {
    // A talk costs a topic (T15-02): the cap held first.
    await page.evaluate(() => (globalThis as unknown as Record<string, Record<string, () => Promise<unknown>>>)['__etoileDev']?.['grantTopics']?.());
    await home();
    for (let i = 0; i < 4 && (await page.locator('.event-dialogue').count()) === 0; i++) {
      if (!(await clickText('.stage-commands button', /^会話/))) await clickText('.stage-commands button', '次へ');
      await page.waitForTimeout(500);
    }
    await page.locator('.event-dialogue').waitFor({ timeout: 30_000 });
    await shot('event-lines');
    for (let i = 0; i < 20; i++) {
      const choices = await page.locator('.event-dialogue .choices button').count();
      if (choices > 1) {
        await shot('event-choices');
        break;
      }
      if (choices === 0) break;
      await page.locator('.event-dialogue .choices button').first().click();
      await page.waitForTimeout(250);
    }
    await settle();
  });

  // The stage at night.
  await step('stage-night', async () => {
    await readGuide();
    for (let i = 0; i < 12; i++) {
      const night = await page.evaluate(() => document.querySelector('.stage')?.getAttribute('data-scene')?.includes('night') ?? false);
      if (night) break;
      if (!(await clickText('.stage-commands button', '休む'))) await clickText('.stage-commands button', '次へ');
      await page.waitForTimeout(600);
      await settle();
    }
    await shot('stage-night');
    // T12-17: the picture fits the room the commands leave — 6, 7 (with Phase 13's 「施設へ」) and 9.
    // The real tiles are shot as they are; the other counts hide or copy tiles, only for the layout.
    const tiles = await page.locator('.stage-commands .ds-tile').count();
    if (tiles >= 6) {
      for (const want of [6, 7, 9]) {
        await page.evaluate((want) => {
          const nav = document.querySelector('.stage-commands');
          if (!nav) return;
          nav.querySelectorAll('.shot-copy').forEach((e) => e.remove());
          const real = [...nav.querySelectorAll<HTMLElement>('.ds-tile')];
          real.forEach((e, i) => (e.style.display = i < want ? '' : 'none'));
          for (let i = real.length; i < want; i++) {
            const c = real.at(-1)!.cloneNode(true) as HTMLElement;
            c.classList.add('shot-copy');
            c.style.display = '';
            nav.appendChild(c);
          }
        }, want);
        await page.waitForTimeout(200);
        await shot(`home-commands-${want}`);
      }
      await page.evaluate(() => {
        document.querySelectorAll('.shot-copy').forEach((e) => e.remove());
        document.querySelectorAll<HTMLElement>('.stage-commands .ds-tile').forEach((e) => (e.style.display = ''));
      });
    }
    // T12-17: the outing on its own screen — whom on picture cards, then where.
    if (await clickText('.stage-commands button', /外出|お出かけ/)) {
      await page.waitForTimeout(400);
      await shot('outing-partners');
      const card = page.locator('.outing-card:not([disabled])').first();
      if ((await card.count()) > 0) {
        await card.click();
        await page.waitForTimeout(400);
        await shot('outing-spots');
        await clickText('.outing-screen button', '戻る');
        await page.waitForTimeout(200);
      }
      await clickText('.outing-screen button', '戻る');
      await page.waitForTimeout(300);
    }
  });

  // The intimate spots (Phase 13, T13-05): opened by the dev hook (fan service 3, the mains at level 4,
  // recovery Lv4); the invitations, the scene without a photo, making one (the short line, T16-02), a photo taken
  // in, the scene's choices, then the album's scene photos.
  await step('intimate', async () => {
    await page.evaluate(() => (globalThis as unknown as Record<string, Record<string, () => Promise<unknown>>>)['__etoileDev']?.['openIntimateSpots']?.());
    await page.evaluate(() => (globalThis as unknown as Record<string, Record<string, () => Promise<unknown>>>)['__etoileDev']?.['grantTopics']?.());
    await go('MATCHES');
    await home();
    await settle();
    let going = false;
    for (let i = 0; i < 14 && !going; i++) {
      if (await clickText('.stage-commands button', /^施設へ/)) {
        await page.waitForTimeout(400);
        const go = page.locator('.venue-picker button.primary[aria-label$="へ行く"]');
        if ((await go.count()) > 0) {
          await shot('venue-invites');
          await go.first().click();
          going = true;
          break;
        }
        await clickText('.venue-picker button', 'やめる');
      }
      if (!(await clickText('.stage-commands button', '休む'))) await clickText('.stage-commands button', '次へ');
      await page.waitForTimeout(600);
      await settle();
    }
    if (!going) throw new Error('nobody invited the GM');
    await page.locator('.scene-photo-make').waitFor({ timeout: 30_000 });
    await shot('venue-scene');
    await page.locator('.scene-photo-make').click();
    await page.locator('.scene-photo-sheet').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(500);
    await shot('venue-make-photo');
    await page.locator('.scene-photo-sheet input[type=file]').setInputFiles({ name: 'IMG_0001.png', mimeType: 'image/png', buffer: testPng() });
    await page.locator('.ceremony-unlock').click({ timeout: 30_000 });
    await page.locator('.stage-scene-photo').waitFor({ timeout: 30_000 });
    await shot('venue-scene-photo');
    for (let i = 0; i < 10; i++) {
      const choices = await page.locator('.event-dialogue .choices button').count();
      if (choices > 1) {
        await shot('venue-choices');
        break;
      }
      if (choices === 0) break;
      await page.locator('.event-dialogue .choices button').first().click();
      await page.waitForTimeout(250);
    }
    await settle();
    await go('CHARACTERS');
    await clickText('.main [role=tab]', 'アルバム・回想');
    await clickText('.album [role=tab]', '場面の写真');
    await page.waitForTimeout(500);
    await shot('album-scenes');
  });

  // The study session (Phase 17, T17-08): photos for Eva's four tiers taken in through the album's sheet
  // (made-up pictures, sizes apart so no two are the same file; fan service 3 from the step above), then
  // the entrance, choosing her, a question, the moment of a switch, the toast and the last photo.
  await step('study', async () => {
    // T23-08: by itself, her tiers opened as the intimate step does (fan service 3).
    if (steps && !steps.includes('intimate'))
      await page.evaluate(() => (globalThis as unknown as Record<string, Record<string, () => Promise<unknown>>>)['__etoileDev']?.['openIntimateSpots']?.());
    if (studyShape) await page.evaluate(() => (globalThis as unknown as Record<string, Record<string, (n: number) => Promise<unknown>>>)['__etoileDev']?.['studyShort']?.(4));
    await go('CHARACTERS');
    await clickText('.main [role=tab]', 'アルバム・回想');
    await clickText('.album [role=tab]', '学習の写真');
    await page.waitForTimeout(400);
    // T17-10: 「写真を追加」 for 「全員」 shows the mains' cards; Eva's sheet has a row a tier with its 「＋」.
    await clickText('.scene-album-actions button', '写真を追加');
    await page.locator('.study-who-sheet').waitFor({ timeout: 30_000 });
    await clickText('.study-who-card', /エヴァ/);
    await page.locator('.study-photo-sheet .study-tier-row').first().waitFor({ timeout: 30_000 });
    for (let tier = 1; tier <= 4; tier++) {
      // T23-08: at one shape (sizes apart a little so no two are the same file).
      const size = (i: number): [number, number] => {
        if (!studyShape) return [600 + tier * 10 + i, 800];
        const u = Math.round(1000 / Math.max(...studyShape)) - tier * 3 - i;
        return [studyShape[0] * u, studyShape[1] * u];
      };
      const files = [0, 1, 2].map((i) => ({ name: `study_${tier}_${i}.png`, mimeType: 'image/png', buffer: testPng(...size(i)) }));
      await page.locator(`.study-photo-sheet .study-tier-row[data-tier="${tier}"] input[type=file]`).setInputFiles(files);
      // Three at once: the first big, 「2枚の絵も、いっしょに」 (T21-02).
      await page.locator('.ceremony-unlock').waitFor({ timeout: 30_000 });
      if (tier === 1) {
        await page.waitForTimeout(1500);
        await shot('art-unlock-many');
      }
      await page.locator('.ceremony-unlock').click();
      await page.locator(`.study-photo-sheet .study-tier-row[data-tier="${tier}"] .study-tier-note`).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(300);
    }
    await shot('study-photos-add');
    await clickText('.study-photo-sheet .sheet-foot button', '閉じる');
    await page.waitForTimeout(400);
    await shot('album-study');
    await go('VOCABULARY');
    await page.locator('.learn-twomodes .learn-mode-big.study').click({ timeout: 60_000 });
    await page.locator('.study-entrance').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(500);
    await shot('study-pick');
    const eva = page.locator('.study-card-pick[aria-label^="エヴァ"]');
    await ((await eva.count()) > 0 ? eva.first() : page.locator('.study-card-pick').first()).click();
    await page.locator('.study-session .learn-question').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(600);
    await shot('study-quiz');
    // T17-09: right answers go on by themselves (the development server marks the right choice); one
    // miss on the way for its one line of the answer, tapped on.
    let switched = false;
    let missed = false;
    for (let i = 0; i < 80 && (await page.locator('.study-toast').count()) === 0; i++) {
      const tier = await page.locator('.study-session').getAttribute('data-tier');
      // The question on screen, marked to see it go (a right answer goes on by itself).
      const marked = await page.evaluate(() => {
        const q = document.querySelector('.study-session .learn-question');
        q?.setAttribute('data-shot-old', '');
        return q !== null;
      });
      if (!marked) break;
      const right = page.locator('.study-session .learn-choices button[data-dev-right]');
      const miss = !missed && i === 1;
      if (!miss && (await right.count()) > 0) await right.first().click();
      else if ((await page.locator('.study-session .learn-choices button').count()) > 0) await page.locator('.study-session .learn-choices button:not([data-dev-right])').first().click();
      else {
        await page.locator('.study-session .learn-typed input').fill('x');
        await page.keyboard.press('Enter');
      }
      const line = page.locator('.study-session .study-wrong');
      if (await line.waitFor({ timeout: 1500 }).then(() => true, () => false)) {
        if (!missed) {
          await page.waitForTimeout(500); // the sway is over
          await shot('study-wrong');
          missed = true;
        }
        await page.waitForTimeout(300);
        await line.click();
      } else if (!switched && (await page.locator('.study-session').getAttribute('data-tier')) !== tier) {
        await page.waitForTimeout(150); // mid-shake, with the flash
        await shot('study-switch');
        switched = true;
      }
      await page.locator('[data-shot-old]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => undefined);
      await page.waitForTimeout(150);
    }
    await page.locator('.study-toast').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(100); // shot() waits 350 ms more; the toast stays 1.5 s
    await shot('study-toast');
    // It goes on by itself after TOAST_MS (1.5 s).
    if ((await page.locator('.study-toast').count()) > 0) await page.locator('.study-toast').click().catch(() => undefined);
    await page.locator('.study-final').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await shot('study-final');
    await page.locator('.study-final').click();
    await page.waitForTimeout(1500);
    await clickText('.learn-twomodes button', 'トレーニング');
  });

  // The training (Phase 24, T24-03/T24-04): Eva's training photos and clear images taken in through her
  // photos' sheet (made-up pictures at `--study-shape`, else 9:16), the entrance (the screen opens on it),
  // the pick of her (「相手を変える」), a question, the photo after 5 right answers, and the clear.
  await step('training', async () => {
    const shape = studyShape ?? [9, 16];
    await go('CHARACTERS');
    await clickText('.main [role=tab]', 'アルバム・回想');
    await clickText('.album [role=tab]', '学習の写真');
    await page.waitForTimeout(400);
    await clickText('.scene-album-actions button', '写真を追加');
    await page.locator('.study-who-sheet').waitFor({ timeout: 30_000 });
    await clickText('.study-who-card', /エヴァ/);
    await page.locator('.study-photo-sheet .study-tier-row[data-tier="5"]').waitFor({ timeout: 30_000 });
    for (const tier of [5, 6]) {
      // Sizes apart a little so no two are the same file.
      const files = [0, 1, 2].map((i) => {
        const u = Math.round(1000 / Math.max(...shape)) - tier * 3 - i;
        return { name: `training_${tier}_${i}.png`, mimeType: 'image/png', buffer: testPng(shape[0] * u, shape[1] * u) };
      });
      await page.locator(`.study-photo-sheet .study-tier-row[data-tier="${tier}"] input[type=file]`).setInputFiles(files);
      await page.locator('.ceremony-unlock').waitFor({ timeout: 30_000 });
      await page.locator('.ceremony-unlock').click();
      await page.locator(`.study-photo-sheet .study-tier-row[data-tier="${tier}"] .study-tier-note`).waitFor({ timeout: 30_000 }).catch(() => undefined);
      await page.waitForTimeout(300);
    }
    await page.evaluate(() => document.querySelector('.study-photo-sheet .study-tier-row[data-tier="5"]')?.scrollIntoView({ block: 'center' }));
    await shot('training-photos-add');
    await clickText('.study-photo-sheet .sheet-foot button', '閉じる');
    await page.waitForTimeout(400);
    await go('VOCABULARY');
    await page.locator('.training-start, .learn-other').first().waitFor({ timeout: 60_000 });
    if ((await page.locator('.training-start').count()) === 0) await clickText('.learn-twomodes button', 'トレーニング');
    await page.locator('.training-start').waitFor({ timeout: 30_000 });
    // No partner yet: her pick from the one line; else 「相手を変える」. Eva chosen (her photos above).
    await page.locator('.training-who.none button, .training-change').first().click();
    await page.locator('.partner-pick-sheet .partner-card').first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(400);
    await shot('training-pick');
    if (!(await clickText('.partner-pick-sheet .partner-card', /エヴァ/))) await page.locator('.partner-pick-sheet .partner-card').first().click();
    await page.locator('.partner-pick-sheet').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    await shot('training-entrance');
    await page.locator('.training-start .learn-course').first().click();
    await page.locator('.study-session.training .learn-question').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1200); // the first photo's fade
    await shot('training-session');
    // A miss (T24-05): the card folds to one line; her photo stays where it was.
    const wrong = page.locator('.study-session.training .learn-choices button:not([data-dev-right])');
    if ((await wrong.count()) > 0) {
      await wrong.first().click();
      const line = page.locator('.study-session.training .study-wrong');
      if (await line.waitFor({ timeout: 5_000 }).then(() => true, () => false)) {
        await page.waitForTimeout(400); // the sway is over
        await shot('training-wrong');
        await line.click();
        await page.waitForTimeout(300);
      }
    }
    // Five right answers (the development server marks the right choice): her next photo, slowly.
    let changed = false;
    for (let i = 0; i < 12 && !changed; i++) {
      const photo = () => page.evaluate(() => [...document.querySelectorAll('.study-session.training .training-layer')].pop()?.getAttribute('data-photo') ?? '');
      const before = await photo();
      const marked = await page.evaluate(() => {
        const q = document.querySelector('.study-session.training .learn-question');
        q?.setAttribute('data-shot-old', '');
        return q !== null;
      });
      if (!marked) break;
      const right = page.locator('.study-session.training .learn-choices button[data-dev-right]');
      if ((await right.count()) === 0) break;
      await right.first().click();
      await page.waitForTimeout(400);
      const after = await photo();
      if (after && after !== before) {
        changed = true;
        await shot('training-photo-change');
      }
      await page.locator('[data-shot-old]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => undefined);
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(1200);
    if ((await page.locator('.study-session.training .study-quit').count()) > 0) await page.locator('.study-session.training .study-quit').click();
    await page.locator('.study-session.training .training-clear').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500); // the clear image's fade
    await shot('training-clear');
    // Not the day's end here (the steps after go on in this day): back to the entrance.
    if ((await page.getByRole('button', { name: '学習の最初へ' }).count()) > 0) await page.getByRole('button', { name: '学習の最初へ' }).click();
    else {
      await page.getByRole('button', { name: 'もう少し続ける' }).click();
      await page.locator('.study-session.training .study-quit').click({ timeout: 60_000 });
    }
    await page.locator('.training-start').waitFor({ timeout: 30_000 });
    await page.locator('.learn-normal-link').click();
    await page.locator('.learn-other').waitFor({ timeout: 30_000 });
  });

  // The match: on to week 1, the team's state before it, watched, the result, then the week's growth.
  await step('match', async () => {
    await home();
    await settle();
    await page.evaluate(() => { const b = document.querySelector<HTMLElement>('.stage-team'); b?.click(); return Boolean(b); });
    await page.waitForTimeout(500);
    // A growth panel (「今週の成長」, 「今日の練習の成果」; T10-08, T12-05) can open over it: shot once, closed.
    let grewShot = false;
    const closeGrowth = async () => {
      await closeResult();
      for (let k = 0; k < 20 && (await page.locator('.week-growth').count()) > 0; k++) {
        await clickText('.week-growth .sheet-foot button', 'まとめて見る');
        await page.waitForTimeout(300);
        if (!grewShot) {
          grewShot = true;
          await shot('week-growth-preseason');
        }
        await clickText('.week-growth .sheet-foot button', 'OK');
        await page.waitForTimeout(400);
      }
    };
    // The stage's button is 「次へ」 (a day at a time) since T12-17; 「次の予定へ」 and 「次へ進む」 are kept for older screens.
    for (let i = 0; i < 80 && (await page.getByRole('button', { name: '観戦する' }).count()) === 0; i++) {
      await closeGrowth();
      if ((await page.getByRole('button', { name: '観戦する' }).count()) > 0) break;
      if (await page.getByRole('button', { name: /^(次へ進む|次の予定へ|次へ$)/ }).count()) await clickText('button', /^(次へ進む|次の予定へ|次へ$)/);
      await page.waitForTimeout(800);
      await settle();
    }
    await closeGrowth();
    await shot('match-before');
    // Clicked in the page: on a paged screen the button can be on another page.
    await clickText('button', /^観戦する/);
    // 「今日の鍵」 (T20-01): the three cards, the coach's taken.
    await page.locator('.match-keys').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(400);
    await shot('match-keys');
    await page.locator('.match-key-card').first().click();
    await page.getByRole('region', { name: '試合観戦' }).waitFor({ timeout: 120_000 });
    await clickText('button', '×4');
    await page.waitForTimeout(3000);
    await shot('match-watch-guide');
    await readGuide();
    await page.waitForTimeout(1500);
    await shot('match-watch');
    if (await clickText('.match-panes button', '実況')) await shot('match-watch-log');
    await clickText('.match-panes button', 'このプレー');
    // The race screen's moments at 4× (T12-06): a band (touchdown, sack, interception) and a cut-in.
    const seen = { flash: false, cutin: false };
    // For the picture only: the band and the cut-in held in, and kept up longer than their 1.6 s
    // (a screenshot takes longer than that on a busy machine; the animation ends at opacity 0).
    await page.evaluate(() => {
      const w = globalThis as unknown as Record<string, unknown>;
      const orig = w['setTimeout'] as (f: () => void, ms?: number) => number;
      w['__shotsSetTimeout'] = orig;
      w['setTimeout'] = (f: () => void, ms?: number) => orig(f, ms === 1600 ? 8000 : ms);
      const st = document.createElement('style');
      st.id = 'shots-hold-fx';
      st.textContent = '.race-flash, .race-cutin { animation-delay: -0.5s !important; animation-play-state: paused !important; }';
      document.head.append(st);
    });
    for (let i = 0; i < 300 && !(seen.flash && seen.cutin) && (await page.getByRole('region', { name: 'ハーフタイム' }).count()) === 0; i++) {
      for (const k of ['flash', 'cutin'] as const) {
        if (!seen[k] && (await page.locator(`.race-${k}`).count()) > 0) {
          seen[k] = true;
          // after it has come in (it slides in from the side)
          await page.waitForTimeout(150);
          await shot(`match-${k}`);
        }
      }
      await page.waitForTimeout(150);
    }
    await page.evaluate(() => {
      const w = globalThis as unknown as Record<string, unknown>;
      if (w['__shotsSetTimeout']) w['setTimeout'] = w['__shotsSetTimeout'];
      document.getElementById('shots-hold-fx')?.remove();
    });
    let half = false;
    for (let i = 0; i < 240 && (await page.getByRole('button', { name: '試合結果を見る' }).count()) === 0; i++) {
      if (!half && (await page.getByRole('region', { name: 'ハーフタイム' }).count()) > 0) {
        half = true;
        await shot('match-halftime');
      }
      await clickText('button', '後半へ');
      await clickText('button', '結果だけ見る');
      await page.waitForTimeout(400);
    }
    await page.waitForTimeout(1200);
    // Not under the win's banner (the scene's fx, ADR-009): it goes by itself.
    for (let i = 0; i < 40 && (await page.locator('.fx-overlay').count()) > 0; i++) await page.waitForTimeout(250);
    await shot('match-final');
    await clickText('button', /試合結果を見る/);
    await page.waitForTimeout(600);
    await shot('match-report');
    const rts = await tabs();
    for (let i = 1; i < rts.length; i++) {
      await clickText('.main [role=tab]:not([disabled])', rts[i]!);
      await shot(`match-report-${rts[i]}`);
    }
    await home();
    await page.evaluate(() => { const b = document.querySelector<HTMLElement>('.stage-team'); b?.click(); return Boolean(b); });
    await page.getByRole('button', { name: /^(次へ進む|次の予定へ)/ }).waitFor({ timeout: 120_000 });
    await clickText('button', /^(次へ進む|次の予定へ)/);
    // On the way to the week's growth a talk can come first (read through) or the day stays
    // home (on again): up to two minutes.
    for (let k = 0; k < 240 && (await page.locator('.week-growth').count()) === 0; k++) {
      if ((await page.locator('.stage-dialogue .choices button').count()) > 0)
        await page.locator('.stage-dialogue .choices button').first().click().catch(() => {});
      else if ((await page.locator('.ceremony-big').count()) > 0)
        await page.locator('.ceremony-big').first().click().catch(() => {});
      else if (k % 10 === 9) await clickText('button', /^(次へ進む|次の予定へ)/);
      await page.waitForTimeout(500);
    }
    await page.locator('.week-growth').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(800);
    await shot('growth-coming');
    await clickText('.week-growth .sheet-foot button', 'まとめて見る');
    await shot('growth');
    await clickText('.week-growth .sheet-foot button', 'OK');
  });
  // The practice day's result (T12-13): on with 「次の予定へ」 until a practice day ends.
  await step('practice-result', async () => {
    await home();
    for (let i = 0; i < 30 && !resultShot; i++) {
      if ((await page.locator('.practice-result').count()) > 0) {
        await closeResult();
        break;
      }
      for (let k = 0; k < 30 && (await page.locator('.stage-dialogue .choices button').count()) > 0; k++) {
        await page.locator('.stage-dialogue .choices button').first().click();
        await page.waitForTimeout(250);
      }
      for (let k = 0; k < 5 && (await page.locator('.week-growth').count()) > 0; k++) {
        await clickText('.week-growth .sheet-foot button', 'まとめて見る');
        await clickText('.week-growth .sheet-foot button', 'OK');
        await page.waitForTimeout(300);
      }
      if ((await page.locator('.practice-result').count()) > 0) {
        await closeResult();
        break;
      }
      // A game day on the way: its result at once, then home again.
      if ((await page.getByRole('region', { name: '試合観戦' }).count()) > 0) {
        await clickText('button', '結果だけ見る');
        await clickText('button', '後半へ');
        await page.getByRole('button', { name: 'ホームに戻る' }).click({ timeout: 120_000 });
        await page.waitForTimeout(600);
        continue;
      }
      if ((await page.getByRole('button', { name: '観戦する' }).count()) > 0) {
        await page.getByRole('button', { name: '観戦する' }).click();
        await page.locator('.match-keys').waitFor({ timeout: 60_000 });
        await page.getByRole('button', { name: 'このまま観戦' }).click();
        await page.getByRole('region', { name: '試合観戦' }).waitFor({ timeout: 120_000 });
        continue;
      }
      const next = page.locator('.home-next, .stage-main[data-rec=NEXT]').first();
      if ((await next.count()) && (await next.isVisible()) && (await next.isEnabled())) await next.click();
      for (let k = 0; k < 60 && (await page.locator('.practice-result, .week-growth, .stage-dialogue .choices button, .match').count()) === 0; k++)
        await page.waitForTimeout(500);
    }
    if (!resultShot) throw new Error('no practice day came');
  });
  await page.close();
  return { shots: n, failed };
}

async function main() {
  const server = await createServer({ root, logLevel: 'error', server: { port: 5189, strictPort: false } });
  await server.listen();
  const url = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch();
  const failed: string[] = [];
  try {
    for (const d of DEVICES.filter((x) => (only ? only.includes(x.name) : !('extra' in x)))) {
      const r = await tour(browser, url, d);
      failed.push(...r.failed);
      console.log(`✓ ${d.name}: ${r.shots} screens → ${join(outDir, d.name)}`);
    }
  } finally {
    await browser.close();
    await server.close();
  }
  for (const f of failed) console.log(`• ${f}`);
  process.exit(0);
}

await main();
