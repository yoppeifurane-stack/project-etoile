/**
 * The memorial pictures (docs/02 §11.11, docs/11 §5.3, T6-13): each milestone's prompt to copy into
 * an image generator of the user's own (the game sends nothing), the picture they made imported
 * back, and the style block the prompts start with.
 * @see docs/02_gdd.md §11.11, docs/11_art_pipeline.md §5.3
 */
import { useRef, useState } from 'react';
import type { MemorialData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { ArtImage } from '../art/ArtImage.tsx';
import { useArt } from '../art/library.ts';
import { copyText } from '../art/PromptHelper.tsx';
import { readBytes } from '../players/VisualTab.tsx';
import { Button } from '../ui/controls.tsx';

export interface MemorialActions {
  /** Keeps an imported picture (art library hash) with a memorial. */
  readonly onImage: (id: number, hash: string) => Promise<void>;
  readonly onStyle: (style: string) => Promise<void>;
  /** Hangs a memorial on the stage (null: takes it down). */
  readonly onStage: (id: number | null) => Promise<void>;
}

const now = () => new Date().toISOString();

/** A real button that opens a hidden file input (T12-16: no label posing as a button). */
function ImportButton({ label, onFile }: { label: string; onFile: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant="secondary" onClick={() => input.current?.click()}>
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        aria-label={label}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </>
  );
}

/** The memorial pictures: prompts to copy, pictures imported back, the style. @see docs/11_art_pipeline.md §5.3 */
export function Memorials({ data, actions, onOpen }: { data: MemorialData; actions: MemorialActions; onOpen: (hash: string) => void }) {
  const lib = useArt();
  const [copied, setCopied] = useState<number | null>(null);
  const [style, setStyle] = useState(data.style);
  const [error, setError] = useState<string | null>(null);
  const importFor = async (id: number, file: File) => {
    setError(null);
    try {
      const asset = await lib.import(file.name, await readBytes(file), now());
      await actions.onImage(id, asset.hash);
    } catch {
      setError(t('memorial.importFailed'));
    }
  };
  return (
    <section className="memorials" aria-label={t('memorial.heading')}>
      <p className="muted">{t('memorial.howto')}</p>
      {error && <p role="alert">{error}</p>}
      {data.items.length === 0 ? (
        <p className="muted">{t('memorial.none')}</p>
      ) : (
        <ul className="memorial-list">
          {data.items.map((m) => (
            <li key={m.id} className="card memorial-item">
              <h4>
                {t(`memorial.kind.${m.kind}`)}
                {m.title ? `「${m.title}」` : ''}
                {m.names.length > 0 && `：${m.names.join('・')}`}
              </h4>
              <p className="muted">{m.date}</p>
              {m.hash ? (
                <button type="button" className="memorial-open" onClick={() => onOpen(m.hash!)} aria-label={t('memorial.open')}>
                  <ArtImage hash={m.hash} crop={null} width={160} height={120} label="" />
                </button>
              ) : null}
              <textarea readOnly value={m.prompt} rows={6} aria-label={t('memorial.prompt')} />
              <div className="row memorial-actions">
                <Button variant="primary" onClick={() => void copyText(m.prompt).then((ok) => setCopied(ok ? m.id : -1))}>
                  {t('prompt.copy')}
                </Button>
                <ImportButton label={t(m.hash ? 'memorial.replace' : 'memorial.import')} onFile={(f) => void importFor(m.id, f)} />
                {m.hash && (
                  <Button aria-pressed={data.onStage === m.id} onClick={() => void actions.onStage(data.onStage === m.id ? null : m.id)}>
                    {t(data.onStage === m.id ? 'memorial.unhang' : 'memorial.hang')}
                  </Button>
                )}
                {copied === m.id && <span role="status">{t('prompt.copied')}</span>}
                {copied === -1 && <span role="status">{t('prompt.copyFailed')}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary>{t('memorial.style')}</summary>
        <p className="muted">{t('memorial.styleHint')}</p>
        <textarea value={style} placeholder={data.defaultStyle} rows={3} onChange={(e) => setStyle(e.target.value)} aria-label={t('memorial.style')} />
        <Button variant="secondary" onClick={() => void actions.onStyle(style)}>
          {t('memorial.saveStyle')}
        </Button>
      </details>
    </section>
  );
}
