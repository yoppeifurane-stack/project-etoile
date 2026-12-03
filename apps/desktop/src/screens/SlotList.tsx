/**
 * The save slots (docs/06 §4.17): to load (the slots that hold a save, with delete) or to save
 * (the 10 manual slots, overwrite asked once). Thumbnails come later (docs/06 §4.17).
 * @see docs/06_ui_ux.md §4.17, docs/02_gdd.md §13
 */
import { useCallback, useEffect, useState } from 'react';
import { t } from '../i18n/index.ts';
import { formatTime, formatTurn } from '../i18n/format.ts';
import { manualSlots, type SaveStore, type SlotInfo, type SlotName } from '../save-slots/store.ts';

export function slotLabel(slot: SlotName): string {
  const [kind, n] = slot.split('-') as ['manual' | 'auto', string];
  return t(kind === 'manual' ? 'slots.manual' : 'slots.auto', { n });
}

function describe(s: SlotInfo | undefined): string {
  if (!s) return t('slots.empty');
  if (s.error !== undefined) return t('slots.unreadable', { message: s.error });
  return t('slots.info', {
    team: s.team ?? '',
    year: s.year ?? '',
    turn: formatTurn(s.turnCode ?? ''),
  });
}

export function SlotList({
  store,
  mode,
  onPick,
  onBack,
}: {
  store: SaveStore;
  mode: 'load' | 'save';
  /** Load: open the slot. Save: write into it. Resolves when done (errors are shown here). */
  onPick: (slot: SlotName) => Promise<void>;
  onBack: () => void;
}) {
  const [slots, setSlots] = useState<SlotInfo[] | null>(null);
  const [confirm, setConfirm] = useState<{ slot: SlotName; action: 'delete' | 'overwrite' } | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    store.list().then(setSlots, (e: unknown) => setError(String(e)));
  }, [store]);
  useEffect(refresh, [refresh]);

  const act = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setConfirm(null);
      refresh();
    }
  };

  const bySlot = new Map((slots ?? []).map((s) => [s.slot, s]));
  const rows: SlotName[] = mode === 'save' ? manualSlots() : (slots ?? []).map((s) => s.slot);

  return (
    <section
      className="slots"
      aria-label={t(mode === 'save' ? 'slots.saveHeading' : 'slots.loadHeading')}
    >
      <h2>{t(mode === 'save' ? 'slots.saveHeading' : 'slots.loadHeading')}</h2>
      {slots && rows.length === 0 && <p>{t('slots.none')}</p>}
      <ul className="slot-list">
        {rows.map((slot) => {
          const info = bySlot.get(slot);
          const asking = confirm?.slot === slot ? confirm.action : null;
          const pick = () =>
            mode === 'save' && info && asking !== 'overwrite'
              ? setConfirm({ slot, action: 'overwrite' })
              : act(async () => {
                  await onPick(slot);
                  if (mode === 'save') setMessage(t('slots.saved', { slot: slotLabel(slot) }));
                });
          return (
            <li key={slot} className="slot">
              <button
                type="button"
                className="slot-main"
                onClick={pick}
                disabled={busy || (mode === 'load' && info?.error !== undefined)}
              >
                <span className="slot-name">{slotLabel(slot)}</span>
                <span className="slot-info">{describe(info)}</span>
                {info?.updatedAt && <span className="slot-time">{formatTime(info.updatedAt)}</span>}
              </button>
              {asking === 'overwrite' && (
                <span className="confirm">
                  <button type="button" onClick={pick} disabled={busy}>
                    {t('slots.confirmOverwrite')}
                  </button>
                  <button type="button" onClick={() => setConfirm(null)}>
                    {t('common.cancel')}
                  </button>
                </span>
              )}
              {mode === 'load' &&
                (asking === 'delete' ? (
                  <span className="confirm">
                    <button
                      type="button"
                      onClick={() => act(() => store.remove(slot))}
                      disabled={busy}
                    >
                      {t('slots.confirmDelete')}
                    </button>
                    <button type="button" onClick={() => setConfirm(null)}>
                      {t('common.cancel')}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirm({ slot, action: 'delete' })}
                    disabled={busy}
                  >
                    {t('slots.delete')}
                  </button>
                ))}
            </li>
          );
        })}
      </ul>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{t('error.generic', { message: error })}</p>}
      <button type="button" onClick={onBack}>
        {t('common.back')}
      </button>
    </section>
  );
}
