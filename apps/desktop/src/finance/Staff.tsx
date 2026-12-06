/**
 * The staff (T4-11, docs/06 §4.13): the club's coaches and scouts (ratings, salary, contract,
 * abilities they can teach), extensions, firing with its severance, and the market to hire from
 * (former players of the league marked). Teaching itself comes with T5-09.
 * @see docs/02_gdd.md §8.6, docs/06_ui_ux.md §4.13
 */
import { useState } from 'react';
import type { StaffRole } from '@etoile/content';
import type { StaffData, StaffView } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { Explain } from '../ui/Explain.tsx';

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
  return (
    <section className="staff" aria-label={t('staff.heading')}>
      <h2>{t('staff.heading')}</h2>
      <Explain>
        <p className="help">{t('staff.help')}</p>
      </Explain>
      {error && <p role="status">{error}</p>}
      <table className="roster">
        <thead>
          <tr>
            <th>{t('staff.col.role')}</th>
            <th>{t('staff.col.name')}</th>
            <th>{t('staff.col.ratings')}</th>
            <th>{t('staff.col.salary')}</th>
            <th>{t('staff.col.years')}</th>
            <th>{t('staff.col.teach')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {ROLES.flatMap((r) => {
            const mine = data.staff.filter((s) => s.role === r);
            const rows = mine.map((s) => (
              <tr key={s.id}>
                <td>
                  {/* The role in full, or its short name on a portrait screen (T11-09). */}
                  <span className="role-full">{tk(`staff.role.${r}`)}</span>
                  <span className="role-short" aria-hidden="true">
                    {tk(`staff.roleShort.${r}`)}
                  </span>
                </td>
                <td>
                  {s.name}（{t('staff.age', { n: s.age })}）{s.former ? ` ${t('staff.former')}` : ''}
                </td>
                <td className="chips">
                  {ratingsText(s)
                    .split(t('staff.ratingSep'))
                    .map((x) => (
                      <span key={x} className="stat">
                        {x}
                      </span>
                    ))}
                </td>
                <td>{m(s.salary)}</td>
                <td>{t('staff.years', { n: Math.max(0, s.yearsLeft) })}</td>
                <td>{teach(s)}</td>
                <td>
                  {s.yearsLeft <= 1 && (
                    <button type="button" onClick={() => act(() => onExtend(s.id))}>
                      {t('staff.extend')}
                    </button>
                  )}{' '}
                  {confirm === s.id ? (
                    <>
                      {t('staff.fireConfirm', { m: (s.salary * Math.max(0, s.yearsLeft) * data.severance).toFixed(2) })}{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setConfirm(null);
                          void act(() => onFire(s.id));
                        }}
                      >
                        {t('staff.fire')}
                      </button>{' '}
                      <button type="button" onClick={() => setConfirm(null)}>
                        {t('finance.cancel')}
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setConfirm(s.id)}>
                      {t('staff.fire')}
                    </button>
                  )}
                </td>
              </tr>
            ));
            return mine.length < data.roles[r].min
              ? [
                  ...rows,
                  <tr key={`${r}-empty`}>
                    <td>{tk(`staff.role.${r}`)}</td>
                    <td colSpan={6}>{t('staff.vacant')}</td>
                  </tr>,
                ]
              : rows;
          })}
        </tbody>
      </table>

      <h3>{t('staff.market')}</h3>
      <Explain>
        <p className="help">{t('staff.marketHelp', { years: data.contractYears })}</p>
      </Explain>
      <div role="tablist" aria-label={t('staff.market')}>
        {ROLES.map((r) => (
          <button key={r} type="button" role="tab" aria-selected={role === r} onClick={() => setRole(r)}>
            {t('staff.roleCount', { role: tk(`staff.role.${r}`), n: data.roles[r].n, max: data.roles[r].max })}
          </button>
        ))}
      </div>
      <table className="roster">
        <thead>
          <tr>
            <th>{t('staff.col.name')}</th>
            <th>{t('staff.col.overall')}</th>
            <th>{t('staff.col.ratings')}</th>
            <th>{t('staff.col.salary')}</th>
            <th>{t('staff.col.teach')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.market
            .filter((s) => s.role === role)
            .map((s) => (
              <tr key={s.id}>
                <td>
                  {s.name}（{t('staff.age', { n: s.age })}）{s.former ? ` ${t('staff.former')}` : ''}
                </td>
                <td>{s.overall}</td>
                <td>{ratingsText(s)}</td>
                <td>{m(s.ask ?? s.salary)}</td>
                <td>{teach(s)}</td>
                <td>
                  <button
                    type="button"
                    disabled={data.roles[role].n >= data.roles[role].max}
                    onClick={() => act(() => onHire(s.id))}
                  >
                    {t('staff.hire')}
                  </button>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </section>
  );
}
