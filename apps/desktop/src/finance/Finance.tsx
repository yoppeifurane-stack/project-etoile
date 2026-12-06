/**
 * Finance and facilities (T4-10, docs/06 §4.13): cash, the loan and the crisis, the cap's use,
 * this season's income and expenses by category with a bar per turn, last season's total, the
 * scouting budget and the five facilities (level, effect, upkeep, the next level's cost and time,
 * work under way). The staff come with T4-11.
 * @see docs/02_gdd.md §8, docs/06_ui_ux.md §4.13
 */
import { useState } from 'react';
import type { FacilityKind } from '@etoile/content';
import type { FacilityView, FinanceData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { Explain } from '../ui/Explain.tsx';

const m = (x: number) => t('contracts.money', { m: x.toFixed(2) });

/** A facility's effect in words (training ×, recovery ×, scouting ×, seats, initial points). */
function effectText(kind: FacilityKind, v: number): string {
  if (kind === 'STADIUM') return t('finance.effect.STADIUM', { n: v.toLocaleString('ja-JP') });
  if (kind === 'ACADEMY') return t('finance.effect.ACADEMY', { n: v });
  return tk(`finance.effect.${kind}`, { x: v.toFixed(2) });
}

export function Finance({
  data,
  onUpgrade,
  onBudget,
}: {
  data: FinanceData;
  onUpgrade: (kind: FacilityKind) => Promise<void>;
  onBudget: (budget: number) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<FacilityKind | null>(null);
  const top = Math.max(1, ...data.turns.map((x) => Math.abs(x.net)));
  const row = (f: FacilityView) => (
    <tr key={f.kind}>
      <th scope="row">{tk(`finance.facility.${f.kind}`)}</th>
      <td>{t('finance.level', { n: f.level })}</td>
      <td>{effectText(f.kind, f.effect)}</td>
      <td>{m(f.upkeep)}</td>
      <td>
        {f.upgrading ? (
          t('finance.building', { to: f.upgrading.to, n: f.upgrading.turnsLeft })
        ) : f.next ? (
          confirm === f.kind ? (
            <>
              {t('finance.confirm', { to: f.next.to, cost: f.next.cost.toFixed(1), n: f.next.weeks })}{' '}
              <button
                type="button"
                onClick={async () => {
                  setConfirm(null);
                  try {
                    setError(null);
                    await onUpgrade(f.kind);
                  } catch {
                    setError(t('finance.cannot'));
                  }
                }}
              >
                {t('finance.order')}
              </button>{' '}
              <button type="button" onClick={() => setConfirm(null)}>
                {t('finance.cancel')}
              </button>
            </>
          ) : (
            <button type="button" className="wrap" disabled={data.crisis} onClick={() => setConfirm(f.kind)}>
              {t('finance.upgrade', { to: f.next.to, cost: f.next.cost.toFixed(1), n: f.next.weeks, effect: effectText(f.kind, f.next.effect) })}
            </button>
          )
        ) : (
          t('finance.max')
        )}
      </td>
    </tr>
  );
  return (
    <section className="finance" aria-label={t('finance.heading')}>
      <h2>{t('finance.heading')}</h2>
      {data.crisis && <p role="alert">{t('finance.crisis')}</p>}
      {error && <p role="status">{error}</p>}
      <dl className="kv">
        <dt>{t('finance.cash')}</dt>
        <dd>{m(data.cash)}</dd>
        <dt>{t('finance.loan')}</dt>
        <dd>{t('finance.loanValue', { m: data.loan.toFixed(2), max: data.loanMax.toFixed(0), rate: (data.loanRate * 100).toFixed(0) })}</dd>
        <dt>{t('finance.popularity')}</dt>
        <dd>{data.popularity}</dd>
        <dt>{t('finance.market')}</dt>
        <dd>{data.market}</dd>
        <dt>{t('finance.cap')}</dt>
        <dd>{t('finance.capValue', { payroll: data.cap.payroll.toFixed(1), cap: data.cap.cap.toFixed(1), floor: data.cap.floor.toFixed(1) })}</dd>
        <dt>{t('finance.budget')}</dt>
        <dd>
          <label>
            <select
              aria-label={t('finance.budget')}
              value={data.budget.value}
              onChange={(e) => void onBudget(Number(e.target.value))}
            >
              {Array.from({ length: Math.round((data.budget.max - data.budget.min) * 2) + 1 }, (_, i) => data.budget.min + i / 2).map((v) => (
                <option key={v} value={v}>
                  {m(v * data.budget.scale)}
                </option>
              ))}
            </select>
          </label>{' '}
          <span className="help">{t('finance.budgetHelp')}</span>
        </dd>
      </dl>

      <h3>{t('finance.season', { year: data.year })}</h3>
      <table className="ledger">
        <tbody>
          {data.season.rows.map((r) => (
            <tr key={r.category}>
              <th scope="row">{tk(`finance.category.${r.category}`)}</th>
              <td className={r.amount < 0 ? 'neg' : 'pos'}>{m(r.amount)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">{t('finance.net')}</th>
            <td className={data.season.net < 0 ? 'neg' : 'pos'}>
              <strong>{m(data.season.net)}</strong>
            </td>
          </tr>
          {data.last && (
            <tr>
              <th scope="row">{t('finance.lastNet')}</th>
              <td className={data.last.net < 0 ? 'neg' : 'pos'}>{m(data.last.net)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {data.turns.length > 0 && (
        <figure className="turn-bars" aria-label={t('finance.turns')}>
          <figcaption>{t('finance.turns')}</figcaption>
          <svg viewBox={`0 0 ${31 * 10} 60`} width="100%" height="60" role="img">
            <line x1="0" x2={310} y1="30" y2="30" stroke="currentColor" strokeOpacity="0.3" />
            {data.turns.map((x) => {
              const h = (Math.abs(x.net) / top) * 28;
              return (
                <rect
                  key={x.turn}
                  x={x.turn * 10 + 1}
                  width="8"
                  y={x.net >= 0 ? 30 - h : 30}
                  height={Math.max(0.5, h)}
                  className={x.net >= 0 ? 'bar-pos' : 'bar-neg'}
                >
                  <title>{m(x.net)}</title>
                </rect>
              );
            })}
          </svg>
        </figure>
      )}

      <h3>{t('finance.facilities')}</h3>
      <Explain>
        <p className="help">{t('finance.facilitiesHelp', { upkeep: data.upkeep.toFixed(1) })}</p>
      </Explain>
      <table className="facilities">
        <thead>
          <tr>
            <th>{t('finance.col.facility')}</th>
            <th>{t('finance.col.level')}</th>
            <th>{t('finance.col.effect')}</th>
            <th>{t('finance.col.upkeep')}</th>
            <th>{t('finance.col.next')}</th>
          </tr>
        </thead>
        <tbody>{data.facilities.map(row)}</tbody>
      </table>
    </section>
  );
}
