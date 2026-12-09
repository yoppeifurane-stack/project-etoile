/**
 * Contracts (T4-05, docs/02 §8.4): the cap space, payroll and roster; the club's contracts;
 * re-signing talks with players whose contract ended (O1–O2); releases with their dead money;
 * the practice squad and first-round rookies' fifth-year option (T4-09). Reworked to the screen
 * rules (T21-07, docs/06 §3.3 きまり5): a row is the name and a few round numbers; pressed, its
 * details and actions; the cap's other figures and the explanation behind 「？」; the renewals'
 * 「エレーヌに任せる」 switch on the screen (docs/02 §17.6).
 * @see docs/02_gdd.md §8.4, §17.6, docs/06_ui_ux.md §3.2, §3.3
 */
import { useState } from 'react';
import type { Answer, Offer } from '@etoile/core';
import type { ContractsData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { moneyM as m, shortName } from '../i18n/format.ts';
import { tk } from '../players/parts.tsx';
import { About } from '../ui/About.tsx';
import { Button } from '../ui/controls.tsx';
import { tapProps } from '../ui/feel.ts';
import { DelegateSwitch } from '../screens/DelegateSwitch.tsx';
import { Item, OfferForm } from './OfferForm.tsx';

/** Rows a group shows before 「残り」 (a phone's first screen, rule ⑤). */
const GROUP_ROWS = 4;

/** The contracts screen. @see docs/02 §8.4, docs/06 §3.3 */
export function Contracts({
  data,
  onOffer,
  onRelease,
  onPractice,
  onOption,
  delegate,
}: {
  data: ContractsData;
  onOffer: (player: number, offer: Offer) => Promise<Answer>;
  onRelease: (player: number) => Promise<void>;
  onPractice?: (player: number, on: boolean) => Promise<void>;
  onOption?: (player: number) => Promise<void>;
  /** Renewals left to Hélène (T21-07): the switch on the screen. */
  delegate?: { readonly on: boolean; readonly busy?: boolean; readonly onChange: (on: boolean) => void };
}) {
  const [opened, setOpened] = useState<number | null>(null);
  const [talk, setTalk] = useState<number | null>(null);
  const [offer, setOffer] = useState<Offer>({ salary: 1, years: 2, guarantee: 50 });
  const [reply, setReply] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  // The rows in three groups by the years left (T21-07): the ones to decide first open, the rest folded.
  const groups = (['ENDED', 'LAST', 'LATER'] as const)
    .map((g) => ({ g, rows: data.players.filter((p) => (g === 'ENDED' ? p.yearsLeft === 0 : g === 'LAST' ? p.yearsLeft === 1 : p.yearsLeft > 1)) }))
    .filter((x) => x.rows.length > 0);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set(groups.slice(0, 1).map((x) => x.g)));
  // A long group shows its first rows and a button for the rest (rule ⑤, T21-07).
  const [whole, setWhole] = useState<ReadonlySet<string>>(() => new Set());
  const fold = (g: string) => setUnfolded((u) => (u.has(g) ? new Set([...u].filter((x) => x !== g)) : new Set([...u, g])));
  const open = (id: number, ask: number) => {
    setTalk(id);
    setReply(null);
    setOffer({ salary: ask, years: 2, guarantee: 50 });
  };
  const figs: readonly [string, string][] = [
    [t('contracts.space'), m(data.space)],
    [t('contracts.payroll'), m(data.payroll)],
    [t('contracts.roster'), t('contracts.rosterValue', { n: data.roster.n, max: data.roster.max, ps: data.roster.practice, psMax: data.roster.practiceMax })],
  ];
  return (
    <section className="contracts mg-screen" aria-label={t('contracts.heading')}>
      <div className="mg-head">
        <h2>{t('contracts.heading')}</h2>
        <About title={t('contracts.heading')}>
          <dl className="mg-figs ds-panel">
            {(
              [
                [t('contracts.cap'), m(data.cap)],
                [t('contracts.dead'), m(data.dead)],
                [t('contracts.floor'), m(data.floor)],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd className="ds-num">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="help">{t(data.talksOpen ? 'contracts.talksOpen' : 'contracts.talksClosed')}</p>
          <p className="help">{t('contracts.practiceHelp', { max: data.roster.practiceMax, age: data.roster.practiceAge })}</p>
        </About>
      </div>
      <dl className="mg-figs ds-panel">
        {figs.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="ds-num">{v}</dd>
          </div>
        ))}
      </dl>
      {delegate && <DelegateSwitch item="CONTRACTS" on={delegate.on} {...(delegate.busy !== undefined ? { busy: delegate.busy } : {})} onChange={delegate.onChange} />}
      {reply && (
        <p role="status" className="mg-note">
          {reply}
        </p>
      )}
      {groups.map(({ g, rows }) => (
        <section key={g} className="mg-group" aria-label={t(`contracts.group.${g}`)}>
          <button type="button" className="mg-group-head" aria-expanded={unfolded.has(g)} {...tapProps({ onClick: () => fold(g) })}>
            <span>{t(`contracts.group.${g}`)}</span>
            <span className="ds-num">{t('contracts.groupCount', { n: rows.length })}</span>
          </button>
          {unfolded.has(g) && (
      <ul className="ds-rowcards mg-list" aria-label={t(`contracts.group.${g}`)}>
        {(whole.has(g) ? rows : rows.slice(0, GROUP_ROWS)).map((p) => (
          <li key={p.id} className={`ds-rowcard mg-row${opened === p.id ? ' open' : ''}`}>
            <button
              type="button"
              className="ds-rowcard-main mg-row-open"
              aria-expanded={opened === p.id}
              {...tapProps({ onClick: () => setOpened(opened === p.id ? null : p.id) })}
            >
              <span className="mg-row-head">
                <span className="mg-row-name">{shortName(p.name)}</span>
                {p.practice && <span className="ds-chip-static">{t('contracts.practice')}</span>}
              </span>
              <span className="mg-meta ds-num">
                <span>{p.position}</span>
                <span>{p.ovr}</span>
                {p.ask !== undefined ? <span className="mg-ask">{t('contracts.askShort', { m: m(p.ask) })}</span> : <span>{m(p.salary)}</span>}
                {p.yearsLeft > 0 && <span>{t('contracts.years', { n: p.yearsLeft })}</span>}
              </span>
            </button>
            {opened === p.id && (
              <>
                <span className="mg-meta">
                  {shortName(p.name) !== p.name && <span className="mg-item">{p.name}</span>}
                  <Item label={t('contracts.col.age')}>{p.age}</Item>
                  <Item label={t('contracts.col.guarantee')}>{p.guarantee}%</Item>
                  {p.ask !== undefined && <Item label={t('staff.col.salary')}>{m(p.salary)}</Item>}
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
                      {t('contracts.option', { m: m(p.option) })}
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
              </>
            )}
            {confirm === p.id && (
              <span className="mg-confirm">
                <span>{t('contracts.releaseConfirm', { now: m(p.dead.now), next: m(p.dead.next) })}</span>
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
                          m: m(a.counter.salary),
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
          )}
          {unfolded.has(g) && !whole.has(g) && rows.length > GROUP_ROWS && (
            <Button className="mg-more" onClick={() => setWhole((w) => new Set([...w, g]))}>
              {t('contracts.more', { n: rows.length - GROUP_ROWS })}
            </Button>
          )}
        </section>
      ))}
    </section>
  );
}
