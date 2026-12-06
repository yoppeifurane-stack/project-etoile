/**
 * The visual tab's bulk add (docs/11 §4.1.1; T3-14): one player's pictures, whatever their file
 * names. Each picture is put in a family by its shape and transparency and given a slot in the
 * family's order by the file time (`assignUnnamedArt` in core); the confirmation table shows a
 * thumbnail and a drop-down per picture, and nothing is saved before 「反映」.
 * @see docs/11_art_pipeline.md §4.1.1
 */
import { useContext, useState, type DragEvent } from 'react';
import {
  artFamily,
  assignUnnamedArt,
  checkImage,
  initialCrops,
  inspectImage,
  isEventOutfit,
  parseTargetKey,
  targetKey,
  unnamedChoices,
  type ArtFamily,
  type ArtTarget,
  type ImageIssue,
} from '@etoile/core';
import type { VisualSlotInput } from '@etoile/persistence';
import { t } from '../i18n/index.ts';
import { tk } from './parts.tsx';
import { useArt, type ArtAsset, type ArtLibrary } from '../art/library.ts';
import { ArtImage } from '../art/ArtImage.tsx';
import { defaultMainSlots, prepareSlots } from '../art/slots.ts';
import { readBytes } from './VisualTab.tsx';
import { CollabArtContext, collabIdOf } from '../learning/CollabSheet.tsx';

const ACCEPT = 'image/png,image/jpeg,image/webp';
const THUMB = 48;

interface Row {
  readonly name: string;
  readonly asset?: ArtAsset;
  /** The automatic check's error (the picture cannot be used). */
  readonly error?: string;
  readonly family: ArtFamily | null;
  /** `targetKey` of the slot, or '' (not used). */
  readonly key: string;
}

/** The automatic check's error (undefined = not an image). */
function issueText(i: ImageIssue | undefined): string {
  if (!i) return t('visual.check.FORMAT');
  return tk(`visual.check.${i.code}`, {
    ...('side' in i ? { side: i.side } : {}),
    ...('bytes' in i ? { mb: (i.bytes / 1024 / 1024).toFixed(1) } : {}),
  });
}

/** The text of a variant (`EVENT_2` → 「イベント衣装2」). */
export function variantText(v: string): string {
  if (v.includes('.')) return v.split('.').map(variantText).join('・');
  if (isEventOutfit(v)) return t('visual.variant.EVENT', { n: v.slice('EVENT_'.length) });
  if (/^FREE_\d+$/.test(v)) return t('visual.variant.FREE', { n: v.slice('FREE_'.length) });
  if (v.startsWith('SEASON_')) return t('visual.variant.SEASON', { id: v.slice('SEASON_'.length) });
  return tk(`visual.variant.${v}`);
}

/** The text of a target (`CARD:PRACTICE` → 「カード絵・衣装：練習着」). */
export function targetText(x: ArtTarget): string {
  const slot = t(`visual.slot.${x.slot}`);
  if (x.slot === 'STAND' && x.variant === '') return `${slot}・${variantText('NORMAL')}`;
  return x.variant ? `${slot}・${variantText(x.variant)}` : slot;
}

/** The slot rows of the assigned pictures (MAIN also writes the icon and card cut from it). */
export function bulkSlots(rows: readonly { asset: ArtAsset; target: ArtTarget }[]) {
  const out: VisualSlotInput[] = [];
  for (const { asset, target } of rows) {
    // A MAIN variant (an outfit or an expression of the stage picture, docs/11 §3.2) has no crops.
    if (target.slot === 'MAIN' && target.variant) out.push({ slot: 'MAIN', variant: target.variant, hash: asset.hash, crop: null });
    else if (target.slot === 'MAIN') out.push(...defaultMainSlots(asset));
    else if (target.slot === 'CARD')
      out.push({
        slot: 'CARD',
        variant: target.variant,
        hash: asset.hash,
        crop: initialCrops(asset.width, asset.height).CARD,
      });
    else out.push({ slot: target.slot, variant: target.variant, hash: asset.hash, crop: null });
  }
  return out;
}

/**
 * A picture dropped on a roster row (T3-14): checked, stored and saved as the main picture with
 * the default face centre and crops. Throws the check's message when the file cannot be used.
 */
export async function saveMainFromFile(
  lib: ArtLibrary,
  file: File,
  now: string,
  save: (slots: readonly VisualSlotInput[]) => Promise<unknown>,
): Promise<void> {
  const bytes = await readBytes(file);
  const { info, issues } = checkImage(bytes.length, inspectImage(bytes));
  const bad = issues.find((x) => x.level === 'error');
  if (!info || bad) throw new Error(issueText(bad));
  const asset = await lib.import(file.name, bytes, now);
  const slots = defaultMainSlots(asset);
  await save(slots);
  await prepareSlots(lib, slots);
}

export function BulkAdd({
  busy,
  now,
  run,
  onSave,
  byName,
  help,
}: {
  busy: boolean;
  now: () => string;
  /** The tab's busy / error wrapper. */
  run: (f: () => Promise<void>) => Promise<void>;
  onSave: (slots: readonly VisualSlotInput[]) => Promise<void>;
  /** A file whose name says where it goes (T9-08: the staff's pictures); the rest go by shape and time. */
  byName?: (file: string) => ArtTarget | undefined;
  help?: string;
}) {
  const lib = useArt();
  const collabArt = useContext(CollabArtContext);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [over, setOver] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const pick = (files: readonly File[]) =>
    run(async () => {
      setMessage(null);
      const read: { name: string; time: number; asset?: ArtAsset; error?: string }[] = [];
      // A collab picture (`collab_<id>.png`, T12-09) goes into its request, not into a slot.
      let collabs = 0;
      const missing: string[] = [];
      for (const f of files) {
        const id = collabArt ? collabIdOf(f.name) : null;
        if (collabArt && id !== null) {
          try {
            const stored = await lib.collabImport(await readBytes(f));
            if (await collabArt(id, stored.hash)) collabs++;
            else missing.push(f.name);
          } catch (e) {
            read.push({ name: f.name, time: f.lastModified, error: String(e) });
          }
          continue;
        }
        const bytes = await readBytes(f);
        const { info, issues } = checkImage(bytes.length, inspectImage(bytes));
        const bad = issues.find((x) => x.level === 'error');
        // The browser gives the last change time (File.lastModified), not the creation time.
        const base = { name: f.name, time: f.lastModified };
        if (!info || bad) read.push({ ...base, error: issueText(bad) });
        else read.push({ ...base, asset: await lib.import(f.name, bytes, now()) });
      }
      const named = read.map((r) => (r.asset && byName ? byName(r.name) : undefined));
      const ok = read.flatMap((r, i) => (r.asset && !named[i] ? [{ ...r, asset: r.asset }] : []));
      const assigned = assignUnnamedArt(
        ok.map((r) => ({
          name: r.name,
          width: r.asset.width,
          height: r.asset.height,
          hasAlpha: r.asset.hasAlpha,
          time: r.time,
        })),
      );
      let k = 0;
      if (collabs > 0 || missing.length > 0) setMessage([...(collabs > 0 ? [t('bulkAdd.collab', { n: collabs })] : []), ...missing.map((n) => t('bulkAdd.collabMissing', { name: n }))].join(' '));
      if (read.length === 0) {
        setRows(null);
        return;
      }
      setRows(
        read.map((r, i): Row => {
          if (!r.asset) return { name: r.name, error: r.error ?? '', family: null, key: '' };
          const n = named[i];
          if (n) return { name: r.name, asset: r.asset, family: artFamily(r.asset.width, r.asset.height, r.asset.hasAlpha), key: targetKey(n) };
          const a = assigned[k++]!;
          return {
            name: r.name,
            asset: r.asset,
            family: a.family,
            key: a.target ? targetKey(a.target) : '',
          };
        }),
      );
    });

  const keys = (rows ?? []).map((r) => r.key).filter((k) => k !== '');
  const clash = (k: string) => k !== '' && keys.filter((x) => x === k).length > 1;
  const used = (rows ?? []).filter((r) => r.asset && r.key !== '');
  const canApply = used.length > 0 && !used.some((r) => clash(r.key));
  const choices = unnamedChoices(Math.max(1, rows?.length ?? 1));

  const apply = () =>
    run(async () => {
      if (!rows || !canApply) return;
      const slots = bulkSlots(
        used.map((r) => ({ asset: r.asset!, target: parseTargetKey(r.key)! })),
      );
      await onSave(slots);
      await prepareSlots(lib, slots);
      setRows(null);
      setMessage(t('bulkAdd.done', { n: used.length }));
    });

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    const files = [...e.dataTransfer.files];
    if (files.length && !busy) void pick(files);
  };

  return (
    <section className="card bulk-add" aria-label={t('bulkAdd.heading')}>
      <h3>{t('bulkAdd.heading')}</h3>
      <p className="help">{help ?? t('bulkAdd.help')}</p>
      <div className="toolbar">
        <label className={`button ${busy ? 'disabled' : ''}`}>
          {t('bulkAdd.pick')}
          <input
            type="file"
            accept={ACCEPT}
            multiple
            disabled={busy}
            aria-label={t('bulkAdd.pick')}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) void pick(files);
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
        {t('bulkAdd.drop')}
      </div>
      {message && <p role="status">{message}</p>}
      {rows && (
        <>
          <table className="bulk-table" aria-label={t('bulkAdd.table')}>
            <thead>
              <tr>
                <th>{t('bulkAdd.col.picture')}</th>
                <th>{t('bulk.col.file')}</th>
                <th>{t('bulkAdd.col.kind')}</th>
                <th>{t('bulkAdd.col.target')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.name}-${i}`} className={clash(r.key) ? 'clash' : ''}>
                  <td>
                    {r.asset && (
                      <ArtImage
                        hash={r.asset.hash}
                        crop={null}
                        width={THUMB}
                        height={THUMB}
                        live
                        label={r.name}
                      />
                    )}
                  </td>
                  <td>
                    {r.name}
                    {r.asset && (
                      <span className="help">
                        {' '}
                        {r.asset.width}×{r.asset.height}
                        {r.asset.hasAlpha ? ` ${t('bulkAdd.alpha')}` : ''}
                      </span>
                    )}
                  </td>
                  <td>
                    {r.error
                      ? r.error
                      : r.family
                        ? t(`bulkAdd.family.${r.family}`)
                        : t('bulkAdd.family.none')}
                  </td>
                  <td>
                    {r.asset && (
                      <select
                        aria-label={t('bulkAdd.targetOf', { file: r.name })}
                        value={r.key}
                        disabled={busy}
                        onChange={(e) => {
                          const key = e.target.value;
                          setRows((rs) => rs && rs.map((x, j) => (j === i ? { ...x, key } : x)));
                        }}
                      >
                        <option value="">{t('bulkAdd.skip')}</option>
                        {choices.map((c) => (
                          <option key={targetKey(c)} value={targetKey(c)}>
                            {targetText(c)}
                          </option>
                        ))}
                      </select>
                    )}
                    {clash(r.key) && <span className="error"> {t('bulkAdd.clash')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="toolbar">
            <button type="button" disabled={busy || !canApply} onClick={() => void apply()}>
              {t('bulk.apply', { n: used.length })}
            </button>
            <button type="button" disabled={busy} onClick={() => setRows(null)}>
              {t('bulkAdd.cancel')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
