/**
 * The resource screen (T22-04, docs/06 §4.15): topics, points, étoiles, collab tickets and knacks on
 * one sheet — how many, what they are for; a row opens how they grow. Opened from the home's topic
 * count. The numbers come from the same stores the actions spend from (learning.db, the save).
 * @see docs/06_ui_ux.md §4.15
 */
import { useEffect, useState } from 'react';
import { t } from '../i18n/index.ts';
import { tapProps } from '../ui/feel.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { learningNumbers } from './setup.ts';

/** What the sheet shows; whole numbers (the wallet keeps halves, shown rounded down). */
export interface ResourceCounts {
  readonly topics: { readonly held: number; readonly cap: number; readonly perTopic: number; readonly progress: number };
  readonly points: number;
  readonly etoiles: number;
  readonly tickets: { readonly held: number; readonly points: number; readonly perTicket: number };
  readonly knacks: { readonly levels: number; readonly players: number };
}

type Row = { readonly id: 'topics' | 'points' | 'etoiles' | 'tickets' | 'knacks'; readonly count: string; readonly grow: string };

/** The five rows in order, their counts and how each grows. @see docs/06_ui_ux.md §4.15 */
export function resourceRows(c: ResourceCounts): Row[] {
  const r = learningNumbers.rewards;
  return [
    { id: 'topics', count: t('res.count.topics', { n: c.topics.held, cap: c.topics.cap }), grow: t('res.grow.topics', { n: c.topics.perTopic, cap: c.topics.cap, rest: Math.max(0, c.topics.perTopic - c.topics.progress) }) },
    { id: 'points', count: String(Math.floor(c.points)), grow: t('res.grow.points', { cap: r.walletCap }) },
    { id: 'etoiles', count: String(Math.floor(c.etoiles)), grow: t('res.grow.etoiles', { cap: r.walletCap, rate: r.overflowRate }) },
    { id: 'tickets', count: t('res.count.tickets', { n: c.tickets.held }), grow: t('res.grow.tickets', { n: c.tickets.perTicket, rest: Math.max(0, Math.ceil(c.tickets.perTicket - c.tickets.points)) }) },
    { id: 'knacks', count: t('res.count.knacks', { n: c.knacks.levels }), grow: t('res.grow.knacks', { n: c.knacks.players }) },
  ];
}

export function Resources({ load, onClose }: { load: () => Promise<ResourceCounts>; onClose: () => void }) {
  const [counts, setCounts] = useState<ResourceCounts | null>(null);
  const [open, setOpen] = useState<Row['id'] | null>(null);
  useEffect(() => {
    let live = true;
    void load().then((c) => live && setCounts(c), () => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Sheet title={t('res.title')} onClose={onClose} className="resources-sheet">
      {!counts ? (
        <p className="muted">{t('app.loading')}</p>
      ) : (
        <ul className="ds-rowcards resources-list" aria-label={t('res.title')}>
          {resourceRows(counts).map((x) => (
            <li key={x.id} className={`ds-rowcard resource-row resource-${x.id}`}>
              <button type="button" className="resource-head" aria-expanded={open === x.id} {...tapProps({ onClick: () => setOpen(open === x.id ? null : x.id) })}>
                <span className="resource-name">{t(`res.name.${x.id}`)}</span>
                <b className="resource-count big-num">{x.count}</b>
                <span className="resource-use">{t(`res.use.${x.id}`)}</span>
              </button>
              {open === x.id && <p className="resource-grow">{x.grow}</p>}
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
