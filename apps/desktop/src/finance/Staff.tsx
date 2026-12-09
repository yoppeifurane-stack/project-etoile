/**
 * The staff (T4-11, docs/06 §4.13): the club's coaches and scouts (ratings, salary, contract,
 * abilities they can teach), extensions, firing with its severance, and the market to hire from
 * (former players of the league marked). Teaching itself comes with T5-09. The staff and the market
 * are row cards with the ratings as chips (T12-16, docs/06 §3.2). Reworked to the screen rules
 * (T21-07, きまり5): a row is the role, the name, the overall and the salary; pressed, the ratings,
 * what they teach and the buttons (hiring a secondary button: one primary per screen).
 * @see docs/02_gdd.md §8.6, docs/06_ui_ux.md §4.13, §3.2, §3.3
 */
import { useState } from 'react';
import type { StaffRole } from '@etoile/content';
import type { StaffData, StaffView } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { moneyM as m, shortName } from '../i18n/format.ts';
import { About } from '../ui/About.tsx';
import { Tabs } from '../ui/Tabs.tsx';
import { Button } from '../ui/controls.tsx';
import { tapProps } from '../ui/feel.ts';
const ROLES: readonly StaffRole[] = ['HC', 'OC', 'DC', 'SCOUT'];

/** The ratings that matter for the role, in words. */
function ratingsText(s: StaffView): string {
  const r = s.ratings;
  if (s.role === 'SCOUT')
    return t('staff.ratings.scout', { v: r.scouting, spec: r.specialty ? (/^[A-Z]{2}$/.test(r.specialty) && ['US', 'FR', 'BE', 'QC'].includes(r.specialty) ? tk(`region.${r.specialty}`) : r.specialty) : t('list.none') });
  if (s.role === 'OC') return t('staff.ratings.oc', { call: r.offPlaycalling, dev: r.development });
  if (s.role === 'DC') return t('staff.ratings.dc', { call: r.defPlaycalling, dev: r.development });
  return t('staff.ratings.hc', {
    off: r.offPlaycalling,
    def: r.defPlaycalling,
    adapt: r.adaptability,
    gm: r.gameManagement,
    disc: r.discipline,
    dev: r.development,
  });
}

/** The ratings as chips (T11-09). */
function Ratings({ s }: { s: StaffView }) {
  return (
    <span className="mg-chips">
      {ratingsText(s)
        .split(t('staff.ratingSep'))
        .map((x) => (
          <span key={x} className="ds-chip-static">
            {x}
          </span>
        ))}
    </span>
  );
}

/** The staff screen. @see docs/06 §4.13, §3.2 */
export function Staff({
  data,
  onHire,
  onFire,
  onExtend,
}: {
  data: StaffData;
  onHire: (id: number) => Promise<void>;
  onFire: (id: number) => Promise<void>;
  onExtend: (id: number) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [role, setRole] = useState<StaffRole>('HC');
  const [opened, setOpened] = useState<number | null>(null);
  const toggle = (id: number) => tapProps({ onClick: () => setOpened(opened === id ? null : id) });
  const act = async (f: () => Promise<void>) => {
    try {
      setError(null);
      await f();
    } catch {
      setError(t('staff.cannot'));
    }
  };
  const teach = (s: StaffView) =>
    s.teachable.length
      ? s.teachable.map((a) => t('staff.teachOne', { name: a.name, rarity: tk(`rarity.${a.rarity}`) })).join(t('list.sep'))
      : '—';
  const name = (s: StaffView) => (
    <span className="mg-row-head">
      <span className="mg-row-name">{shortName(s.name)}</span>
      {s.former && <span className="ds-chip-static mg-chip-gold">{t('staff.former')}</span>}
    </span>
  );
  return (
    <section className="staff mg-screen" aria-label={t('staff.heading')}>
      <div className="mg-head">
        <h2>{t('staff.heading')}</h2>
        <About title={t('staff.heading')}>
          <p className="help">{t('staff.help')}</p>
          <p className="help">{t('staff.marketHelp', { years: data.contractYears })}</p>
        </About>
      </div>
      {error && (
        <p role="status" className="mg-note mg-error">
          {error}
        </p>
      )}
      <ul className="ds-rowcards mg-list" aria-label={t('staff.heading')}>
        {ROLES.flatMap((r) => {
          const mine = data.staff.filter((s) => s.role === r);
          const rows = mine.map((s) => (
            <li key={s.id} className={`ds-rowcard mg-row${opened === s.id ? ' open' : ''}`}>
              <button type="button" className="ds-rowcard-main mg-row-open" aria-expanded={opened === s.id} {...toggle(s.id)}>
                <span className="mg-role">{tk(`staff.roleShort.${r}`)}</span>
                {name(s)}
                <span className="mg-meta ds-num">
                  <span>{t('staff.overallShort', { n: s.overall })}</span>
                  <span>{t('staff.years', { n: Math.max(0, s.yearsLeft) })}</span>
                </span>
              </button>
              {opened === s.id && (
                <>
                  <span className="mg-meta">
                    <span className="mg-item">{s.name}</span>
                    <span className="mg-item">{tk(`staff.role.${r}`)}</span>
                    <span className="mg-item">{t('staff.age', { n: s.age })}</span>
                    <span className="mg-item ds-num">{m(s.salary)}</span>
                  </span>
                  <Ratings s={s} />
                  <span className="mg-meta">
                    <span className="mg-item">
                      {t('staff.col.teach')} <b>{teach(s)}</b>
                    </span>
                  </span>
                </>
              )}
              {opened !== s.id && confirm !== s.id ? null : confirm === s.id ? (
                <span className="mg-confirm">
                  <span>{t('staff.fireConfirm', { m: m(s.salary * Math.max(0, s.yearsLeft) * data.severance) })}</span>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setConfirm(null);
                      void act(() => onFire(s.id));
                    }}
                  >
                    {t('staff.fire')}
                  </Button>
                  <Button onClick={() => setConfirm(null)}>{t('finance.cancel')}</Button>
                </span>
              ) : (
                <span className="mg-actions">
                  {s.yearsLeft <= 1 && (
                    <Button variant="secondary" onClick={() => act(() => onExtend(s.id))}>
                      {t('staff.extend')}
                    </Button>
                  )}
                  <Button onClick={() => setConfirm(s.id)}>{t('staff.fire')}</Button>
                </span>
              )}
            </li>
          ));
          return mine.length < data.roles[r].min
            ? [
                ...rows,
                <li key={`${r}-empty`} className="ds-rowcard mg-row mg-vacant">
                  <span className="ds-rowcard-main">
                    <span className="mg-role">{tk(`staff.roleShort.${r}`)}</span>
                    <span className="mg-row-name">{t('staff.vacant')}</span>
                  </span>
                </li>,
              ]
            : rows;
        })}
      </ul>

      <h3>{t('staff.market')}</h3>
      <Tabs
        label={t('staff.market')}
        value={role}
        onChange={setRole}
        tabs={ROLES.map((r) => ({ id: r, label: t('staff.roleCount', { role: tk(`staff.roleShort.${r}`), n: data.roles[r].n, max: data.roles[r].max }) }))}
      />
      <ul className="ds-rowcards mg-list" aria-label={tk(`staff.role.${role}`)}>
        {data.market
          .filter((s) => s.role === role)
          .map((s) => (
            <li key={s.id} className={`ds-rowcard mg-row${opened === s.id ? ' open' : ''}`}>
              <button type="button" className="ds-rowcard-main mg-row-open" aria-expanded={opened === s.id} {...toggle(s.id)}>
                {name(s)}
                <span className="mg-meta ds-num">
                  <span>{t('staff.overallShort', { n: s.overall })}</span>
                  <span>{m(s.ask ?? s.salary)}</span>
                </span>
              </button>
              {opened === s.id && (
                <>
                  <span className="mg-meta">
                    <span className="mg-item">{s.name}</span>
                    <span className="mg-item">{t('staff.age', { n: s.age })}</span>
                  </span>
                  <Ratings s={s} />
                  <span className="mg-meta">
                    <span className="mg-item">
                      {t('staff.col.teach')} <b>{teach(s)}</b>
                    </span>
                  </span>
                  <span className="mg-actions">
                    <Button variant="secondary" disabled={data.roles[role].n >= data.roles[role].max} onClick={() => act(() => onHire(s.id))}>
                      {t('staff.hire')}
                    </Button>
                  </span>
                </>
              )}
            </li>
          ))}
      </ul>
    </section>
  );
}
