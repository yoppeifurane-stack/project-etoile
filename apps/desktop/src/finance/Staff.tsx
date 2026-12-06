/**
 * The staff (T4-11, docs/06 §4.13): the club's coaches and scouts (ratings, salary, contract,
 * abilities they can teach), extensions, firing with its severance, and the market to hire from
 * (former players of the league marked). Teaching itself comes with T5-09. The staff and the market
 * are row cards with the ratings as chips (T12-16, docs/06 §3.2).
 * @see docs/02_gdd.md §8.6, docs/06_ui_ux.md §4.13, §3.2
 */
import { useState } from 'react';
import type { StaffRole } from '@etoile/content';
import type { StaffData, StaffView } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { Explain } from '../ui/Explain.tsx';
import { Tabs } from '../ui/Tabs.tsx';
import { Button } from '../ui/controls.tsx';

const m = (x: number) => t('contracts.money', { m: x.toFixed(2) });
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
      <span className="mg-row-name">{s.name}</span>
      <span className="mg-item">{t('staff.age', { n: s.age })}</span>
      {s.former && <span className="ds-chip-static mg-chip-gold">{t('staff.former')}</span>}
    </span>
  );
  return (
    <section className="staff mg-screen" aria-label={t('staff.heading')}>
      <h2>{t('staff.heading')}</h2>
      <Explain>
        <p className="help">{t('staff.help')}</p>
      </Explain>
      {error && (
        <p role="status" className="mg-note mg-error">
          {error}
        </p>
      )}
      <ul className="ds-rowcards mg-list" aria-label={t('staff.heading')}>
        {ROLES.flatMap((r) => {
          const mine = data.staff.filter((s) => s.role === r);
          const rows = mine.map((s) => (
            <li key={s.id} className="ds-rowcard mg-row">
              <span className="ds-rowcard-main">
                <span className="mg-role">{tk(`staff.role.${r}`)}</span>
                {name(s)}
                <Ratings s={s} />
                <span className="mg-meta">
                  <span className="mg-item">
                    {t('staff.col.salary')} <b className="ds-num">{m(s.salary)}</b>
                  </span>
                  <span className="mg-item">
                    {t('staff.col.years')} <b className="ds-num">{t('staff.years', { n: Math.max(0, s.yearsLeft) })}</b>
                  </span>
                  <span className="mg-item">
                    {t('staff.col.teach')} <b>{teach(s)}</b>
                  </span>
                </span>
              </span>
              {confirm === s.id ? (
                <span className="mg-confirm">
                  <span>{t('staff.fireConfirm', { m: (s.salary * Math.max(0, s.yearsLeft) * data.severance).toFixed(2) })}</span>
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
                    <span className="mg-role">{tk(`staff.role.${r}`)}</span>
                    <span className="mg-row-name">{t('staff.vacant')}</span>
                  </span>
                </li>,
              ]
            : rows;
        })}
      </ul>

      <h3>{t('staff.market')}</h3>
      <Explain>
        <p className="help">{t('staff.marketHelp', { years: data.contractYears })}</p>
      </Explain>
      <Tabs
        label={t('staff.market')}
        value={role}
        onChange={setRole}
        tabs={ROLES.map((r) => ({ id: r, label: t('staff.roleCount', { role: tk(`staff.role.${r}`), n: data.roles[r].n, max: data.roles[r].max }) }))}
      />
      <ul className="ds-rowcards mg-list" aria-label={tk(`staff.role.${role}`)}>
        {data.market
          .filter((s) => s.role === role)
          .map((s) => (
            <li key={s.id} className="ds-rowcard mg-row">
              <span className="ds-rowcard-main">
                {name(s)}
                <Ratings s={s} />
                <span className="mg-meta">
                  <span className="mg-item">
                    {t('staff.col.overall')} <b className="ds-num">{s.overall}</b>
                  </span>
                  <span className="mg-item">
                    {t('staff.col.salary')} <b className="ds-num">{m(s.ask ?? s.salary)}</b>
                  </span>
                  <span className="mg-item">
                    {t('staff.col.teach')} <b>{teach(s)}</b>
                  </span>
                </span>
              </span>
              <Button variant="primary" disabled={data.roles[role].n >= data.roles[role].max} onClick={() => act(() => onHire(s.id))}>
                {t('staff.hire')}
              </Button>
            </li>
          ))}
      </ul>
    </section>
  );
}
