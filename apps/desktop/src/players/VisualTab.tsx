/**
 * The player detail's visual tab (docs/11 §4.1, §9.1; T3-12): the slots and their pictures, one
 * picture imported at a time (file or drag and drop) with the automatic check, the crop editor,
 * previews as the screens show them, the history and the way back to the generated portrait.
 * The appearance profile and the prompt helper (T3-13) follow; bulk import is in the roster's
 * visual status (docs/11 §9.2).
 * @see docs/11_art_pipeline.md §2, §4.1, §8, §9.1
 */
import { useEffect, useState, type DragEvent } from 'react';
import {
  DEFAULT_FOCAL,
  EXPRESSIONS,
  checkImage,
  initialCrops,
  inspectImage,
  type Appearance,
  type ArtSlot,
  type ImageIssue,
  type PlayerArt,
} from '@etoile/core';
import type { VisualSlotInput } from '@etoile/persistence';
import type { ClubRef, RosterPlayer, VisualData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { useArt, type ArtAsset } from '../art/library.ts';
import { ArtImage } from '../art/ArtImage.tsx';
import { CropEditor, type CropDraft } from '../art/CropEditor.tsx';
import { PlayerCard } from './PlayerCard.tsx';
import { PlayerPicture } from './Portrait.tsx';
import { AppearanceEditor } from './AppearanceEditor.tsx';
import { PromptHelper } from '../art/PromptHelper.tsx';
import { CARD_PX, FEED_ICON, ROSTER_ICON, mainSlots, prepareMain } from '../art/slots.ts';
import { BulkAdd, targetText } from './BulkAdd.tsx';
import { ImageViewer, type ViewerItem } from '../art/ImageViewer.tsx';
import { Button } from '../ui/controls.tsx';

export interface VisualActions {
  load(): Promise<VisualData>;
  save(slots: readonly VisualSlotInput[]): Promise<VisualData>;
  restore(slot: ArtSlot, version: number): Promise<VisualData>;
  clear(): Promise<VisualData>;
  saveAppearance(appearance: Appearance, memo: string): Promise<VisualData>;
}

const ACCEPT = 'image/png,image/jpeg,image/webp';
const SCENE_PX = 180;

/** The file's bytes (FileReader where `arrayBuffer` is missing, as in older engines). */
export function readBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function')
    return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error ?? new Error('read failed'));
    r.readAsArrayBuffer(file);
  });
}

const SLOT_ORDER: readonly string[] = ['MAIN', 'CARD', 'STAND', 'ICON'];

/**
 * Every picture the player has now (T9-10): the base ones and the expressions and outfits, each
 * with its variant's name; the icon and card cut from the main picture are not pictures of their own.
 * @see docs/11 §9.1.1
 */
export function visualImages(history: VisualData['history']): (ViewerItem & { slot: string; variant: string })[] {
  const main = history.find((v) => v.active && v.slot === 'MAIN' && v.variant === '');
  return history
    .filter((v) => v.active)
    .filter((v) => !((v.slot === 'ICON' || v.slot === 'CARD') && v.variant === '' && v.crop && v.hash === main?.hash))
    .sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot) || (a.variant < b.variant ? -1 : a.variant > b.variant ? 1 : 0))
    .map((v) => ({ hash: v.hash, slot: v.slot, variant: v.variant, label: targetText({ slot: v.slot, variant: v.variant }) }));
}

const isExpression = (v: string) => (EXPRESSIONS as readonly string[]).includes(v);

const issueText = (i: ImageIssue) =>
  t(`visual.check.${i.code}`, {
    ...('side' in i ? { side: i.side } : {}),
    ...('bytes' in i ? { mb: (i.bytes / 1024 / 1024).toFixed(1) } : {}),
  });

export function VisualTab({
  p,
  club,
  actions,
  now,
}: {
  p: RosterPlayer;
  club: ClubRef;
  actions: VisualActions;
  /** ISO time for the library's ledger. */
  now: () => string;
}) {
  const lib = useArt();
  const [data, setData] = useState<VisualData | null>(null);
  const [assets, setAssets] = useState<ReadonlyMap<string, ArtAsset | null>>(new Map());
  const [check, setCheck] = useState<{ name: string; issues: ImageIssue[] } | null>(null);
  const [draft, setDraft] = useState<{ asset: ArtAsset; value: CropDraft } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [over, setOver] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    actions.load().then(
      (d) => live && setData(d),
      (e: unknown) => live && setError(String(e)),
    );
    return () => {
      live = false;
    };
  }, [actions]);

  // The ledger rows of the pictures shown (name, size; null = not in the library).
  useEffect(() => {
    if (!data) return;
    const hashes = [...new Set(data.history.map((v) => v.hash))].filter((h) => !assets.has(h));
    if (hashes.length === 0) return;
    let live = true;
    Promise.all(hashes.map(async (h) => [h, (await lib.get(h)) ?? null] as const)).then((rows) => {
      if (live) setAssets((m) => new Map([...m, ...rows]));
    });
    return () => {
      live = false;
    };
  }, [data, lib, assets]);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(t('visual.failed', { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  const importFile = (file: File) =>
    run(async () => {
      const bytes = await readBytes(file);
      const { info, issues } = checkImage(bytes.length, inspectImage(bytes));
      setCheck({ name: file.name, issues });
      setDraft(null);
      if (!info || issues.some((i) => i.level === 'error')) return;
      const asset = await lib.import(file.name, bytes, now());
      setAssets((m) => new Map(m).set(asset.hash, asset));
      setDraft({
        asset,
        value: { focal: DEFAULT_FOCAL, ...initialCrops(asset.width, asset.height) },
      });
    });

  const recrop = () =>
    run(async () => {
      const main = data?.art.MAIN;
      if (!main) return;
      const asset = await lib.get(main.hash);
      if (!asset) throw new Error(t('visual.missing'));
      const focal = main.focal ?? DEFAULT_FOCAL;
      const init = initialCrops(asset.width, asset.height, focal);
      const own = (s: 'ICON' | 'CARD') => {
        const a = data.art[s];
        return a && a.hash === main.hash && a.crop ? a.crop : init[s];
      };
      setCheck(null);
      setDraft({ asset, value: { focal, ICON: own('ICON'), CARD: own('CARD') } });
    });

  const save = () =>
    run(async () => {
      if (!draft) return;
      const { asset, value } = draft;
      const d = await actions.save(mainSlots(asset.hash, value.focal, value.ICON, value.CARD));
      setData(d);
      setDraft(null);
      setCheck(null);
      // The stored sizes and the ones the screens ask for (docs/11 §7.2).
      await prepareMain(lib, asset.hash, value.ICON, value.CARD);
    });

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file && !busy) void importFile(file);
  };

  if (!data) return <p>{error ?? t('app.loading')}</p>;
  if (!data.editable) return <p className="help">{t('visual.notEditable')}</p>;

  const art = data.art;
  const shown: PlayerArt = draft
    ? {
        MAIN: { hash: draft.asset.hash, crop: null, focal: draft.value.focal },
        ICON: { hash: draft.asset.hash, crop: draft.value.ICON },
        CARD: { hash: draft.asset.hash, crop: draft.value.CARD },
      }
    : art;
  const preview: RosterPlayer = { ...p, art: shown };
  const images = visualImages(data.history);
  const nameOf = (hash: string) => {
    const a = assets.get(hash);
    return a === null ? t('visual.missing') : (a?.originalName ?? hash.slice(0, 8));
  };
  const slotLine = (s: ArtSlot) => {
    const a = art[s];
    if (s === 'STAND') {
      // The variants (docs/11 §3): shown in the event screens with T6-02.
      const live = data.history.filter((v) => v.active && v.variant !== '');
      const expr = live.filter((v) => v.slot === 'STAND' && isExpression(v.variant)).length;
      const outfit = live.filter((v) => v.slot !== 'MAIN' && !isExpression(v.variant)).length;
      const base = a ? `✔ ${nameOf(a.hash)}` : t('visual.slot.none');
      return expr + outfit > 0
        ? `${base}（${t('visual.slot.variants', { expr: expr + (a ? 1 : 0), outfit })}）`
        : base;
    }
    if (!a) return t('visual.slot.none');
    if (s === 'MAIN') {
      // The stage picture's outfits and expressions (docs/11 §3.2, T6-07).
      const n = data.history.filter((v) => v.active && v.slot === 'MAIN' && v.variant !== '').length;
      return n > 0 ? `✔ ${nameOf(a.hash)}（${t('visual.slot.mainVariants', { n })}）` : `✔ ${nameOf(a.hash)}`;
    }
    if (art.MAIN && a.hash === art.MAIN.hash && a.crop)
      return t('visual.slot.fromMain');
    return `✔ ${nameOf(a.hash)}`;
  };

  return (
    <div className="visual-tab">
      <div className="visual-top">
        <PlayerCard p={preview} club={club} live={!!draft} />
        <div>
          <h3>{t('visual.slots')}</h3>
          <ul className="ds-rowcards visual-slots" aria-label={t('visual.slots')}>
            {(['MAIN', 'ICON', 'CARD', 'STAND'] as const).map((s) => (
              <li key={s} className="ds-rowcard">
                <span className="ds-chip-static ds-num">{s}</span>
                <span className="ds-rowcard-main">
                  <b>{t(`visual.slot.${s}`)}</b>
                  <span className="visual-slot-line">{slotLine(s)}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="toolbar">
            <label className={`button team-file ${busy ? 'disabled' : ''}`}>
              {t('visual.add')}
              <input
                type="file"
                accept={ACCEPT}
                disabled={busy}
                aria-label={t('visual.add')}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void importFile(f);
                }}
              />
            </label>
            <Button disabled={busy || !art.MAIN} onClick={() => void recrop()}>
              {t('visual.recrop')}
            </Button>
            <Button disabled={busy || Object.keys(art).length === 0} onClick={() => void run(async () => setData(await actions.clear()))}>
              {t('visual.clear')}
            </Button>
            <Button aria-expanded={showHistory} disabled={data.history.length === 0} onClick={() => setShowHistory((x) => !x)}>
              {t('visual.history')}
            </Button>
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
            {t('visual.drop')}
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </div>
      </div>

      <section className="card" aria-label={t('visual.images', { n: images.length })}>
        <h3>{t('visual.images', { n: images.length })}</h3>
        {images.length > 0 && <p className="help">{t('visual.imagesHelp')}</p>}
        <ul className="visual-images">
          {images.map((x, i) => (
            <li key={`${x.slot}:${x.variant}`}>
              <button type="button" aria-label={t('visual.imageOpen', { name: x.label })} onClick={() => setViewing(i)}>
                <ArtImage hash={x.hash} crop={null} width={88} height={117} label="" />
                <span>{x.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {viewing !== null && <ImageViewer items={images} start={viewing} onClose={() => setViewing(null)} />}

      <BulkAdd
        busy={busy}
        now={now}
        run={run}
        onSave={async (slots) => setData(await actions.save(slots))}
      />

      {check && (
        <section className="card" aria-label={t('visual.check')}>
          <h3>{t('visual.check')}</h3>
          <p className="help">{check.name}</p>
          <ul className="plain">
            {check.issues.map((i) => (
              <li key={i.code} className={`issue-${i.level}`}>
                {issueText(i)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {draft && (
        <section className="card" aria-label={t('visual.crop')}>
          <h3>{t('visual.crop')}</h3>
          <div className="crop-layout">
            <CropEditor
              asset={draft.asset}
              value={draft.value}
              onChange={(value) => setDraft({ ...draft, value })}
            />
            <div className="crop-previews" aria-label={t('visual.preview')}>
              <h4>{t('visual.preview')}</h4>
              <p className="help">{t('visual.preview.roster')}</p>
              <div className="preview-row">
                <span>{p.jersey ?? ''}</span>
                <PlayerPicture p={preview} slot="ICON" club={club} size={ROSTER_ICON} live />
                <span>{p.name}</span>
                <span>{p.position}</span>
                <span>{p.ovr}</span>
              </div>
              <p className="help">{t('visual.preview.feed')}</p>
              <div className="preview-row feed">
                <PlayerPicture p={preview} slot="ICON" club={club} size={FEED_ICON} live />
                <span>{t('visual.preview.feedText', { name: p.name })}</span>
              </div>
              <p className="help">{t('visual.preview.scene')}</p>
              <div className="preview-scene">
                <span className="scene-frame">
                  <PlayerPicture p={preview} slot="CARD" club={club} size={SCENE_PX} live />
                </span>
              </div>
            </div>
          </div>
          <div className="toolbar">
            <Button variant="primary" disabled={busy} onClick={() => void save()}>
              {t('visual.save')}
            </Button>
            <Button disabled={busy} onClick={() => setDraft(null)}>
              {t('visual.cancel')}
            </Button>
          </div>
        </section>
      )}

      {showHistory && (
        <section className="card" aria-label={t('visual.history')}>
          <h3>{t('visual.history')}</h3>
          <ul className="ds-rowcards visual-history">
            {data.history.map((v) => (
              <li key={`${v.slot}-${v.variant}-${v.version}`} className="ds-rowcard">
                <ArtImage
                  hash={v.hash}
                  crop={v.crop}
                  focal={v.focal}
                  width={40}
                  height={v.slot === 'CARD' ? 53 : 40}
                  round={v.slot === 'ICON'}
                />
                <span className="ds-rowcard-main">
                  <b>{t('visual.version', { slot: v.slot, version: v.version, turn: v.turnIndex })}</b>
                  <span className="visual-history-name">{nameOf(v.hash)}</span>
                </span>
                {v.active ? (
                  <strong className="ds-chip-static">{t('visual.active')}</strong>
                ) : (
                  <Button variant="secondary" disabled={busy} onClick={() => void run(async () => setData(await actions.restore(v.slot, v.version)))}>
                    {t('visual.restore')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <AppearanceEditor
        appearance={data.profile.appearance}
        memo={data.profile.memo}
        editable={data.editable}
        onSave={(a, memo) => run(async () => setData(await actions.saveAppearance(a, memo)))}
      />
      <PromptHelper
        input={{
          teamStyle: data.settings.teamStyle,
          uniformNote: data.settings.uniformNote,
          teamName: club.name,
          colors: club.colors,
          age: p.age,
          position: p.position,
          jersey: p.jersey,
          appearance: data.profile.appearance,
          memo: data.profile.memo,
          personality: data.profile.personality,
        }}
      />

      <section className="card visual-notes" aria-label={t('visual.notes')}>
        <h3>{t('visual.notes')}</h3>
        <ul>
          {(['adult', 'real', 'terms', 'local'] as const).map((k) => (
            <li key={k}>{t(`visual.note.${k}`)}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
