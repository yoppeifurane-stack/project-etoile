/**
 * Help (docs/02 §15, docs/06 §8, T7-04): the 「？」 of every screen — the assistant's guide for the
 * screen again — and the glossary (search, categories).
 * @see docs/06_ui_ux.md §8
 */
import { createPortal } from 'react-dom';
import { InFlow, PagedFlow } from '../ui/PagedFlow.tsx';
import { usePortrait } from '../ui/media.ts';
import { useEffect, useRef, useState } from 'react';
import type { ClubRef } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { AssistantPortrait } from './AssistantGuide.tsx';
import { CATEGORIES, guideLines, searchTerms, TUTORIAL } from './glossary.ts';

export function HelpPanel({
  screen,
  club,
  tab: firstTab = 'screen',
  onClose,
}: {
  screen: string;
  club: Pick<ClubRef, 'colors'>;
  tab?: 'screen' | 'glossary';
  onClose: () => void;
}) {
  const [tab, setTab] = useState(firstTab);
  const portrait = usePortrait();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const terms = searchTerms(q, cat || undefined);
  // The keyboard (docs/06 §7): the panel takes the focus, Escape closes it.
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  // Put on the body (not under the section's pages) and, on a portrait screen, paged itself (ADR-015).
  return createPortal(
    <InFlow.Provider value={false}>
    <div className="help-backdrop" onClick={onClose}>
      <section
        ref={panel}
        tabIndex={-1}
        className="help-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t('help.heading')}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="help-head">
          <h2>{t('help.heading')}</h2>
          <button type="button" onClick={onClose} aria-label={t('help.close')}>
            ✕
          </button>
        </header>
        <div className="tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'screen'}
            onClick={() => setTab('screen')}
          >
            {t('help.screen')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'glossary'}
            onClick={() => setTab('glossary')}
          >
            {t('help.glossary')}
          </button>
        </div>
        {tab === 'glossary' && (
          <div className="toolbar glossary-tools">
            <input
              type="search"
              value={q}
              placeholder={t('help.search')}
              aria-label={t('help.search')}
              onChange={(e) => setQ(e.target.value)}
            />
            <select value={cat} aria-label={t('help.category')} onChange={(e) => setCat(e.target.value)}>
              <option value="">{t('help.allCategories')}</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameJa}
                </option>
              ))}
            </select>
            <span className="help">{t('help.count', { n: terms.length })}</span>
          </div>
        )}
        {/* The guide or the terms, a page at a time on a portrait screen (the search stays above). */}
        <PagedFlow enabled={portrait} key={`${tab}:${q}:${cat}`} className="help-body">
          {tab === 'screen' ? (
            <div className="guide-card">
              <AssistantPortrait club={club} size={72} />
              <div className="guide-text">
                <p className="guide-speaker">
                  {TUTORIAL.assistant.nicknameJa}
                  <span className="guide-role">{TUTORIAL.assistant.roleJa}</span>
                </p>
                {guideLines(screen).map((x) => (
                  <p key={x} className="guide-line">
                    {x}
                  </p>
                ))}
              </div>
            </div>
          ) : (
            <dl className="glossary-list glossary">
              {terms.map((x) => (
                <div key={x.id}>
                  <dt>
                    {x.term}
                    {x.aliases?.length ? <span className="help"> {x.aliases.join(t('list.sep'))}</span> : null}
                  </dt>
                  <dd>{x.text}</dd>
                </div>
              ))}
            </dl>
          )}
        </PagedFlow>
      </section>
    </div>
    </InFlow.Provider>,
    document.body,
  );
}
