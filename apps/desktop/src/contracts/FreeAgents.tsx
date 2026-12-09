/**
 * Free agents (T4-06, docs/02 §7.4): the pool with each player's ask and wanted length; in O3–O4
 * the user's sealed offers (decided at the end of the turn), otherwise an answer at once. The
 * players are row cards and the controls the shared parts (T12-16, docs/06 §3.2). Reworked to the
 * screen rules (T21-07, きまり5): a row is the name and a few round numbers; pressed, the offer; the
 * explanation behind 「？」; FA's 「エレーヌに任せる」 switch on the screen (docs/02 §17.6).
 * @see docs/02_gdd.md §7.4, §17.6, docs/06_ui_ux.md §3.2, §3.3
 */
import { useState } from 'react';
import type { Answer, Offer } from '@etoile/core';
import type { FreeAgentsData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { moneyM as m } from '../i18n/format.ts';
import { tk } from '../players/parts.tsx';
import { About } from '../ui/About.tsx';
import { Button } from '../ui/controls.tsx';
import { tapProps } from '../ui/feel.ts';
import { DelegateSwitch } from '../screens/DelegateSwitch.tsx';
import { Item, OfferForm } from './OfferForm.tsx';

/** The free agents screen. @see docs/02 §7.4, docs/06 §3.2 */
export function FreeAgents({
  data,
  onOffer,
  onWithdraw,
  delegate,
}: {
  data: FreeAgentsData;
  onOffer: (player: number, offer: Offer) => Promise<Answer | undefined>;
  onWithdraw: (player: number) => Promise<void>;
  /** Free agency left to Hélène (T21-07): the switch on the screen. */
  delegate?: { readonly on: boolean; readonly busy?: boolean; readonly onChange: (on: boolean) => void };
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [offer, setOffer] = useState<Offer>({ salary: 1, years: 1, guarantee: 50 });
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="free-agents mg-screen" aria-label={t('fa.heading')}>
      <div className="mg-head">
        <h2>{t('fa.heading')}</h2>
        <About title={t('fa.heading')}>
          <p className="help">{t(data.bidding ? 'fa.bidding' : 'fa.instant')}</p>
        </About>
      </div>
      <dl className="mg-figs ds-panel">
        <div>
          <dt>{t('contracts.space')}</dt>
          <dd className="ds-num">{m(data.space)}</dd>
        </div>
        <div>
          <dt>{t('fa.roster')}</dt>
          <dd className="ds-num">{t('fa.rosterValue', { n: data.roster, max: data.rosterMax })}</dd>
        </div>
      </dl>
      {delegate && <DelegateSwitch item="FA" on={delegate.on} {...(delegate.busy !== undefined ? { busy: delegate.busy } : {})} onChange={delegate.onChange} />}
      {reply && (
        <p role="status" className="mg-note">
          {reply}
        </p>
      )}
      {error && (
        <p role="alert" className="mg-note mg-error">
          {error}
        </p>
      )}
      {data.players.length === 0 ? (
        <p>{t('fa.none')}</p>
      ) : (
        <ul className="ds-rowcards mg-list" aria-label={t('fa.heading')}>
          {data.players.map((p) => (
            <li key={p.id} className={`ds-rowcard mg-row${open === p.id ? ' open' : ''}`}>
              <button
                type="button"
                className="ds-rowcard-main mg-row-open"
                aria-expanded={open === p.id}
                {...tapProps({
                  onClick: () => {
                    setOpen(open === p.id ? null : p.id);
                    setReply(null);
                    setError(null);
                    setOffer(p.offer ?? { salary: p.ask, years: p.years, guarantee: 50 });
                  },
                })}
              >
                <span className="mg-row-head">
                  <span className="mg-row-name">{p.name}</span>
                  {p.offer && <span className="ds-chip-static">{t('fa.pending', { m: m(p.offer.salary), years: p.offer.years })}</span>}
                </span>
                <span className="mg-meta ds-num">
                  <span>{p.position}</span>
                  <span>{p.ovr}</span>
                  <span>{t('fa.askValue', { m: m(p.ask), years: p.years })}</span>
                </span>
              </button>
              {open === p.id && (
                <span className="mg-actions">
                  <Item label={t('contracts.col.age')}>{p.age}</Item>
                  {p.offer && <Button onClick={() => onWithdraw(p.id)}>{t('fa.withdraw')}</Button>}
                </span>
              )}
              {open === p.id && (
                <OfferForm
                  label={t('contracts.offerOf', { name: p.name })}
                  offer={offer}
                  maxYears={data.maxYears}
                  submit={t('fa.send')}
                  onChange={setOffer}
                  onSubmit={async () => {
                    try {
                      const a = await onOffer(p.id, offer);
                      setError(null);
                      setReply(
                        !a
                          ? t('fa.sent', { name: p.name })
                          : a.kind === 'COUNTER'
                            ? t('contracts.reply.COUNTER', {
                                name: p.name,
                                m: m(a.counter.salary),
                                years: a.counter.years,
                                g: a.counter.guarantee,
                              })
                            : tk(`contracts.reply.${a.kind}`, { name: p.name }),
                      );
                      if (a?.kind === 'COUNTER') setOffer(a.counter);
                      else setOpen(null);
                    } catch {
                      setError(t('fa.cannot'));
                    }
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
