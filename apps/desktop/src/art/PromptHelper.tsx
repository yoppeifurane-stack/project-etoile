/**
 * The prompt helper (docs/11 §5.2, §9.1; T3-13): picks the slot, expression, outfit and template,
 * shows the text and copies it. The game only writes the text (no network). The built-in
 * templates (core) can be copied into the user's own, which are kept in the art library.
 * @see docs/11_art_pipeline.md §5.2, §9.1
 */
import { useEffect, useState } from 'react';
import {
  DEFAULT_TEMPLATES,
  EXPRESSIONS,
  OUTFITS,
  buildPrompt,
  type ExpressionCode,
  type OutfitCode,
  type PromptInput,
  type PromptLang,
  type PromptSlot,
  type PromptTemplate,
} from '@etoile/core';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { useArt } from './library.ts';

const SLOTS: readonly PromptSlot[] = ['CARD', 'ICON', 'STAND', 'MAIN'];

/** Copies text (the clipboard API; false when the page may not use it). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function PromptHelper({
  input,
}: {
  input: Omit<PromptInput, 'lang' | 'slot' | 'expression' | 'outfit' | 'helmet'>;
}) {
  const lib = useArt();
  const [slot, setSlot] = useState<PromptSlot>('CARD');
  const [expression, setExpression] = useState<ExpressionCode>('NORMAL');
  const [outfit, setOutfit] = useState<OutfitCode>('UNIFORM_HOME');
  const [helmet, setHelmet] = useState(false);
  const [own, setOwn] = useState<PromptTemplate[]>([]);
  const [templateId, setTemplateId] = useState<number>(DEFAULT_TEMPLATES[0]!.id);
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const [editing, setEditing] = useState<PromptTemplate | null>(null);

  useEffect(() => {
    let live = true;
    lib.templates().then(
      (x) => live && setOwn(x),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [lib]);

  const all = [...DEFAULT_TEMPLATES, ...own];
  const template = all.find((x) => x.id === templateId) ?? DEFAULT_TEMPLATES[0]!;
  const text = buildPrompt(template, {
    ...input,
    lang: template.lang,
    slot,
    expression,
    outfit,
    helmet,
  });

  const copy = async (s: string) => setCopied((await copyText(s)) ? 'ok' : 'failed');
  const saveTemplate = async (asNew: boolean) => {
    if (!editing) return;
    const id = await lib.saveTemplate({ ...editing, id: asNew ? 0 : editing.id });
    setOwn(await lib.templates());
    setTemplateId(id);
    setEditing(null);
  };

  return (
    <section className="card prompt-helper" aria-label={t('prompt.heading')}>
      <h3>{t('prompt.heading')}</h3>
      <div className="prompt-options">
        <label>
          {t('prompt.slot')}
          <select value={slot} onChange={(e) => setSlot(e.target.value as PromptSlot)}>
            {SLOTS.map((s) => (
              <option key={s} value={s}>
                {tk(`visual.slot.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('prompt.expression')}
          <select
            value={expression}
            onChange={(e) => setExpression(e.target.value as ExpressionCode)}
          >
            {EXPRESSIONS.map((x) => (
              <option key={x} value={x}>
                {tk(`visual.expr.${x}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('prompt.outfit')}
          <select value={outfit} onChange={(e) => setOutfit(e.target.value as OutfitCode)}>
            {OUTFITS.map((x) => (
              <option key={x} value={x}>
                {tk(`visual.outfit.${x}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={helmet} onChange={(e) => setHelmet(e.target.checked)} />
          {t('prompt.helmet')}
        </label>
        <label>
          {t('prompt.template')}
          <select value={template.id} onChange={(e) => setTemplateId(Number(e.target.value))}>
            {all.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <textarea
        className="prompt-text"
        readOnly
        value={text}
        rows={7}
        aria-label={t('prompt.text')}
      />
      <div className="toolbar">
        <button type="button" onClick={() => void copy(text)}>
          {t('prompt.copy')}
        </button>
        <button
          type="button"
          aria-expanded={!!editing}
          onClick={() => setEditing(editing ? null : { ...template })}
        >
          {t('prompt.editTemplate')}
        </button>
        {copied && (
          <span role="status" className="help">
            {t(copied === 'ok' ? 'prompt.copied' : 'prompt.copyFailed')}
          </span>
        )}
      </div>
      {editing && (
        <div className="template-editor">
          <label>
            {t('prompt.template.name')}
            <input
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </label>
          <label>
            {t('prompt.template.lang')}
            <select
              value={editing.lang}
              onChange={(e) => setEditing({ ...editing, lang: e.target.value as PromptLang })}
            >
              <option value="en">{t('prompt.lang.en')}</option>
              <option value="ja">{t('prompt.lang.ja')}</option>
            </select>
          </label>
          <textarea
            rows={8}
            value={editing.body}
            aria-label={t('prompt.template.body')}
            onChange={(e) => setEditing({ ...editing, body: e.target.value })}
          />
          <p className="help">{t('prompt.template.vars')}</p>
          <div className="toolbar">
            <button
              type="button"
              disabled={!editing.name.trim()}
              onClick={() => void saveTemplate(true)}
            >
              {t('prompt.template.saveNew')}
            </button>
            {!editing.isDefault && editing.id > 0 && (
              <>
                <button type="button" onClick={() => void saveTemplate(false)}>
                  {t('prompt.template.save')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await lib.deleteTemplate(editing.id);
                    setOwn(await lib.templates());
                    setTemplateId(DEFAULT_TEMPLATES[0]!.id);
                    setEditing(null);
                  }}
                >
                  {t('prompt.template.delete')}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <ul className="help prompt-tips">
        {(['logo', 'stand', 'sheet'] as const).map((k) => (
          <li key={k}>{t(`prompt.tip.${k}`)}</li>
        ))}
      </ul>
    </section>
  );
}
