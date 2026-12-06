/**
 * The data transfer screen (T8-02, ADR-012), from the title menu: writes the character pictures
 * (one zip, every picture of the library), a save or learning.db into the transfer folder, and
 * reads such files back (from the folder, or picked in the app). On the iPhone the folder is in
 * the Files app; on the Mac and Windows its path is shown. Where the WebView can share files,
 * an exported file can be sent with the share sheet.
 * @see docs/adr/ADR-012-ios.md, docs/ios.md
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import { useArt } from '../art/library.ts';
import { reloadAssistantArt } from '../help/assistantArt.ts';
import { isIOS } from '../platform.ts';
import { manualSlots, type SaveStore, type SlotInfo } from '../save-slots/store.ts';
import { slotLabel } from '../screens/SlotList.tsx';
import {
  MAX_PICK_BYTES,
  MAX_SHARE_BYTES,
  stampOf,
  type TransferApi,
  type TransferFile,
} from './api.ts';

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0);

type ShareNavigator = Navigator & {
  canShare?: (d: { files: File[] }) => boolean;
  share?: (d: { files: File[] }) => Promise<void>;
};

/** Whether the share sheet can take a file (WKWebView on the iPhone; not every desktop WebView). */
function canShareFiles(): boolean {
  const n = globalThis.navigator as ShareNavigator | undefined;
  return typeof n?.share === 'function' && typeof n.canShare === 'function' && typeof File === 'function';
}

const KIND_KEY = {
  art: 'transfer.kind.art',
  save: 'transfer.kind.save',
  learning: 'transfer.kind.learning',
  other: 'transfer.kind.other',
} as const;

export function DataTransfer({
  api,
  store,
  onBack,
  now = () => new Date(),
}: {
  /** Undefined in the browser preview (no transfer folder). */
  api: TransferApi | undefined;
  store: SaveStore;
  onBack: () => void;
  now?: () => Date;
}) {
  const lib = useArt();
  const [dir, setDir] = useState('');
  const [files, setFiles] = useState<TransferFile[]>([]);
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  const [exportSlot, setExportSlot] = useState('');
  const [importSlot, setImportSlot] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<TransferFile | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    if (!api) return;
    const [info, list] = await Promise.all([api.info(), store.list()]);
    setDir(info.dir);
    setFiles(info.files);
    setSlots(list);
    setExportSlot((s) => s || list[0]?.slot || '');
  }, [api, store]);
  useEffect(() => {
    refresh().catch((e: unknown) => setError(String(e)));
  }, [refresh]);

  const act = async (f: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setMessage(await f());
    } catch (e) {
      setError(t('transfer.failed', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
      setConfirm(null);
      await refresh().catch(() => undefined);
    }
  };

  if (!api)
    return (
      <section className="transfer" aria-label={t('transfer.heading')}>
        <h2>{t('transfer.heading')}</h2>
        <p>{t('transfer.browser')}</p>
        <button type="button" onClick={onBack}>
          {t('common.back')}
        </button>
      </section>
    );

  const exported = (file: TransferFile, extra = '') => {
    setLastExport(file);
    return t('transfer.exported', { name: file.name, size: mb(file.bytes) }) + extra;
  };
  const bySlot = new Map(slots.map((s) => [s.slot, s]));
  const firstEmpty = manualSlots().find((s) => !bySlot.has(s)) ?? 'manual-1';
  const slotText = (s: string) => {
    const info = bySlot.get(s as SlotInfo['slot']);
    return info?.team
      ? t('transfer.slotInfo', { slot: slotLabel(info.slot), team: info.team, year: info.year ?? '' })
      : t('transfer.slotEmpty', { slot: slotLabel(s as SlotInfo['slot']) });
  };

  const share = async (file: TransferFile) => {
    const bytes = await api.read(file.name);
    const f = new File([bytes as Uint8Array<ArrayBuffer>], file.name, { type: 'application/octet-stream' });
    const n = navigator as ShareNavigator;
    if (!n.canShare!({ files: [f] })) throw new Error(t('transfer.cannotShare'));
    await n.share!({ files: [f] });
    return null;
  };

  const pick = async (file: File) => {
    if (file.size > MAX_PICK_BYTES) throw new Error(t('transfer.tooBig', { size: mb(MAX_PICK_BYTES) }));
    const got = await api.receive(file.name, new Uint8Array(await file.arrayBuffer()));
    return t('transfer.received', { name: got.name });
  };

  const importFile = (f: TransferFile) => {
    switch (f.kind) {
      case 'art':
        return act(async () => {
          const r = await api.importArt(f.name, now().toISOString());
          // The assistant GM's pictures may have come with it (T9-08).
          void reloadAssistantArt(lib);
          const head = t('transfer.artImported', { added: r.added, known: r.known, presets: r.presets, templates: r.templates }) + (r.collab ? ` ${t('transfer.collabImported', { n: r.collab })}` : '');
          return r.skipped.length ? `${head} ${t('transfer.artSkipped', { n: r.skipped.length, list: r.skipped.slice(0, 5).join(' / ') })}` : head;
        });
      case 'save': {
        const slot = importSlot[f.name] ?? firstEmpty;
        if (bySlot.has(slot as SlotInfo['slot']) && confirm !== f.name) return void setConfirm(f.name);
        return act(async () => {
          await api.importSave(f.name, slot);
          return t('transfer.saveImported', { slot: slotLabel(slot as SlotInfo['slot']) });
        });
      }
      case 'learning':
        if (confirm !== f.name) return void setConfirm(f.name);
        return act(async () => {
          await api.importLearning(f.name);
          return t('transfer.learningImported');
        });
      default:
        return undefined;
    }
  };

  return (
    <section className="transfer" aria-label={t('transfer.heading')}>
      <h2>{t('transfer.heading')}</h2>
      <p className="help">{t(isIOS() ? 'transfer.whereIOS' : 'transfer.whereDesktop')}</p>
      <p className="transfer-dir">
        <code>{dir}</code>
      </p>

      <h3>{t('transfer.exportHeading')}</h3>
      <div className="transfer-actions">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            act(async () => {
              const d = now();
              const r = await api.exportArt(stampOf(d), d.toISOString());
              return exported(r.file, r.missing ? ` ${t('transfer.artMissing', { n: r.missing })}` : '');
            })
          }
        >
          {t('transfer.exportArt')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => act(async () => exported((await api.exportLearning(stampOf(now()))).file))}
        >
          {t('transfer.exportLearning')}
        </button>
        <span className="transfer-save">
          <select aria-label={t('transfer.exportSlot')} value={exportSlot} onChange={(e) => setExportSlot(e.target.value)} disabled={busy || slots.length === 0}>
            {slots.length === 0 && <option value="">{t('slots.none')}</option>}
            {slots.map((s) => (
              <option key={s.slot} value={s.slot}>
                {slotText(s.slot)}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy || !exportSlot}
            onClick={() => act(async () => exported((await api.exportSave(exportSlot, stampOf(now()))).file))}
          >
            {t('transfer.exportSave')}
          </button>
        </span>
      </div>
      {lastExport && canShareFiles() && lastExport.bytes <= MAX_SHARE_BYTES && (
        <button type="button" disabled={busy} onClick={() => act(() => share(lastExport))}>
          {t('transfer.share', { name: lastExport.name })}
        </button>
      )}

      <h3>{t('transfer.importHeading')}</h3>
      <p className="help">{t('transfer.importHelp')}</p>
      <button type="button" disabled={busy} onClick={() => picker.current?.click()}>
        {t('transfer.pick')}
      </button>
      <input
        ref={picker}
        type="file"
        accept=".zip,.etoile,.db,.sqlite"
        hidden
        data-testid="transfer-picker"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void act(() => pick(file));
        }}
      />
      {files.length === 0 ? (
        <p>{t('transfer.empty')}</p>
      ) : (
        <ul className="transfer-files">
          {files.map((f) => (
            <li key={f.name}>
              <span className="transfer-name">{f.name}</span>
              <span className="transfer-kind">
                {t('transfer.fileInfo', { kind: t(KIND_KEY[f.kind]), size: mb(f.bytes) })}
              </span>
              {f.kind === 'save' && (
                <select
                  aria-label={t('transfer.importSlot', { name: f.name })}
                  value={importSlot[f.name] ?? firstEmpty}
                  onChange={(e) => {
                    setImportSlot({ ...importSlot, [f.name]: e.target.value });
                    setConfirm(null);
                  }}
                >
                  {manualSlots().map((s) => (
                    <option key={s} value={s}>
                      {slotText(s)}
                    </option>
                  ))}
                </select>
              )}
              {f.kind !== 'other' && (
                <button type="button" disabled={busy} onClick={() => void importFile(f)}>
                  {confirm === f.name
                    ? t(f.kind === 'learning' ? 'transfer.confirmLearning' : 'transfer.confirmOverwrite')
                    : t('transfer.import')}
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => act(async () => (await api.remove(f.name), t('transfer.removed', { name: f.name })))}>
                {t('transfer.remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {confirm && <p className="help">{t(files.find((f) => f.name === confirm)?.kind === 'learning' ? 'transfer.learningNote' : 'transfer.overwriteNote')}</p>}
      {busy && <p>{t('transfer.working')}</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <button type="button" onClick={onBack} disabled={busy}>
        {t('common.back')}
      </button>
    </section>
  );
}
