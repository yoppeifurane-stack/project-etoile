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
import { Picker } from '../ui/controls.tsx';
import { Tabs } from '../ui/Tabs.tsx';
import { CATEGORIES, guideLines, searchTerms, TUTORIAL } from './glossary.ts';

/** The help panel: the screen's guide and the glossary. @see docs/06_ui_ux.md §8 */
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
  const [tab, setTab] = useState<'screen' | 'glossary'>(firstTab);
  const portrait = usePortrait();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const terms = searchTerms(q, cat || undefined);
  // The keyboard (docs/06 §7): the panel takes the focus, Escape closes it.
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.focus();
    const key = (e: KeyboardEvent) => {
      // The category's sheet (T12-16) takes its own Escape first.
      if (e.key === 'Escape' && !document.querySelector('.ds-pick-sheet')) onClose();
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
        <Tabs
          tabs={[
            { id: 'screen', label: t('help.screen') },
            { id: 'glossary', label: t('help.glossary') },
          ]}
          value={tab}
          onChange={setTab}
          label={t('help.heading')}
        />
        {tab === 'glossary' && (
          <div className="toolbar glossary-tools">
            <input
              type="search"
              value={q}
              placeholder={t('help.search')}
              aria-label={t('help.search')}
              onChange={(e) => setQ(e.target.value)}
            />
            {/* The category (T12-16): a sheet of choices instead of a pull-down. */}
            <Picker
              label={t('help.category')}
              value={cat}
              options={[{ id: '', label: t('help.allCategories') }, ...CATEGORIES.map((c) => ({ id: c.id, label: c.nameJa }))]}
              onChange={setCat}
              className="glossary-cat"
            />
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
