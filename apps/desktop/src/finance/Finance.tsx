/**
 * Finance and facilities (T4-10, docs/06 §4.13): cash, the loan and the crisis, the cap's use,
 * this season's income and expenses by category with a bar per turn, last season's total, the
 * scouting budget and the five facilities (level, effect, upkeep, the next level's cost and time,
 * work under way). The staff come with T4-11. The ledger and the facilities are row cards, the
 * budget a picker (T12-16, docs/06 §3.2). Reworked to the screen rules (T21-07, きまり5): money to
 * $0.1M, a facility's effect as a whole percentage, the loan's and the cap's terms behind 「？」.
 * @see docs/02_gdd.md §8, docs/06_ui_ux.md §4.13, §3.2, §3.3
 */
import { useState } from 'react';
import type { FacilityKind } from '@etoile/content';
import type { FacilityView, FinanceData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { moneyM as m } from '../i18n/format.ts';
import { About } from '../ui/About.tsx';
import { Button, Picker } from '../ui/controls.tsx';

/**
 * A facility's effect in words (きまり5): training, recovery and scouting as a whole percentage
 * over the base (×1.06 → ＋6%), the stadium's seats, the academy's initial points.
 * @see docs/06 §3.3
 */
export function effectText(kind: FacilityKind, v: number): string {
  if (kind === 'STADIUM') return t('finance.effect.STADIUM', { n: v.toLocaleString('ja-JP') });
  if (kind === 'ACADEMY') return t('finance.effect.ACADEMY', { n: v });
  const pct = Math.round((v - 1) * 100);
  return tk(`finance.effect.${kind}`, { x: pct >= 0 ? `＋${pct}` : `−${Math.abs(pct)}` });
}

/** A line of the ledger: the category and the amount (red below zero). */
function Line({ label, amount, strong = false }: { label: string; amount: number; strong?: boolean }) {
  return (
    <li className={`ds-rowcard mg-ledger-row${strong ? ' total' : ''}`}>
      <span className="mg-ledger-name">{label}</span>
      <b className={`ds-num ${amount < 0 ? 'neg' : 'pos'}`}>{m(amount)}</b>
    </li>
  );
}

/** The finance and facilities screen. @see docs/06 §4.13, §3.2 */
export function Finance({
  data,
  onUpgrade,
  onUpgradeRecovery,
  onBudget,
}: {
  data: FinanceData;
  onUpgrade: (kind: FacilityKind) => Promise<void>;
  /** The recovery facility's next level (ADR-018). */
  onUpgradeRecovery?: () => Promise<void>;
  onBudget: (budget: number) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<FacilityKind | 'RECOVERY' | null>(null);
  const rec = data.recovery;
  const top = Math.max(1, ...data.turns.map((x) => Math.abs(x.net)));
  const budgets = Array.from({ length: Math.round((data.budget.max - data.budget.min) * 2) + 1 }, (_, i) => data.budget.min + i / 2);
  const row = (f: FacilityView) => (
    <li key={f.kind} className="ds-rowcard mg-row">
      <span className="ds-rowcard-main">
        <span className="mg-row-head">
          <span className="mg-row-name">{tk(`finance.facility.${f.kind}`)}</span>
          <span className="ds-chip-static ds-num">{t('finance.level', { n: f.level })}</span>
        </span>
        <span className="mg-meta">
          <span className="mg-item">
            <b>{effectText(f.kind, f.effect)}</b>
          </span>
        </span>
      </span>
      {f.upgrading ? (
        <span className="ds-chip-static mg-chip-work">{t('finance.building', { to: f.upgrading.to, n: f.upgrading.turnsLeft })}</span>
      ) : f.next ? (
        confirm === f.kind ? (
          <span className="mg-confirm">
            <span>{t('finance.confirmEffect', { to: f.next.to, cost: m(f.next.cost), n: f.next.weeks, effect: effectText(f.kind, f.next.effect) })}</span>
            <Button
              variant="primary"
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
            </Button>
            <Button onClick={() => setConfirm(null)}>{t('finance.cancel')}</Button>
          </span>
        ) : (
          <Button variant="secondary" className="wrap mg-wide" disabled={data.crisis} onClick={() => setConfirm(f.kind)}>
            {t('finance.upgrade', { to: f.next.to, cost: m(f.next.cost) })}
          </Button>
        )
      ) : (
        <span className="ds-chip-static">{t('finance.max')}</span>
      )}
    </li>
  );
  return (
    <section className="finance mg-screen" aria-label={t('finance.heading')}>
      <div className="mg-head">
        <h2>{t('finance.heading')}</h2>
        <About title={t('finance.heading')}>
          <dl className="mg-figs ds-panel">
            <div className="mg-fig-wide">
              <dt>{t('finance.loan')}</dt>
              <dd>{t('finance.loanValue', { m: m(data.loan), max: m(data.loanMax), rate: (data.loanRate * 100).toFixed(0) })}</dd>
            </div>
            <div className="mg-fig-wide">
              <dt>{t('finance.cap')}</dt>
              <dd>{t('finance.capValue', { payroll: m(data.cap.payroll), cap: m(data.cap.cap), floor: m(data.cap.floor) })}</dd>
            </div>
            <div>
              <dt>{t('finance.market')}</dt>
              <dd className="ds-num">{data.market}</dd>
            </div>
          </dl>
          <p className="help">{t('finance.budgetHelp', { std: m(4 * data.budget.scale) })}</p>
          <p className="help">{t('finance.facilitiesHelp', { upkeep: m(data.upkeep) })}</p>
        </About>
      </div>
      {data.crisis && (
        <p role="alert" className="mg-note mg-error">
          {t('finance.crisis')}
        </p>
      )}
      {error && (
        <p role="status" className="mg-note mg-error">
          {error}
        </p>
      )}
      <dl className="mg-figs ds-panel">
        <div>
          <dt>{t('finance.cash')}</dt>
          <dd className="ds-num">{m(data.cash)}</dd>
        </div>
        <div>
          <dt>{t('finance.popularity')}</dt>
          <dd className="ds-num">{data.popularity}</dd>
        </div>
        <div>
          <dt>{t('finance.loan')}</dt>
          <dd className="ds-num">{m(data.loan)}</dd>
        </div>
      </dl>
      <div className="mg-budget">
        <Picker
          label={t('finance.budget')}
          value={String(data.budget.value)}
          options={budgets.map((v) => ({ id: String(v), label: m(v * data.budget.scale) }))}
          onChange={(v) => void onBudget(Number(v))}
        />
      </div>

      <h3>{t('finance.season', { year: data.year })}</h3>
      <ul className="ds-rowcards mg-ledger" aria-label={t('finance.season', { year: data.year })}>
        {data.season.rows.map((r) => (
          <Line key={r.category} label={tk(`finance.category.${r.category}`)} amount={r.amount} />
        ))}
        <Line label={t('finance.net')} amount={data.season.net} strong />
        {data.last && <Line label={t('finance.lastNet')} amount={data.last.net} />}
      </ul>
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
      <ul className="ds-rowcards mg-list facilities" aria-label={t('finance.facilities')}>
        {data.facilities.map(row)}
      </ul>
      {/* The recovery facility (ADR-018): the intimate spots it opens; no effect on the game. */}
      <ul className="ds-rowcards mg-list facilities" aria-label={t('finance.recovery')}>
        <li className="ds-rowcard mg-row">
          <span className="ds-rowcard-main">
            <span className="mg-row-head">
              <span className="mg-row-name">{t('finance.recovery')}</span>
              <span className="ds-chip-static ds-num">{t('finance.level', { n: rec.level })}</span>
            </span>
            <span className="mg-meta">
              <span className="mg-item">
                {t('finance.recoveryOpen')} <b>{rec.venues.join('・')}</b>
              </span>
            </span>
          </span>
          {rec.upgrading ? (
            <span className="ds-chip-static mg-chip-work">{t('finance.building', { to: rec.upgrading.to, n: rec.upgrading.turnsLeft })}</span>
          ) : rec.next && onUpgradeRecovery ? (
            confirm === 'RECOVERY' ? (
              <span className="mg-confirm">
                <span>{t('finance.confirmEffect', { to: rec.next.to, cost: m(rec.next.cost), n: rec.next.weeks, effect: rec.next.venue })}</span>
                <Button
                  variant="primary"
                  onClick={async () => {
                    setConfirm(null);
                    try {
                      setError(null);
                      await onUpgradeRecovery();
                    } catch {
                      setError(t('finance.cannot'));
                    }
                  }}
                >
                  {t('finance.order')}
                </Button>
                <Button onClick={() => setConfirm(null)}>{t('finance.cancel')}</Button>
              </span>
            ) : (
              <Button variant="secondary" className="wrap mg-wide" disabled={data.crisis} onClick={() => setConfirm('RECOVERY')}>
                {t('finance.upgrade', { to: rec.next.to, cost: m(rec.next.cost) })}
              </Button>
            )
          ) : !rec.next ? (
            <span className="ds-chip-static">{t('finance.max')}</span>
          ) : null}
        </li>
      </ul>
    </section>
  );
}
