/**
 * Contracts (T4-05, docs/02 §8.4): the cap, payroll, dead money and space; the club's contracts;
 * re-signing talks with players whose contract ended (O1–O2); releases with their dead money;
 * the practice squad and first-round rookies' fifth-year option (T4-09). The players are row cards
 * and the controls the shared parts (T12-16, docs/06 §3.2).
 * @see docs/02_gdd.md §8.4, docs/06_ui_ux.md §3, §3.2
 */
import { useState } from 'react';
import type { Answer, Offer } from '@etoile/core';
import type { ContractsData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { Explain } from '../ui/Explain.tsx';
import { Button } from '../ui/controls.tsx';
import { Item, OfferForm } from './OfferForm.tsx';

const m = (x: number) => t('contracts.money', { m: x.toFixed(2) });

/** The contracts screen. @see docs/02 §8.4, docs/06 §3.2 */
export function Contracts({
  data,
  onOffer,
  onRelease,
  onPractice,
  onOption,
}: {
  data: ContractsData;
  onOffer: (player: number, offer: Offer) => Promise<Answer>;
  onRelease: (player: number) => Promise<void>;
  onPractice?: (player: number, on: boolean) => Promise<void>;
  onOption?: (player: number) => Promise<void>;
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
  const figs: readonly [string, string][] = [
    [t('contracts.cap'), m(data.cap)],
    [t('contracts.payroll'), m(data.payroll)],
    [t('contracts.dead'), m(data.dead)],
    [t('contracts.space'), m(data.space)],
    [t('contracts.floor'), m(data.floor)],
    [t('contracts.roster'), t('contracts.rosterValue', { n: data.roster.n, max: data.roster.max, ps: data.roster.practice, psMax: data.roster.practiceMax })],
  ];
  return (
    <section className="contracts mg-screen" aria-label={t('contracts.heading')}>
      <h2>{t('contracts.heading')}</h2>
      <dl className="mg-figs ds-panel">
        {figs.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="ds-num">{v}</dd>
          </div>
        ))}
      </dl>
      <Explain>
        <p className="help">{t('contracts.practiceHelp', { max: data.roster.practiceMax, age: data.roster.practiceAge })}</p>
        <p className="help">{t(data.talksOpen ? 'contracts.talksOpen' : 'contracts.talksClosed')}</p>
      </Explain>
      {reply && (
        <p role="status" className="mg-note">
          {reply}
        </p>
      )}
      <ul className="ds-rowcards mg-list" aria-label={t('contracts.roster')}>
        {data.players.map((p) => (
          <li key={p.id} className="ds-rowcard mg-row">
            <span className="ds-rowcard-main">
              <span className="mg-row-head">
                <span className="mg-row-name">{p.name}</span>
                {p.practice && <span className="ds-chip-static">{t('contracts.practice')}</span>}
                {p.yearsLeft === 0 && <span className="ds-chip-static mg-chip-warn">{t('contracts.expired')}</span>}
                {p.yearsLeft === 1 && <span className="ds-chip-static">{t('contracts.lastSeason')}</span>}
              </span>
              <span className="mg-meta">
                <span className="ds-num">{p.position}</span>
                <Item label={t('contracts.col.age')}>{p.age}</Item>
                <Item label="OVR">{p.ovr}</Item>
                <Item label={t('staff.col.salary')}>{m(p.salary)}</Item>
                {p.yearsLeft > 0 && <Item label={t('contracts.col.left')}>{t('contracts.years', { n: p.yearsLeft })}</Item>}
                <Item label={t('contracts.col.guarantee')}>{p.guarantee}%</Item>
                {p.ask !== undefined && <span className="mg-ask">{t('contracts.ask', { m: p.ask.toFixed(2) })}</span>}
              </span>
            </span>
            <span className="mg-actions">
              {p.option !== undefined && onOption && (
                <Button
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await onOption(p.id);
                      setReply(t('contracts.optionDone', { name: p.name }));
                    } catch {
                      setReply(t('contracts.cannot'));
                    }
                  }}
                >
                  {t('contracts.option', { m: p.option.toFixed(2) })}
                </Button>
              )}
              {onPractice && (p.practice || p.age <= data.roster.practiceAge) && (
                <Button
                  onClick={async () => {
                    try {
                      await onPractice(p.id, !p.practice);
                    } catch {
                      setReply(t('contracts.cannot'));
                    }
                  }}
                >
                  {t(p.practice ? 'contracts.toRoster' : 'contracts.toPractice')}
                </Button>
              )}
              {p.ask !== undefined && p.canTalk && (
                <Button variant="secondary" onClick={() => open(p.id, p.ask!)}>
                  {t('contracts.talk')}
                </Button>
              )}
              {confirm !== p.id && <Button onClick={() => setConfirm(p.id)}>{t('contracts.release')}</Button>}
            </span>
            {confirm === p.id && (
              <span className="mg-confirm">
                <span>{t('contracts.releaseConfirm', { now: p.dead.now.toFixed(2), next: p.dead.next.toFixed(2) })}</span>
                <Button
                  variant="primary"
                  onClick={async () => {
                    await onRelease(p.id);
                    setConfirm(null);
                  }}
                >
                  {t('contracts.release')}
                </Button>
                <Button onClick={() => setConfirm(null)}>{t('common.cancel')}</Button>
              </span>
            )}
            {talk === p.id && (
              <OfferForm
                label={t('contracts.offerOf', { name: p.name })}
                offer={offer}
                maxYears={data.maxYears}
                submit={t('contracts.offer')}
                onChange={setOffer}
                onSubmit={async () => {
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
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
