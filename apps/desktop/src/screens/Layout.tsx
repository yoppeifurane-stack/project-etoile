/**
 * The common layout (docs/06 §3): the header (season, the club's record and place, money, cap,
 * learning, notifications, next week) over the left menu and the main area. Sections without a
 * screen yet are shown but disabled. The team colour is used only in the header band (§3.1).
 * @see docs/06_ui_ux.md §3, §3.1
 */
import type { ReactNode } from 'react';
import type { DashboardData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { formatRecord, formatTurn } from '../i18n/format.ts';

export const SECTIONS = [
  'DASHBOARD', 'ROSTER', 'PLAYERS', 'TACTICS', 'TRAINING', 'MATCHES', 'LEAGUE', 'SCOUTING',
  'CONTRACTS', 'FINANCE', 'CHARACTERS', 'VOCABULARY', 'HISTORY', 'SETTINGS',
] as const; // prettier-ignore
export type Section = (typeof SECTIONS)[number];

export function Layout({
  data,
  section,
  available,
  onNavigate,
  children,
}: {
  data: DashboardData | null;
  section: Section;
  /** The sections that have a screen. */
  available: ReadonlySet<Section>;
  onNavigate: (s: Section) => void;
  children: ReactNode;
}) {
  const u = data?.user;
  return (
    <div className="layout">
      <header
        className="topbar"
        style={u ? { borderTopColor: u.colors.primary, borderBottomColor: u.colors.secondary } : {}}
      >
        <span className="brand">★ {t('layout.league')}</span>
        {data && u && (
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
        <span>{t('layout.funds', { value: t('layout.notSet') })}</span>
        <span>{t('layout.cap', { value: t('layout.notSet') })}</span>
        <span>{t('layout.learning', { value: t('layout.notSet') })}</span>
        <span>{t('layout.notifications', { n: 0 })}</span>
        <button type="button" disabled title={t('layout.nextWeekBlocked')}>
          {t('layout.nextWeek')}
        </button>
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
                onClick={() => onNavigate(s)}
              >
                <span className="nav-code">{s}</span>
                <span className="nav-name">{t(`nav.${s}`)}</span>
              </button>
            );
          })}
        </nav>
        <div className="main">{children}</div>
      </div>
    </div>
  );
}
