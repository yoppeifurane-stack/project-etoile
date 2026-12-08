/**
 * The 「素材」 screen (AS-13b, docs/12 §10.3, docs/06 §4.20): the user's own backgrounds, music,
 * jingles and effect videos, taken in without file names (on iPhone from Photos or Files) and used
 * before the app's own for their key. Backgrounds as a grid of places by time of day (a page per
 * kind of place, the weather switched above), each cell opening its pictures; sounds and videos by
 * row. (The copy-a-prompt button went in T16-02.)
 * @see docs/12_assets.md §10.3
 */
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { AssetKind, UserAssetRow, UserKind } from '@etoile/assets';
import { t, type MessageKey } from '../i18n/index.ts';
import { useArt, type ArtLibrary } from '../art/library.ts';
import { ImageViewer, type ViewerItem } from '../art/ImageViewer.tsx';
import { readBytes } from '../players/VisualTab.tsx';
import { Button, Picker, Segmented } from '../ui/controls.tsx';
import { Tabs } from '../ui/Tabs.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { director } from './director.ts';
import { refreshUserAssets } from './userAssets.ts';
import { usePlayableUrl } from './FxPlayer.tsx';
import { firstFrame, mediaSeconds } from './mediaProbe.ts';
import { StudyVoiceTab } from './StudyVoices.tsx';
import { SceneCharactersContext } from '../album/ScenePhotos.tsx';
import { bgKey, keyState, PLACE_GROUPS, readBulk, requiredCount, rowKeys, WEATHERS, type KeyState, type PlaceGroup, type Weather } from './assetLibrary.ts';

const ACCEPT: Readonly<Record<AssetKind, { photos: string; files: string }>> = {
  bg: { photos: 'image/*', files: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp' },
  bgm: { photos: 'audio/*', files: '.mp3,.m4a,.wav,audio/mpeg,audio/mp4,audio/wav' },
  jingle: { photos: 'audio/*', files: '.mp3,.m4a,.wav,audio/mpeg,audio/mp4,audio/wav' },
  fx: { photos: 'video/*', files: '.mp4,.mov,video/mp4,video/quicktime' },
};
const TIMES = ['day', 'evening', 'night'] as const;

const now = () => new Date().toISOString();

/** Imports files under one key (numbered on), with a sound's length and a video's first frame. */
export async function importFiles(lib: ArtLibrary, kind: UserKind, key: string, files: readonly File[], number?: number): Promise<{ added: number; failed: string[] }> {
  let added = 0;
  const failed: string[] = [];
  for (const f of files) {
    try {
      const bytes = await readBytes(f);
      const frame = kind === 'fx' ? await firstFrame(f) : undefined;
      const seconds = kind === 'fx' ? frame?.seconds : kind === 'bg' ? undefined : await mediaSeconds(f);
      const row = await lib.assetImport(kind, key, bytes, { now: now(), ...(number !== undefined ? { number } : {}), ...(seconds !== undefined ? { seconds } : {}) });
      if (frame) await lib.assetPoster(row.hash, frame.png).catch(() => undefined);
      added++;
    } catch (e) {
      failed.push(t('assetLib.failed', { name: f.name, reason: String(e instanceof Error ? e.message : e) }));
    }
  }
  return { added, failed };
}

/** A file chooser button (several at once; on iPhone, Photos or Files). */
export function AddButton({ label, accept, onFiles, primary, className = '' }: { label: string; accept: string; onFiles: (files: File[]) => void; primary?: boolean; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant={primary ? 'primary' : 'secondary'} className={className} onClick={() => input.current?.click()}>
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple
        hidden
        aria-label={label}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}

function StateMark({ state }: { state: KeyState }) {
  return <span className={`asset-mark asset-mark-${state}`}>{t(`assetLib.state.${state}` as MessageKey)}</span>;
}

/** The name of a key as the screen shows it. */
function keyLabel(kind: AssetKind, key: string): string {
  const v = director.provider.vocabulary;
  if (kind === 'bg') {
    const loc = [...v.bg.locations].sort((a, b) => b.length - a.length).find((l) => key.startsWith(`${l}_`)) ?? key;
    const [time, weather] = key.slice(loc.length + 1).split('_');
    return [t(`stage.place.${loc}` as MessageKey), t(`assetLib.time.${time}` as MessageKey), weather ? t(`assetLib.weather.${weather}` as MessageKey) : ''].filter(Boolean).join('・');
  }
  if (kind === 'bgm') {
    const scene = [...v.bgm.scenes].sort((a, b) => b.length - a.length).find((s) => key === s || key.startsWith(`${s}_`)) ?? key;
    const mood = key.slice(scene.length + 1);
    return [t(`assetLib.scene.${scene}` as MessageKey), mood ? t(`assetLib.mood.${mood}` as MessageKey) : ''].filter(Boolean).join('・');
  }
  return t(`assetLib.event.${key}` as MessageKey);
}

/** One key's screen: its files (imported and the app's), adding, taking off, the prompt. */
function KeySheet({ kind, assetKey, rows, onClose, onChanged }: { kind: AssetKind; assetKey: string; rows: readonly UserAssetRow[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const lib = useArt();
  const p = director.provider;
  const [note, setNote] = useState<string | null>(null);
  const [view, setView] = useState<number | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const mine = rows.filter((r) => r.kind === kind && r.key === assetKey).sort((a, b) => a.number - b.number);
  const app = (p.standard[kind][assetKey] ?? []).filter((e) => e.source !== 'user');
  useEffect(() => () => audio.current?.pause(), []);
  const items: { id: string; label: string; url: string; thumb: string; mine?: UserAssetRow }[] = [
    ...mine.map((r) => ({ id: `u${r.number}`, label: t('assetLib.mine', { n: r.number }), url: lib.assetUrl(r.hash, 'asset'), thumb: lib.assetUrl(r.hash, kind === 'fx' ? 'asset-poster' : 'asset-thumb'), mine: r })),
    ...app.map((e, i) => ({ id: `a${i}`, label: t('assetLib.app', { n: i + 1 }), url: p.url(e.file), thumb: e.thumb ? p.url(e.thumb) : e.poster ? p.url(e.poster) : '' })),
  ];
  const take = async (files: File[]) => {
    setNote(t('assetLib.adding'));
    const r = await importFiles(lib, kind, assetKey, files);
    await onChanged();
    setNote([t('assetLib.added', { n: r.added }), ...r.failed].join(' '));
  };
  const remove = async (r: UserAssetRow) => {
    await lib.assetRemove(kind, assetKey, r.number);
    await onChanged();
    setNote(t('assetLib.removed'));
  };
  const reset = async () => {
    await lib.assetClear(kind, assetKey);
    await onChanged();
    setNote(t('assetLib.resetDone'));
  };
  const play = (id: string, url: string) => {
    audio.current?.pause();
    if (playing === id) return setPlaying(null);
    const a = new Audio(url);
    audio.current = a;
    a.onended = () => setPlaying(null);
    void a.play().catch(() => setPlaying(null));
    setPlaying(id);
  };
  const viewer: ViewerItem[] = items.map((x) => ({ hash: x.id, label: x.label, url: x.url }));
  const empty = items.length === 0;
  return (
    <Sheet
      title={keyLabel(kind, assetKey)}
      onClose={onClose}
      className="asset-key-sheet"
      footer={<Button onClick={onClose}>{t('assetLib.close')}</Button>}
    >
      {view !== null && kind === 'bg' && <ImageViewer items={viewer} start={view} onClose={() => setView(null)} />}
      <p className="asset-key-name">
        <code>{assetKey}</code> <StateMark state={keyState(p.manifest, kind, assetKey)} />
      </p>
      {empty ? (
        <p className="muted">{t(kind === 'bg' ? 'assetLib.emptyBg' : 'assetLib.empty')}</p>
      ) : (
        <ul className={kind === 'bg' ? 'asset-pics' : 'ds-rowcards asset-files'}>
          {items.map((x, i) =>
            kind === 'bg' ? (
              <li key={x.id} className={x.mine ? 'mine' : 'app'}>
                <button type="button" className="asset-pic" onClick={() => setView(i)} aria-label={t('assetLib.view', { label: x.label })}>
                  {x.thumb && <img src={x.thumb} alt="" draggable={false} />}
                  <span>{x.label}</span>
                </button>
                {x.mine && (
                  <Button variant="secondary" className="asset-remove" onClick={() => void remove(x.mine!)}>
                    {t('assetLib.remove')}
                  </Button>
                )}
              </li>
            ) : (
              <li key={x.id} className={`ds-rowcard ${x.mine ? 'mine' : 'app'}`}>
                <span className="asset-file-label">
                  {x.label}
                  {x.mine?.seconds ? <small> {t('assetLib.seconds', { s: x.mine.seconds.toFixed(1) })}</small> : null}
                </span>
                {kind === 'fx' ? (
                  <FxPreview url={x.url} poster={x.thumb} label={x.label} />
                ) : (
                  <Button variant="secondary" className="asset-play" onClick={() => play(x.id, x.url)}>
                    {playing === x.id ? t('assetLib.stop') : t('assetLib.play')}
                  </Button>
                )}
                {x.mine && (
                  <Button variant="secondary" className="asset-remove" onClick={() => void remove(x.mine!)}>
                    {t('assetLib.remove')}
                  </Button>
                )}
              </li>
            ),
          )}
        </ul>
      )}
      <div className="asset-key-actions">
        <AddButton primary label={t(kind === 'bg' ? 'assetLib.fromPhotos' : 'assetLib.fromLibrary')} accept={ACCEPT[kind].photos} onFiles={(f) => void take(f)} />
        <AddButton label={t('assetLib.fromFiles')} accept={ACCEPT[kind].files} onFiles={(f) => void take(f)} />
        {mine.length > 0 && (
          <Button variant="secondary" className="asset-reset" onClick={() => void reset()}>
            {t('assetLib.reset')}
          </Button>
        )}
      </div>
      {note && (
        <p className="note" role="status">
          {note}
        </p>
      )}
    </Sheet>
  );
}

function FxPreview({ url, poster, label }: { url: string; poster: string; label: string }) {
  const [on, setOn] = useState(false);
  const src = usePlayableUrl(on ? url : undefined);
  return on ? (
    <video className="asset-video" src={src} poster={poster || undefined} autoPlay muted playsInline controls aria-label={label} onEnded={() => setOn(false)} />
  ) : (
    <Button variant="secondary" className="asset-play" onClick={() => setOn(true)}>
      {t('assetLib.watch')}
    </Button>
  );
}

/** The table of a bulk add's pictures whose names are not of the rules: the place, time and weather first. */
function BulkTable({ files, onDone, onClose }: { files: readonly File[]; onDone: (n: number, failed: string[]) => void; onClose: () => void }) {
  const lib = useArt();
  const v = director.provider.vocabulary;
  const [choice, setChoice] = useState(() => files.map(() => ({ place: 'office', time: 'day' as string, weather: 'clear' as string })));
  const [busy, setBusy] = useState(false);
  const urls = useRef<string[]>([]);
  if (urls.current.length !== files.length) urls.current = files.map((f) => (typeof URL.createObjectURL === 'function' ? URL.createObjectURL(f) : ''));
  useEffect(() => () => urls.current.forEach((u) => u && URL.revokeObjectURL(u)), []);
  const set = (i: number, k: 'place' | 'time' | 'weather', val: string) => setChoice((c) => c.map((x, j) => (j === i ? { ...x, [k]: val } : x)));
  const go = async () => {
    setBusy(true);
    let n = 0;
    const failed: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const c = choice[i]!;
      const r = await importFiles(lib, 'bg', bgKey(c.place, c.time, c.weather), [files[i]!]);
      n += r.added;
      failed.push(...r.failed);
    }
    onDone(n, failed);
  };
  return (
    <Sheet
      title={t('assetLib.bulkTable')}
      onClose={onClose}
      className="asset-bulk-sheet"
      footer={
        <Button variant="primary" disabled={busy} onClick={() => void go()}>
          {t('assetLib.bulkAdd', { n: files.length })}
        </Button>
      }
    >
      <p className="muted">{t('assetLib.bulkHelp')}</p>
      <ul className="ds-rowcards asset-bulk">
        {files.map((f, i) => (
          <li key={`${f.name}-${i}`} className="ds-rowcard">
            {urls.current[i] && <img src={urls.current[i]} alt="" className="asset-bulk-thumb" />}
            <span className="asset-bulk-name">{f.name}</span>
            <Picker label={t('assetLib.place')} value={choice[i]!.place} options={v.bg.locations.map((l) => ({ id: l, label: t(`stage.place.${l}` as MessageKey) }))} onChange={(x) => set(i, 'place', x)} />
            <Segmented label={t('assetLib.timeLabel')} value={choice[i]!.time} options={TIMES.map((x) => ({ id: x, label: t(`assetLib.time.${x}` as MessageKey) }))} onChange={(x) => set(i, 'time', x)} />
            <Segmented label={t('assetLib.weatherLabel')} value={choice[i]!.weather} options={WEATHERS.map((x) => ({ id: x, label: t(`assetLib.weather.${x}` as MessageKey) }))} onChange={(x) => set(i, 'weather', x)} />
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** The backgrounds' tab: a page per kind of place, rows of places, columns of times of day. */
function BackgroundTab({ rows, open, onBulk }: { rows: readonly UserAssetRow[]; open: (key: string) => void; onBulk: (files: File[]) => void }) {
  const lib = useArt();
  const p = director.provider;
  const [group, setGroup] = useState<PlaceGroup>('daily');
  const [weather, setWeather] = useState<Weather>('clear');
  const places = PLACE_GROUPS.find((g) => g.id === group)!.places;
  const thumbOf = (key: string): string | undefined => {
    const mine = rows.filter((r) => r.kind === 'bg' && r.key === key).sort((a, b) => a.number - b.number)[0];
    if (mine) return lib.assetUrl(mine.hash, 'asset-thumb');
    const e = p.standard.bg[key]?.[0];
    return e ? p.url(e.thumb ?? e.file) : undefined;
  };
  return (
    <div className="asset-bg">
      <div className="asset-bg-head">
        <Picker label={t('assetLib.group')} className="asset-group" value={group} options={PLACE_GROUPS.map((g) => ({ id: g.id, label: t(`assetLib.group.${g.id}` as MessageKey) }))} onChange={setGroup} />
        <AddButton label={t('assetLib.bulk')} className="asset-bulk-open" accept={ACCEPT.bg.files} onFiles={onBulk} />
      </div>
      <Segmented label={t('assetLib.weatherLabel')} className="asset-weather" value={weather} options={WEATHERS.map((x) => ({ id: x, label: t(`assetLib.weather.${x}` as MessageKey) }))} onChange={setWeather} />
      <table className="asset-grid">
        <thead>
          <tr>
            <th scope="col">{t('assetLib.place')}</th>
            {TIMES.map((x) => (
              <th key={x} scope="col">
                {t(`assetLib.time.${x}` as MessageKey)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {places.map((place) => (
            <tr key={place}>
              <th scope="row">{t(`stage.place.${place}` as MessageKey)}</th>
              {TIMES.map((time) => {
                const key = bgKey(place, time, weather);
                const state = keyState(p.manifest, 'bg', key);
                const thumb = state === 'none' ? undefined : thumbOf(key);
                return (
                  <td key={time}>
                    <button type="button" className={`asset-cell asset-cell-${state}`} onClick={() => open(key)} aria-label={`${keyLabel('bg', key)}：${t(`assetLib.state.${state}` as MessageKey)}`}>
                      {thumb && <img src={thumb} alt="" draggable={false} loading="lazy" />}
                      <StateMark state={state} />
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A sound or video tab: a row a key, opening its screen. */
function RowsTab({ kind, open }: { kind: Exclude<AssetKind, 'bg'>; open: (key: string) => void }) {
  const p = director.provider;
  const keys = rowKeys(kind, p.vocabulary, p.scenes);
  return (
    <ul className="ds-rowcards asset-rows">
      {keys.map((key) => {
        const state = keyState(p.manifest, kind, key);
        const n = p.manifest[kind][key]?.length ?? 0;
        return (
          <li key={key}>
            <button type="button" className={`ds-rowcard asset-row-button asset-row-${state}`} onClick={() => open(key)}>
              <span className="asset-row-name">{keyLabel(kind, key)}</span>
              <StateMark state={state} />
              {n > 0 && <span className="asset-row-n">{t('assetLib.files', { n })}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** The 「素材」 screen of the settings. @see docs/12_assets.md §10.3 */
export function AssetsScreen({ onBack, onStatus }: { onBack: () => void; onStatus: () => void }) {
  // The mains, for the study voices (T17-06); none outside a game (the tab is not shown).
  const characters = useContext(SceneCharactersContext);
  const lib = useArt();
  const p = director.provider;
  const [kind, setKind] = useState<AssetKind | 'voice'>('bg');
  const [rows, setRows] = useState<readonly UserAssetRow[]>(p.user);
  const [open, setOpen] = useState<string | null>(null);
  const [bulk, setBulk] = useState<File[] | null>(null);
  const [note, setNote] = useState<ReactNode>(null);
  const reload = useCallback(async () => {
    await refreshUserAssets(lib);
    setRows(director.provider.user);
  }, [lib]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const count = requiredCount(p.manifest, p.vocabulary, p.scenes);
  const onBulk = async (files: File[]) => {
    const items = readBulk('bg', files, p.vocabulary);
    let n = 0;
    const failed: string[] = [];
    for (const it of items) {
      if (!it.named) continue;
      const r = await importFiles(lib, 'bg', it.key, [it.file], it.number);
      n += r.added;
      failed.push(...r.failed);
    }
    await reload();
    const rest = items.filter((x) => !x.named).map((x) => x.file);
    setNote([t('assetLib.added', { n }), ...failed].join(' '));
    if (rest.length > 0) setBulk(rest);
  };
  return (
    <section className="asset-lib" aria-label={t('assetLib.heading')}>
      <div className="asset-lib-head">
        <h2>{t('assetLib.heading')}</h2>
        <p className="asset-lib-count">
          {t('assetLib.required')} <b className="big-num">{count.have}</b> / {count.total}
        </p>
      </div>
      <Tabs
        label={t('assetLib.kinds')}
        value={kind}
        onChange={setKind}
        tabs={([...(['bg', 'bgm', 'jingle', 'fx'] as const), ...(characters?.length ? (['voice'] as const) : [])] as const).map((k) => ({ id: k, label: t(`assetLib.kind.${k}` as MessageKey) }))}
      />
      {note && (
        <p className="note" role="status">
          {note}
        </p>
      )}
      {kind === 'voice' ? (
        <StudyVoiceTab characters={characters ?? []} rows={rows} onChanged={reload} />
      ) : kind === 'bg' ? (
        <BackgroundTab rows={rows} open={setOpen} onBulk={(f) => void onBulk(f)} />
      ) : (
        <RowsTab kind={kind} open={setOpen} />
      )}
      <p className="hint">{t(kind === 'voice' ? 'studyVoice.help' : 'assetLib.help')}</p>
      <div className="actions asset-lib-actions">
        <Button onClick={onBack}>{t('assets.back')}</Button>
        <Button variant="secondary" onClick={onStatus}>
          {t('assets.heading')}
        </Button>
      </div>
      {open && kind !== 'voice' && <KeySheet kind={kind} assetKey={open} rows={rows} onClose={() => setOpen(null)} onChanged={reload} />}
      {bulk && (
        <BulkTable
          files={bulk}
          onClose={() => setBulk(null)}
          onDone={(n, failed) => {
            setBulk(null);
            void reload();
            setNote([t('assetLib.added', { n }), ...failed].join(' '));
          }}
        />
      )}
    </section>
  );
}
