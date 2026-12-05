/**
 * The visual status (docs/11 §4.2, §5.2, §7.2, §9.2; T3-13), a sub-screen of the roster: every
 * player's face with badges, the least done first; bulk import with the confirmation table; the
 * team style and uniform description for the prompts (with the team sheet); the missing pictures
 * (given again) and the pictures this save does not use.
 * @see docs/11_art_pipeline.md §4.2, §5.2, §7.2, §9.2
 */
import { useEffect, useState, type DragEvent } from 'react';
import {
  ART_SLOTS,
  DEFAULT_FOCAL,
  checkDuplicates,
  checkImage,
  defaultUniformNote,
  initialCrops,
  inspectImage,
  matchArtFiles,
  teamSheet,
  variantAllowed,
  type ArtMatch,
  type ArtSlot,
  type PromptLang,
} from '@etoile/core';
import type { VisualSettings, VisualSlotInput } from '@etoile/persistence';
import type { VisualStatusData, VisualStatusRow } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { useAssistantPresets } from '../help/assistantArt.ts';
import { tk } from './parts.tsx';
import { useArt, type ArtAsset } from '../art/library.ts';
import { ArtImage } from '../art/ArtImage.tsx';
import { copyText } from '../art/PromptHelper.tsx';
import { PlayerPicture } from './Portrait.tsx';
import { readBytes } from './VisualTab.tsx';
import { variantText } from './BulkAdd.tsx';

export interface VisualStatusActions {
  saveSettings(s: VisualSettings): Promise<VisualStatusData>;
  bulk(items: readonly (VisualSlotInput & { player: string })[]): Promise<VisualStatusData>;
  replace(from: string, to: string): Promise<VisualStatusData>;
}

/** The badges of a row (docs/11 §9.2). */
function badges(r: VisualStatusRow): string[] {
  const out: string[] = [];
  if (!r.has.MAIN && !r.has.CARD && !r.has.ICON) out.push(t('status.none'));
  else if (!r.has.CARD && !r.has.STAND) out.push(t('status.mainOnly'));
  if (r.has.CARD) out.push(t('status.card'));
  if (r.has.STAND) out.push(t('status.stand'));
  if (r.variants > 0) out.push(t('status.variants', { n: r.variants }));
  return out;
}

/** A bulk row: the match, the file and its check. */
interface BulkRow extends ArtMatch {
  readonly bytes?: Uint8Array;
  readonly fileError?: string;
}

/** A hand-corrected row's status before the duplicate check. */
function recheck(r: BulkRow): BulkRow {
  if (r.fileError) return r;
  if (!r.slot) return { ...r, status: 'BAD_NAME' };
  if (!r.player) return { ...r, status: 'NOT_FOUND' };
  if (!variantAllowed(r.slot, r.variant)) return { ...r, status: 'BAD_VARIANT' };
  return { ...r, status: 'OK' };
}

export function VisualStatus({
  data,
  actions,
  onOpen,
  now,
}: {
  data: VisualStatusData;
  actions: VisualStatusActions;
  onOpen: (player: string) => void;
  now: () => string;
}) {
  const lib = useArt();
  const [rows, setRows] = useState<BulkRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<VisualSettings>(data.settings);
  const [sheetLang, setSheetLang] = useState<PromptLang>('ja');
  const [library, setLibrary] = useState<ArtAsset[] | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [over, setOver] = useState(false);

  useEffect(() => setSettings(data.settings), [data.settings]);
  // Which pictures of this save are missing from the library, and which the save does not use.
  useEffect(() => {
    let live = true;
    void (async () => {
      const all = await lib.list();
      const known = new Set(all.map((a) => a.hash));
      if (live) {
        setLibrary(all);
        setMissing(data.inUse.filter((h) => !known.has(h)));
      }
    })();
    return () => {
      live = false;
    };
  }, [lib, data.inUse]);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await f();
    } catch (e) {
      setError(t('visual.failed', { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  const candidates = data.players.map((p) => ({ id: p.id, name: p.name, jersey: p.jersey }));

  const pickFiles = (files: readonly File[]) =>
    run(async () => {
      const read = await Promise.all(files.map(async (f) => ({ f, bytes: await readBytes(f) })));
      const matched = matchArtFiles(
        read.map((x) => x.f.name),
        candidates,
      );
      setRows(
        checkDuplicates(
          matched.map((m, i): BulkRow => {
            const bytes = read[i]!.bytes;
            const { issues } = checkImage(bytes.length, inspectImage(bytes));
            const bad = issues.find((x) => x.level === 'error');
            return bad
              ? { ...m, status: 'BAD_NAME', fileError: t(`visual.check.${bad.code}`, {}) }
              : { ...m, bytes };
          }),
        ),
      );
    });

  const edit = (i: number, change: (r: BulkRow) => BulkRow) =>
    setRows((rs) => rs && checkDuplicates(rs.map((r, j) => (j === i ? recheck(change(r)) : r))));

  const apply = () =>
    run(async () => {
      if (!rows) return;
      const ok = rows.filter((r) => r.status === 'OK' && r.bytes && r.player && r.slot);
      const items: (VisualSlotInput & { player: string })[] = [];
      for (const r of ok) {
        const asset = await lib.import(r.file, r.bytes!, now());
        items.push({
          player: r.player!,
          slot: r.slot!,
          variant: r.variant,
          hash: asset.hash,
          crop: null,
        });
        // MAIN alone: the icon and card are cut from it (docs/11 §3), unless the batch has them.
        const has = (s: ArtSlot) =>
          ok.some((x) => x.player === r.player && x.slot === s && x.variant === '');
        if (r.slot === 'MAIN' && r.variant === '') {
          items[items.length - 1] = { ...items.at(-1)!, focal: DEFAULT_FOCAL };
          const crops = initialCrops(asset.width, asset.height);
          for (const s of ['ICON', 'CARD'] as const)
            if (!has(s))
              items.push({ player: r.player!, slot: s, hash: asset.hash, crop: crops[s] });
        }
      }
      if (items.length > 0) await actions.bulk(items);
      setRows(null);
      setMessage(t('bulk.done', { n: ok.length }));
    });

  const respecify = (from: string, file: File) =>
    run(async () => {
      const bytes = await readBytes(file);
      const asset = await lib.import(file.name, bytes, now());
      if (asset.hash !== from) await actions.replace(from, asset.hash);
      setMissing((m) => m.filter((h) => h !== from));
      setLibrary(await lib.list());
    });

  const done = data.players.filter((p) => p.has.MAIN || p.has.CARD || p.has.ICON).length;
  // The assistant GM's pictures (T9-08) are in use too, though no save holds them.
  const staff = new Set(useAssistantPresets().map((p) => p.hash));
  const unused = (library ?? []).filter((a) => !data.inUse.includes(a.hash) && !staff.has(a.hash));
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    const files = [...e.dataTransfer.files];
    if (files.length && !busy) void pickFiles(files);
  };

  return (
    <section className="visual-status" aria-label={t('status.heading')}>
      <h2>{t('status.heading')}</h2>
      <p className="help">{t('status.summary', { done, total: data.players.length })}</p>
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <section className="card" aria-label={t('bulk.heading')}>
        <h3>{t('bulk.heading')}</h3>
        <p className="help">{t('bulk.help')}</p>
        <div className="toolbar">
          <label className={`button ${busy ? 'disabled' : ''}`}>
            {t('bulk.pick')}
            <input
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp"
              disabled={busy}
              aria-label={t('bulk.pick')}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                if (files.length) void pickFiles(files);
              }}
            />
          </label>
        </div>
        <div
          className={`drop-zone ${over ? 'over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          {t('bulk.drop')}
        </div>
        {rows && (
          <>
            <table className="bulk-table">
              <thead>
                <tr>
                  <th>{t('bulk.col.file')}</th>
                  <th>{t('bulk.col.player')}</th>
                  <th>{t('bulk.col.slot')}</th>
                  <th>{t('bulk.col.variant')}</th>
                  <th>{t('bulk.col.status')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.file}-${i}`} className={`bulk-${r.status}`}>
                    <td>{r.file}</td>
                    <td>
                      <select
                        aria-label={t('bulk.col.player')}
                        value={r.player ?? ''}
                        disabled={!!r.fileError}
                        onChange={(e) => {
                          const id = e.target.value;
                          edit(i, ({ player: _, ...rest }) =>
                            id ? { ...rest, player: id } : rest,
                          );
                        }}
                      >
                        <option value="">{t('bulk.noPlayer')}</option>
                        {data.players.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.jersey ?? ''} {p.name}（{p.position}）
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        aria-label={t('bulk.col.slot')}
                        value={r.slot ?? ''}
                        disabled={!!r.fileError}
                        onChange={(e) =>
                          edit(i, (x) => ({ ...x, slot: e.target.value as ArtSlot }))
                        }
                      >
                        <option value="" disabled>
                          —
                        </option>
                        {ART_SLOTS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{r.variant ? variantText(r.variant) : '—'}</td>
                    <td>{r.fileError ?? tk(`bulk.status.${r.status}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="toolbar">
              <button
                type="button"
                disabled={busy || !rows.some((r) => r.status === 'OK')}
                onClick={() => void apply()}
              >
                {t('bulk.apply', { n: rows.filter((r) => r.status === 'OK').length })}
              </button>
              <button type="button" disabled={busy} onClick={() => setRows(null)}>
                {t('visual.cancel')}
              </button>
            </div>
          </>
        )}
      </section>

      <table className="status-table">
        <thead>
          <tr>
            <th />
            <th>#</th>
            <th>{t('roster.col.name')}</th>
            <th>{t('roster.col.pos')}</th>
            <th>{t('status.col.state')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.players.map((p) => (
            <tr key={p.id}>
              <td>
                <PlayerPicture
                  p={{ portrait: p.portrait, art: p.art }}
                  slot="ICON"
                  club={data.club}
                  size={40}
                />
              </td>
              <td>{p.jersey ?? ''}</td>
              <td>{p.name}</td>
              <td>{p.position}</td>
              <td>
                {badges(p).map((b) => (
                  <span key={b} className="status-badge">
                    {b}
                  </span>
                ))}
              </td>
              <td>
                <button type="button" onClick={() => onOpen(p.id)}>
                  {t('status.open')}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="card" aria-label={t('team.heading')}>
        <h3>{t('team.heading')}</h3>
        <label className="block">
          {t('team.style')}
          <textarea
            rows={3}
            value={settings.teamStyle}
            placeholder={t('team.stylePlaceholder')}
            onChange={(e) => setSettings({ ...settings, teamStyle: e.target.value })}
          />
        </label>
        <label className="block">
          {t('team.uniform')}
          <input
            value={settings.uniformNote}
            placeholder={defaultUniformNote(data.club.colors, 'en')}
            onChange={(e) => setSettings({ ...settings, uniformNote: e.target.value })}
          />
        </label>
        <div className="toolbar">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await actions.saveSettings(settings);
                setMessage(t('team.saved'));
              })
            }
          >
            {t('team.save')}
          </button>
          <select
            aria-label={t('prompt.template.lang')}
            value={sheetLang}
            onChange={(e) => setSheetLang(e.target.value as PromptLang)}
          >
            <option value="ja">{t('prompt.lang.ja')}</option>
            <option value="en">{t('prompt.lang.en')}</option>
          </select>
          <button
            type="button"
            onClick={async () => {
              const ok = await copyText(
                teamSheet(
                  { teamName: data.club.name, colors: data.club.colors, ...settings },
                  sheetLang,
                ),
              );
              setMessage(t(ok ? 'team.sheetCopied' : 'prompt.copyFailed'));
            }}
          >
            {t('team.sheet')}
          </button>
        </div>
      </section>

      <section className="card" aria-label={t('status.missing')}>
        <h3>{t('status.missing')}</h3>
        {missing.length === 0 ? (
          <p className="help">{t('status.noMissing')}</p>
        ) : (
          <ul className="plain">
            {missing.map((h) => (
              <li key={h}>
                <code>{h.slice(0, 12)}</code>{' '}
                <label className={`button ${busy ? 'disabled' : ''}`}>
                  {t('status.respecify')}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    aria-label={t('status.respecify')}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void respecify(h, f);
                    }}
                  />
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" aria-label={t('status.unused')}>
        <h3>{t('status.unused')}</h3>
        <p className="help">{t('status.unusedHelp')}</p>
        {unused.length === 0 ? (
          <p className="help">{t('status.noUnused')}</p>
        ) : (
          <ul className="visual-history">
            {unused.map((a) => (
              <li key={a.hash}>
                <ArtImage hash={a.hash} crop={null} width={40} height={40} />
                {a.originalName ?? a.hash.slice(0, 12)}（{a.width}×{a.height}）
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
