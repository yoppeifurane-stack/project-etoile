/**
 * Trades (T4-07, docs/06 §4.12): pick a club, check players on both sides, see the AI's meter and
 * its reasons before sending; answer the AI clubs' proposals (one turn to answer). Draft picks
 * (T4-08) are listed under the players; in the checked sets a pick is its id negated. Each player
 * and pick is a row card that is a switch, the club a picker, the meter a bar (T12-16, docs/06 §3.2).
 * @see docs/06_ui_ux.md §4.12, §3.2, docs/02_gdd.md §7.5
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { TradeVerdict } from '@etoile/core';
import type { TradeData, TradeOffer, TradeSide } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { Explain } from '../ui/Explain.tsx';
import { Button, Picker } from '../ui/controls.tsx';
import { Item } from './OfferForm.tsx';

const m = (x: number) => t('contracts.money', { m: x.toFixed(2) });

type Deal = Omit<TradeOffer, 'partner'>;
const dealOf = (give: ReadonlySet<number>, get: ReadonlySet<number>): Deal => ({
  give: [...give].filter((x) => x > 0),
  get: [...get].filter((x) => x > 0),
  givePicks: [...give].filter((x) => x < 0).map((x) => -x),
  getPicks: [...get].filter((x) => x < 0).map((x) => -x),
});

/** A row card that is a switch (in the deal or not): the whole card is the button. */
function PickRow({
  label,
  on,
  disabled,
  title,
  onToggle,
  children,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  title?: string | undefined;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <li className="mg-pickli">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        className="ds-toggle ds-rowcard mg-pickrow"
        disabled={disabled}
        title={title}
        onClick={onToggle}
      >
        <span className="ds-rowcard-main">{children}</span>
        <span className="ds-toggle-track" aria-hidden="true">
          <span className="ds-toggle-knob" />
        </span>
      </button>
    </li>
  );
}

function Side({
  side,
  picked,
  onToggle,
  label,
}: {
  side: TradeSide;
  picked: ReadonlySet<number>;
  onToggle: (id: number) => void;
  label: string;
}) {
  return (
    <div className="trade-side">
      <h3>{label}</h3>
      <p className="help">
        {tk(`trade.mode.${side.mode}`)}
        {side.needs.length > 0 && ` ${t('trade.needs', { groups: side.needs.join(t('list.sep')) })}`}
      </p>
      <ul className="ds-rowcards mg-list" aria-label={label}>
        {side.players.map((p) => (
          <PickRow
            key={p.id}
            label={p.name}
            on={picked.has(p.id)}
            disabled={p.untouchable}
            title={p.untouchable ? t('trade.untouchable') : undefined}
            onToggle={() => onToggle(p.id)}
          >
            <span className="mg-row-head">
              <span className="mg-row-name">{p.name}</span>
              {p.untouchable && <span className="ds-chip-static mg-chip-warn">{t('trade.untouchableShort')}</span>}
            </span>
            <span className="mg-meta">
              <span className="ds-num">{p.position}</span>
              <Item label={t('contracts.col.age')}>{p.age}</Item>
              <Item label="OVR">{p.ovr}</Item>
              <Item label={t('staff.col.salary')}>{m(p.salary)}</Item>
              <Item label={t('contracts.col.left')}>{t('contracts.years', { n: p.yearsLeft })}</Item>
              {!p.untouchable && <Item label={t('trade.col.value')}>{p.value.toFixed(1)}</Item>}
            </span>
          </PickRow>
        ))}
      </ul>
      {side.picks.length > 0 && (
        <>
          <h4 className="mg-sub">{t('trade.picks')}</h4>
          <ul className="ds-rowcards mg-list trade-picks" aria-label={t('trade.picks')}>
            {side.picks.map((k) => {
              const name = t(k.overall ? 'trade.pickNo' : 'trade.pick', {
                year: k.year,
                round: k.round,
                n: k.overall ?? 0,
                from: k.original === side.team ? '' : t('trade.pickFrom', { team: k.original }),
              });
              return (
                <PickRow key={k.id} label={name} on={picked.has(-k.id)} onToggle={() => onToggle(-k.id)}>
                  <span className="mg-row-name">{name}</span>
                  <span className="mg-meta">
                    <span className="mg-item">{t('trade.pickValue', { v: k.value.toFixed(1) })}</span>
                  </span>
                </PickRow>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** The trade screen. @see docs/06 §4.12, §3.2 */
export function Trades({
  data,
  onPartner,
  onEvaluate,
  onPropose,
  onRespond,
}: {
  data: TradeData;
  onPartner: (team: string) => Promise<void>;
  onEvaluate: (deal: Deal) => Promise<TradeVerdict>;
  onPropose: (deal: Deal) => Promise<TradeVerdict>;
  onRespond: (trade: number, accept: boolean) => Promise<void>;
}) {
  const [give, setGive] = useState<ReadonlySet<number>>(new Set());
  const [get, setGet] = useState<ReadonlySet<number>>(new Set());
  const [meter, setMeter] = useState<TradeVerdict | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const partner = data.partner.team;
  useEffect(() => {
    setGive(new Set());
    setGet(new Set());
    setMeter(null);
  }, [partner]);
  useEffect(() => {
    if (give.size + get.size === 0) {
      setMeter(null);
      return;
    }
    let live = true;
    onEvaluate(dealOf(give, get)).then((v) => live && setMeter(v)).catch(() => live && setMeter(null));
    return () => {
      live = false;
    };
  }, [give, get, partner]);
  const toggle = (set: ReadonlySet<number>, put: (s: ReadonlySet<number>) => void) => (id: number) => {
    const s = new Set(set);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    put(s);
    setReply(null);
  };
  const reasons = (v: TradeVerdict) => v.reasons.map((r) => tk(`trade.reason.${r}`)).join(' ');
  // The meter's bar: 0–1.5, green from 1.0 (the deal goes through), amber from 0.9.
  const ratio = meter ? Math.min(1.5, Math.max(0, meter.ratio)) : 0;
  const tone = ratio >= 1 ? 'ok' : ratio >= 0.9 ? 'warn' : 'low';
  return (
    <section className="trades mg-screen" aria-label={t('trade.heading')}>
      <h2>{t('trade.heading')}</h2>
      <p className="help">{t(data.open ? 'trade.open' : 'trade.closed')}</p>
      {data.proposals.length > 0 && (
        <section aria-label={t('trade.proposals')}>
          <h3>{t('trade.proposals')}</h3>
          <ul className="ds-rowcards mg-list">
            {data.proposals.map((p) => (
              <li key={p.id} className="ds-rowcard mg-row">
                <span className="ds-rowcard-main">
                  <span className="mg-row-name">
                    {t('trade.proposal', {
                      team: p.from,
                      give: p.give.map((x) => t('trade.asset', { name: x.name, pos: x.position, ovr: x.ovr })).join(t('list.sep')),
                      get: p.get.map((x) => t('trade.asset', { name: x.name, pos: x.position, ovr: x.ovr })).join(t('list.sep')),
                    })}
                  </span>
                </span>
                <span className="mg-actions">
                  <Button variant="primary" onClick={() => onRespond(p.id, true)}>
                    {t('trade.accept')}
                  </Button>
                  <Button onClick={() => onRespond(p.id, false)}>{t('trade.reject')}</Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="mg-bar">
        <Picker label={t('trade.partner')} value={partner} options={data.clubs.map((c) => ({ id: c, label: c }))} onChange={(c) => void onPartner(c)} />
        <Button
          variant="primary"
          disabled={!data.open || give.size + get.size === 0}
          onClick={async () => {
            const v = await onPropose(dealOf(give, get));
            setReply(v.accept ? t('trade.done', { team: partner }) : t('trade.refused', { team: partner, reasons: reasons(v) }));
            if (v.accept) {
              setGive(new Set());
              setGet(new Set());
            }
          }}
        >
          {t('trade.send')}
        </Button>
      </div>
      {meter && (
        <div className="trade-meter mg-meter-box ds-panel" role="status">
          <div
            className={`mg-meter tone-${tone}`}
            role="meter"
            aria-label={t('trade.meter')}
            aria-valuemin={0}
            aria-valuemax={1.5}
            aria-valuenow={Number(ratio.toFixed(2))}
          >
            <span className="mg-meter-fill" style={{ width: `${(ratio / 1.5) * 100}%` }} />
            <span className="mg-meter-mark" aria-hidden="true" />
          </div>
          <span className="mg-meter-text">
            {t('trade.meterValue', { receive: meter.receive.toFixed(1), give: meter.give.toFixed(1) })} {reasons(meter)}
          </span>
        </div>
      )}
      {reply && (
        <p role="status" className="mg-note">
          {reply}
        </p>
      )}
      <div className="trade-sides">
        <Side side={data.user} picked={give} onToggle={toggle(give, setGive)} label={t('trade.give')} />
        <Side side={data.partner} picked={get} onToggle={toggle(get, setGet)} label={t('trade.get', { team: partner })} />
      </div>
      <Explain>
        <p className="help">{t('trade.valueHelp', { unit: m(1) })}</p>
      </Explain>
    </section>
  );
}
