/**
 * The common layout (docs/06 §3): the header (season, the club's record and place, money, cap,
 * learning, notifications, next week) over the left menu and the main area. Sections without a
 * screen yet are shown but disabled. The team colour is used only in the header band (§3.1).
 * On a portrait screen (T6-06, docs/06 §9) the menu gives way to the tabs at the bottom; 「他」
 * opens the whole menu.
 * @see docs/06_ui_ux.md §3, §3.1, §9
 */
import type { CSSProperties } from 'react';
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import type { DashboardData } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { Icon, type IconName } from '../ui/icons/index.ts';
import { formatRecord, formatTurn } from '../i18n/format.ts';
import { usePortrait } from '../ui/media.ts';
import { FlowControl, PagedFlow } from '../ui/PagedFlow.tsx';
import { fitAll, rowPairs } from '../ui/fit.ts';
import { Sheet } from '../ui/Sheet.tsx';

export const SECTIONS = [
  'DASHBOARD', 'ROSTER', 'PLAYERS', 'TACTICS', 'TRAINING', 'MATCHES', 'LEAGUE', 'SCOUTING',
  'CONTRACTS', 'FINANCE', 'CHARACTERS', 'VOCABULARY', 'HISTORY', 'SETTINGS',
] as const; // prettier-ignore
export type Section = (typeof SECTIONS)[number];

/** The portrait screen's tabs (docs/06 §4.0): home, team, games, learning (the rest under 「他」). */
const TABS = [
  ['DASHBOARD', 'tab.home', 'home'],
  ['ROSTER', 'tab.team', 'person'],
  ['MATCHES', 'tab.matches', 'ball'],
  ['VOCABULARY', 'tab.learning', 'book'],
] as const satisfies readonly (readonly [Section, MessageKey, IconName])[];

/** Keeps what is under `ref` fitted to its width on a portrait screen, as it changes (T10-03). */
export function useFitWidth(ref: RefObject<HTMLElement | null>, on: boolean, again?: unknown) {
  useEffect(() => {
    const root = ref.current;
    if (!root || !on) return;
    let frame = 0;
    let fitting = false;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // The section's own width inside its padding (T12-18: no pages; the flow's view has no box).
        const cs = getComputedStyle(root);
        const width = root.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
        fitting = true;
        fitAll(root, width);
        fitting = false;
      });
    };
    fit();
    const mo = new MutationObserver(() => !fitting && fit());
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
    ro?.observe(root);
    const typed = (e: Event) => e.target instanceof HTMLTextAreaElement && fit();
    root.addEventListener('input', typed);
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      ro?.disconnect();
      root.removeEventListener('input', typed);
    };
  }, [ref, on, again]);
}

export function Layout({
  data,
  section,
  available,
  onNavigate,
  onHelp,
  compact = false,
  bare = false,
  children,
}: {
  data: DashboardData | null;
  section: Section;
  /** A screen with its own score (the match, T11-01): the season's line is left out of the bar. */
  compact?: boolean;
  /** The sections that have a screen. */
  available: ReadonlySet<Section>;
  onNavigate: (s: Section) => void;
  /** The screen's 「？」 (T7-04, docs/06 §8): its help and the glossary. */
  onHelp?: () => void;
  /** The home (T25-01, docs/06 §4.0): on a phone held upright the bar is left out — the home's header has the day, the record and the 「？」. */
  bare?: boolean;
  children: ReactNode;
}) {
  const u = data?.user;
  const [menu, setMenu] = useState(false);
  // The section scrolls (T12-18); a screen that is one by itself (the stage, the match, a session) is held to the height left.
  const portrait = usePortrait();
  const [fixed, setFixed] = useState(0);
  const control = useCallback((on: boolean) => setFixed((n) => n + (on ? 1 : -1)), []);
  // The width fitted (T10-03): wide tables lose columns, wide figures shrink, text boxes grow.
  const mainRef = useRef<HTMLDivElement>(null);
  useFitWidth(mainRef, portrait, section);
  const [row, setRow] = useState<{ title: string; pairs: { label: string; value: string }[] } | null>(null);
  const openRow = (e: MouseEvent<HTMLDivElement>) => {
    if (!portrait) return;
    const target = e.target as Element;
    const tr = target.closest('tr');
    if (!tr || !tr.closest('table.has-hidden tbody') || tr.classList.contains('clickable')) return;
    if (target.closest('button, a, input, select, textarea, label')) return;
    const pairs = rowPairs(tr as HTMLTableRowElement);
    setRow({ title: pairs.find((p) => /[^\d\s.#-]/.test(p.value))?.value ?? pairs[0]?.value ?? '', pairs });
  };
  const navigate = (s: Section) => {
    setMenu(false);
    onNavigate(s);
  };
  return (
    <div
      className={`layout${menu ? ' menu-open' : ''}${bare ? ' bare-home' : ''}`}
      // The team's colours on the heading bands (T12-01).
      style={u ? ({ '--team': u.colors.primary, '--team-2': u.colors.secondary } as CSSProperties) : undefined}
    >
      {/* To the screen past the header and the menu by keyboard (docs/06 §7, T7-05). */}
      <a className="skip-link" href="#main">
        {t('a11y.skip')}
      </a>
      <header
        className="topbar"
        style={u ? { borderTopColor: u.colors.primary, borderBottomColor: u.colors.secondary } : {}}
      >
        <span className="brand">★ {t('layout.league')}</span>
        {data && u && !compact && (
          <>
            <span>{t('layout.season', { year: data.year, turn: formatTurn(data.turnCode) })}</span>
            <span>
              {t('layout.record', {
                abbr: u.abbr,
                record: formatRecord(u.wins, u.losses, u.ties),
                division: u.divisionName,
                place: u.place,
              })}
            </span>
          </>
        )}
        {onHelp && (
          <button type="button" className="help-button" onClick={onHelp} aria-label={t('help.openLabel')} title={t('help.openLabel')}>
            {t('help.open')}
          </button>
        )}
      </header>
      <div className="frame">
        <nav className="sidebar" aria-label={t('layout.menu')}>
          {SECTIONS.map((s) => {
            const ok = available.has(s);
            return (
              <button
                key={s}
                type="button"
                className={s === section ? 'active' : ''}
                aria-current={s === section ? 'page' : undefined}
                disabled={!ok}
                title={ok ? t(`nav.${s}`) : `${t(`nav.${s}`)}（${t('layout.soon')}）`}
                onClick={() => navigate(s)}
              >
                <span className="nav-code">{s}</span>
                <span className="nav-name">{t(`nav.${s}`)}</span>
              </button>
            );
          })}
        </nav>
        {/* The section's screen comes in softly (T7-03). */}
        <div className={`main screen-in${fixed > 0 ? '' : ' scrolls'}`} id="main" tabIndex={-1} key={section} ref={mainRef} onClick={openRow}>
          <FlowControl.Provider value={control}>
            <PagedFlow enabled={false} className={fixed > 0 ? 'fixed-screen' : ''}>
              {children}
            </PagedFlow>
          </FlowControl.Provider>
          {row && (
            <Sheet title={row.title} onClose={() => setRow(null)}>
              <dl className="row-sheet">
                {row.pairs.map((p, i) => (
                  <div key={i}>
                    <dt>{p.label}</dt>
                    <dd>{p.value}</dd>
                  </div>
                ))}
              </dl>
            </Sheet>
          )}
        </div>
      </div>
      {/* The portrait screen's tabs (docs/06 §4.0, §9): home, team, games, learning, the rest. */}
      <nav className="tabbar" aria-label={t('tab.label')}>
        {TABS.map(([s, key, icon]) => (
          <button
            key={s}
            type="button"
            className={s === section && !menu ? 'active' : ''}
            aria-current={s === section && !menu ? 'page' : undefined}
            onClick={() => navigate(s)}
          >
            <Icon name={icon} size={22} />
            <span>{t(key)}</span>
          </button>
        ))}
        {/* 「他」 is the one chosen when the menu is open or the section is not on the tabs (T11-01). */}
        <button
          type="button"
          className={menu || !TABS.some(([s]) => s === section) ? 'active' : ''}
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          <Icon name="list" size={22} />
          <span>{t('tab.more')}</span>
        </button>
      </nav>
    </div>
  );
}
