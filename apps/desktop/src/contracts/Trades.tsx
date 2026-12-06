/**
 * Trades (T4-07, docs/06 §4.12): pick a club, check players on both sides, see the AI's meter and
 * its reasons before sending; answer the AI clubs' proposals (one turn to answer). Draft picks
 * (T4-08) are listed under the players; in the checked sets a pick is its id negated.
 * @see docs/06_ui_ux.md §4.12, docs/02_gdd.md §7.5
 */
import { useEffect, useState } from 'react';
import type { TradeVerdict } from '@etoile/core';
import type { TradeData, TradeOffer, TradeSide } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { Explain } from '../ui/Explain.tsx';

const m = (x: number) => t('contracts.money', { m: x.toFixed(2) });

type Deal = Omit<TradeOffer, 'partner'>;
const dealOf = (give: ReadonlySet<number>, get: ReadonlySet<number>): Deal => ({
  give: [...give].filter((x) => x > 0),
  get: [...get].filter((x) => x > 0),
  givePicks: [...give].filter((x) => x < 0).map((x) => -x),
  getPicks: [...get].filter((x) => x < 0).map((x) => -x),
});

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
      <table className="roster">
        <thead>
          <tr>
            <th />
            <th>{t('practice.col.name')}</th>
            <th>{t('practice.col.pos')}</th>
            <th>{t('contracts.col.age')}</th>
            <th>OVR</th>
            <th>{t('contracts.col.salary')}</th>
            <th>{t('contracts.col.left')}</th>
            <th>{t('trade.col.value')}</th>
          </tr>
        </thead>
        <tbody>
          {side.players.map((p) => (
            <tr key={p.id}>
              <td>
                <input
                  type="checkbox"
                  aria-label={p.name}
                  checked={picked.has(p.id)}
                  disabled={p.untouchable}
                  title={p.untouchable ? t('trade.untouchable') : undefined}
                  onChange={() => onToggle(p.id)}
                />
              </td>
              <td>{p.name}</td>
              <td>{p.position}</td>
              <td>{p.age}</td>
              <td>{p.ovr}</td>
              <td>{p.salary.toFixed(2)}</td>
              <td>{t('contracts.years', { n: p.yearsLeft })}</td>
              <td>{p.untouchable ? t('trade.untouchableShort') : p.value.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {side.picks.length > 0 && (
        <ul className="trade-picks" aria-label={t('trade.picks')}>
          {side.picks.map((k) => {
            const label = t(k.overall ? 'trade.pickNo' : 'trade.pick', {
              year: k.year,
              round: k.round,
              n: k.overall ?? 0,
              from: k.original === side.team ? '' : t('trade.pickFrom', { team: k.original }),
            });
            return (
              <li key={k.id}>
                <label>
                  <input type="checkbox" checked={picked.has(-k.id)} onChange={() => onToggle(-k.id)} /> {label}{' '}
                  <span className="help">{t('trade.pickValue', { v: k.value.toFixed(1) })}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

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
  return (
    <section className="trades" aria-label={t('trade.heading')}>
      <h2>{t('trade.heading')}</h2>
      <p className="help">{t(data.open ? 'trade.open' : 'trade.closed')}</p>
      {data.proposals.length > 0 && (
        <section aria-label={t('trade.proposals')}>
          <h3>{t('trade.proposals')}</h3>
          <ul>
            {data.proposals.map((p) => (
              <li key={p.id}>
                {t('trade.proposal', {
                  team: p.from,
                  give: p.give.map((x) => t('trade.asset', { name: x.name, pos: x.position, ovr: x.ovr })).join(t('list.sep')),
                  get: p.get.map((x) => t('trade.asset', { name: x.name, pos: x.position, ovr: x.ovr })).join(t('list.sep')),
                })}{' '}
                <button type="button" onClick={() => onRespond(p.id, true)}>
                  {t('trade.accept')}
                </button>{' '}
                <button type="button" onClick={() => onRespond(p.id, false)}>
                  {t('trade.reject')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <label>
        {t('trade.partner')}{' '}
        <select value={partner} onChange={(e) => onPartner(e.target.value)}>
          {data.clubs.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      {meter && (
        <div className="trade-meter" role="status">
          <meter min={0} max={1.5} low={0.9} high={1} optimum={1.2} value={Math.min(1.5, meter.ratio)} aria-label={t('trade.meter')} />{' '}
          {t('trade.meterValue', { receive: meter.receive.toFixed(1), give: meter.give.toFixed(1) })} {reasons(meter)}
        </div>
      )}
      {reply && <p role="status">{reply}</p>}
      <button
        type="button"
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
      </button>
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
