/**
 * Contracts (T4-05, docs/02 §8.4): the cap, payroll, dead money and space; the club's contracts;
 * re-signing talks with players whose contract ended (O1–O2); releases with their dead money.
 * @see docs/02_gdd.md §8.4, docs/06_ui_ux.md §3
 */
import { useState } from 'react';
import type { Answer, Offer } from '@etoile/core';
import type { ContractsData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';

const m = (x: number) => t('contracts.money', { m: x.toFixed(2) });

export function Contracts({
  data,
  onOffer,
  onRelease,
}: {
  data: ContractsData;
  onOffer: (player: number, offer: Offer) => Promise<Answer>;
  onRelease: (player: number) => Promise<void>;
}) {
  const [talk, setTalk] = useState<number | null>(null);
  const [offer, setOffer] = useState<Offer>({ salary: 1, years: 2, guarantee: 50 });
  const [reply, setReply] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const open = (id: number, ask: number) => {
    setTalk(id);
    setReply(null);
    setOffer({ salary: ask, years: 2, guarantee: 50 });
  };
  return (
    <section className="contracts" aria-label={t('contracts.heading')}>
      <h2>{t('contracts.heading')}</h2>
      <dl className="kv">
        <dt>{t('contracts.cap')}</dt>
        <dd>{m(data.cap)}</dd>
        <dt>{t('contracts.payroll')}</dt>
        <dd>{m(data.payroll)}</dd>
        <dt>{t('contracts.dead')}</dt>
        <dd>{m(data.dead)}</dd>
        <dt>{t('contracts.space')}</dt>
        <dd>{m(data.space)}</dd>
        <dt>{t('contracts.floor')}</dt>
        <dd>{m(data.floor)}</dd>
      </dl>
      <p className="help">{t(data.talksOpen ? 'contracts.talksOpen' : 'contracts.talksClosed')}</p>
      {reply && <p role="status">{reply}</p>}
      <table className="roster">
        <thead>
          <tr>
            <th>{t('practice.col.name')}</th>
            <th>{t('practice.col.pos')}</th>
            <th>{t('contracts.col.age')}</th>
            <th>OVR</th>
            <th>{t('contracts.col.salary')}</th>
            <th>{t('contracts.col.left')}</th>
            <th>{t('contracts.col.guarantee')}</th>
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
              <td>{m(p.salary)}</td>
              <td>{p.yearsLeft === 0 ? t('contracts.expired') : t('contracts.years', { n: p.yearsLeft })}</td>
              <td>{p.guarantee}%</td>
              <td>
                {p.ask !== undefined && (
                  <span>
                    {t('contracts.ask', { m: p.ask.toFixed(2) })}{' '}
                    {p.canTalk && (
                      <button type="button" onClick={() => open(p.id, p.ask!)}>
                        {t('contracts.talk')}
                      </button>
                    )}
                  </span>
                )}{' '}
                {confirm === p.id ? (
                  <span>
                    {t('contracts.releaseConfirm', { now: p.dead.now.toFixed(2), next: p.dead.next.toFixed(2) })}{' '}
                    <button
                      type="button"
                      onClick={async () => {
                        await onRelease(p.id);
                        setConfirm(null);
                      }}
                    >
                      {t('contracts.release')}
                    </button>{' '}
                    <button type="button" onClick={() => setConfirm(null)}>
                      {t('common.cancel')}
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirm(p.id)}>
                    {t('contracts.release')}
                  </button>
                )}
                {talk === p.id && (
                  <form
                    className="offer"
                    aria-label={t('contracts.offerOf', { name: p.name })}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const a = await onOffer(p.id, offer);
                      setReply(
                        a.kind === 'COUNTER'
                          ? t('contracts.reply.COUNTER', {
                              name: p.name,
                              m: a.counter.salary.toFixed(2),
                              years: a.counter.years,
                              g: a.counter.guarantee,
                            })
                          : tk(`contracts.reply.${a.kind}`, { name: p.name }),
                      );
                      if (a.kind === 'COUNTER') setOffer(a.counter);
                      else setTalk(null);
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
                    <button type="submit">{t('contracts.offer')}</button>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
