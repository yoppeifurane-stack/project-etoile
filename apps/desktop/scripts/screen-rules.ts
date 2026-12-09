/**
 * The screen rules' checks (T18-04, docs/06 §3.3, docs/05 §14 KPI8): ① one primary button
 * (`data-primary`) per screen or sheet ② no decimals in the numbers shown (money as 「$12.4M」 and
 * the analysis layer `[data-analysis]` are allowed) ③ no full-width parentheses explaining more
 * than 12 characters ④ the main pressable parts wired to the tap's feel (`data-feel`) ⑤ about 200
 * characters at most on a portrait screen (the conversation's lines and the lesson's text — `data-dialogue`,
 * `data-content` — and the app's frame, the top bar and the tab bar, not counted; with a sheet open, only
 * the sheet). The reworked
 * screens fail on a violation; the others are listed in `reports/screen-rules.md`. Exceptions with a
 * reason in `screen-rules.allow.json`. Since T22-08 every screen fails (`reworked: ["*"]`).
 * @see docs/06_ui_ux.md §3.3
 */

/** A rule broken on a screen. */
export interface RuleFinding {
  readonly rule: 1 | 2 | 3 | 4 | 5;
  readonly where: string;
  readonly text: string;
}

/** The limits (screen-rules.allow.json `limits`). */
export interface RuleLimits {
  /** A parenthesis's inside at most (characters). */
  readonly paren: number;
  /** A portrait screen's characters at most. */
  readonly chars: number;
}

/** The exceptions: a screen (or `*`), a rule, a text it matches (substring; absent = any), the reason. */
export interface RuleAllow {
  readonly screen: string;
  readonly rule: RuleFinding['rule'];
  readonly match?: string;
  readonly reason: string;
}

export interface RulesConfig {
  readonly limits: RuleLimits;
  /** The screens reworked so far: a violation there fails the run. `a/*` takes every screen under `a/`, `*` every screen (T22-08). */
  readonly reworked: readonly string[];
  readonly allow: readonly RuleAllow[];
}

/** The rules' names in the report. */
export const RULE_NAMES: Readonly<Record<RuleFinding['rule'], string>> = {
  1: '主ボタンは1つ',
  2: '小数なし',
  3: '括弧書きの説明なし',
  4: 'タップの手触り',
  5: '文字数 約200字',
};

/**
 * Runs in the page (`page.evaluate`): self-contained, nothing from outside but its argument.
 * @see docs/06 §3.3 (きまりの確認)
 */
export const screenRules = (lim: RuleLimits): RuleFinding[] => {
  const out: RuleFinding[] = [];
  const shown = (e: Element) => {
    if (e.closest('[aria-hidden=true], [hidden], .sr-only, .visually-hidden')) return false;
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const cs = getComputedStyle(e);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01;
  };
  const onScreen = (r: DOMRect) => r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth && r.width > 0 && r.height > 0;
  const nameOf = (e: Element) => `${e.tagName.toLowerCase()}${e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : ''}`;
  const label = (e: Element) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 16);
  // ① One primary button per layer: the screen, and each open sheet or dialog on its own.
  const layers = new Map<Element, Element[]>();
  for (const p of document.querySelectorAll('[data-primary]')) {
    if (!shown(p)) continue;
    const layer = p.closest('.sheet, [role=dialog]') ?? document.body;
    layers.set(layer, [...(layers.get(layer) ?? []), p]);
  }
  for (const [layer, ps] of layers) if (ps.length > 1) out.push({ rule: 1, where: layer === document.body ? 'screen' : nameOf(layer), text: ps.map(label).join(' / ') });
  // The texts on screen (②, ③, ⑤).
  // A sheet or a dialog open over the screen: only its characters are read (rule ⑤).
  const overlays = [...document.querySelectorAll('.sheet, [role=dialog][aria-modal=true]')].filter(shown);
  const top = overlays.at(-1);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let chars = 0;
  const blocks = new Map<string, number>();
  const seen = new Set<string>();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.nodeValue ?? '';
    if (!text.trim()) continue;
    const el = n.parentElement;
    if (!el || el.closest('script, style, noscript, template') || !shown(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    if (![...range.getClientRects()].some(onScreen)) continue;
    const where = nameOf(el);
    // ② Decimals (money as $12.4M and the analysis layer allowed).
    if (!el.closest('[data-analysis]')) {
      const bare = text.replace(/\$\d+(?:\.\d)?[MK]/g, '');
      for (const m of bare.matchAll(/\d+\.\d+/g)) {
        const k = `2|${m[0]}|${where}`;
        if (!seen.has(k)) out.push({ rule: 2, where, text: text.trim().slice(0, 24) });
        seen.add(k);
      }
    }
    // ③ A parenthesis explaining more than `paren` characters.
    for (const m of text.matchAll(/（([^（）]*)）/g)) if ([...m[1]!].length > lim.paren) out.push({ rule: 3, where, text: m[0].slice(0, 24) });
    // ⑤ The characters on a portrait screen; the conversation's lines not counted.
    // (`data-content`: the lesson itself, a word's example and notes, read like her lines.)
    if ((!top || top.contains(el)) && !el.closest('.ds-bubble, [role=log], .event-player, .study-bubble, [data-dialogue], [data-content], .topbar, .tabbar, .skip-link')) {
      const n = [...text.replace(/\s+/g, '')].length;
      chars += n;
      // Where the characters are (the report's hint for the fix): the nearest row, list or block.
      const block = nameOf(el.closest('li, dl, p, h2, h3, header, [role=tablist]') ?? el);
      blocks.set(block, (blocks.get(block) ?? 0) + n);
    }
  }
  if (window.innerWidth < window.innerHeight && chars > lim.chars) {
    const most = [...blocks].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3);
    out.push({ rule: 5, where: 'screen', text: `${chars}字 ${most.map(([k, v]) => `${k} ${v}`).join('・')}` });
  }
  // ④ The main pressable parts wired to the tap's feel.
  for (const e of document.querySelectorAll('button.primary, button.gold, .ds-btn, .ds-tile, .ds-choice, [role=tab]')) {
    if ((e as HTMLButtonElement).disabled || !shown(e) || !onScreen(e.getBoundingClientRect())) continue;
    if (!e.hasAttribute('data-feel')) out.push({ rule: 4, where: nameOf(e), text: label(e) });
  }
  return out;
};

/** Whether an exception covers a finding. */
export function allowed(f: RuleFinding, screen: string, allow: readonly RuleAllow[]): RuleAllow | undefined {
  return allow.find((a) => (a.screen === '*' || a.screen === screen) && a.rule === f.rule && (a.match === undefined || f.text.includes(a.match) || f.where.includes(a.match)));
}

/** A screen's findings in one view. */
export interface ScreenFindings {
  readonly view: string;
  readonly screen: string;
  readonly found: readonly RuleFinding[];
}

/**
 * The run's verdict: the failures (a reworked screen's findings not allowed) and the report's lines.
 * @see docs/06 §3.3
 */
export function judgeRules(all: readonly ScreenFindings[], cfg: RulesConfig): { failures: string[]; report: string[] } {
  const failures: string[] = [];
  const rows: string[] = [];
  const counts = new Map<string, number>();
  for (const s of [...all].sort((a, b) => (a.screen < b.screen ? -1 : a.screen > b.screen ? 1 : a.view < b.view ? -1 : a.view > b.view ? 1 : 0))) {
    const reworked = cfg.reworked.some((r) => r === '*' || r === s.screen || (r.endsWith('/*') && s.screen.startsWith(r.slice(0, -1))));
    for (const f of s.found) {
      const ok = allowed(f, s.screen, cfg.allow);
      const mark = ok ? `許可（${ok.reason}）` : reworked ? '**失敗**' : '直し残し';
      rows.push(`| ${s.screen} | ${s.view} | ${f.rule} ${RULE_NAMES[f.rule]} | \`${f.where}\` | ${f.text.replace(/\|/g, '｜')} | ${mark} |`);
      if (!ok) counts.set(`${f.rule}`, (counts.get(`${f.rule}`) ?? 0) + 1);
      if (!ok && reworked) failures.push(`${s.view} ${s.screen}: rule ${f.rule} (${RULE_NAMES[f.rule]}) ${f.where} 「${f.text}」`);
    }
  }
  const screens = new Set(all.map((s) => s.screen));
  const report = [
    '# 画面のきまりの確認（T18-04）',
    '',
    '`pnpm layout-check` が出す（`docs/06` §3.3、`docs/05` §14 の KPI8）。対象の画面（T22-08 から全画面）は違反があれば失敗。例外は `apps/desktop/scripts/screen-rules.allow.json`（理由つき）。',
    '',
    `- 失敗の対象：${cfg.reworked.includes('*') ? '全画面（T22-08）' : cfg.reworked.join('、')}`,
    `- 確かめた画面：${screens.size}`,
    `- 失敗：${failures.length}`,
    ...([1, 2, 3, 4, 5] as const).map((r) => `- きまり${r}（${RULE_NAMES[r]}）の直し残し：${counts.get(`${r}`) ?? 0}`),
    '',
    '| 画面 | 機種 | きまり | 場所 | 中身 | 判定 |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
  ];
  return { failures, report };
}
