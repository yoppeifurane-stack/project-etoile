/**
 * Free agents (T4-06, docs/02 §7.4): the pool with each player's ask and wanted length; in O3–O4
 * the user's sealed offers (decided at the end of the turn), otherwise an answer at once.
 * @see docs/02_gdd.md §7.4
 */
import { useState } from 'react';
import type { Answer, Offer } from '@etoile/core';
import type { FreeAgentsData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';

const m = (x: number) => t('contracts.money', { m: x.toFixed(2) });

export function FreeAgents({
  data,
  onOffer,
  onWithdraw,
}: {
  data: FreeAgentsData;
  onOffer: (player: number, offer: Offer) => Promise<Answer | undefined>;
  onWithdraw: (player: number) => Promise<void>;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [offer, setOffer] = useState<Offer>({ salary: 1, years: 1, guarantee: 50 });
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="free-agents" aria-label={t('fa.heading')}>
      <h2>{t('fa.heading')}</h2>
      <p className="help">{t(data.bidding ? 'fa.bidding' : 'fa.instant')}</p>
      <dl className="kv">
        <dt>{t('contracts.space')}</dt>
        <dd>{m(data.space)}</dd>
        <dt>{t('fa.roster')}</dt>
        <dd>{t('fa.rosterValue', { n: data.roster, max: data.rosterMax })}</dd>
      </dl>
      {reply && <p role="status">{reply}</p>}
      {error && <p role="alert">{error}</p>}
      {data.players.length === 0 ? (
        <p>{t('fa.none')}</p>
      ) : (
        <table className="roster">
          <thead>
            <tr>
              <th>{t('practice.col.name')}</th>
              <th>{t('practice.col.pos')}</th>
              <th>{t('contracts.col.age')}</th>
              <th>OVR</th>
              <th>{t('fa.col.ask')}</th>
              <th>{t('contracts.col.action')}</th>
            </tr>
          </thead>
          <tbody>
            {data.players.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{p.position}</td>
                <td>{p.age}</td>
                <td>{p.ovr}</td>
                <td>{t('fa.askValue', { m: p.ask.toFixed(2), years: p.years })}</td>
                <td>
                  {p.offer && (
                    <span>
                      {t('fa.pending', { m: p.offer.salary.toFixed(2), years: p.offer.years })}{' '}
                      <button type="button" onClick={() => onWithdraw(p.id)}>
                        {t('fa.withdraw')}
                      </button>{' '}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(p.id);
                      setReply(null);
                      setError(null);
                      setOffer(p.offer ?? { salary: p.ask, years: p.years, guarantee: 50 });
                    }}
                  >
                    {t('contracts.offer')}
                  </button>
                  {open === p.id && (
                    <form
                      className="offer"
                      aria-label={t('contracts.offerOf', { name: p.name })}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          const a = await onOffer(p.id, offer);
                          setError(null);
                          setReply(
                            !a
                              ? t('fa.sent', { name: p.name })
                              : a.kind === 'COUNTER'
                                ? t('contracts.reply.COUNTER', {
                                    name: p.name,
                                    m: a.counter.salary.toFixed(2),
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
                    >
                      <label>
                        {t('contracts.col.salary')}{' '}
                        <input
                          type="number"
                          step="0.05"
                          min="0"
                          value={offer.salary}
                          onChange={(e) => setOffer({ ...offer, salary: Number(e.target.value) })}
                        />
                      </label>{' '}
                      <label>
                        {t('contracts.yearsLabel')}{' '}
                        <select value={offer.years} onChange={(e) => setOffer({ ...offer, years: Number(e.target.value) })}>
                          {Array.from({ length: data.maxYears }, (_, i) => i + 1).map((y) => (
                            <option key={y} value={y}>
                              {y}
                            </option>
                          ))}
                        </select>
                      </label>{' '}
                      <label>
                        {t('contracts.col.guarantee')}{' '}
                        <input
                          type="number"
                          step="5"
                          min="0"
                          max="100"
                          value={offer.guarantee}
                          onChange={(e) => setOffer({ ...offer, guarantee: Number(e.target.value) })}
                        />
                      </label>{' '}
                      <button type="submit">{t('fa.send')}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
