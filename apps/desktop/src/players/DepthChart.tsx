/**
 * The depth chart (docs/06 §4.2, 4.2.1–4.2.2): offense, defense and special teams laid out like
 * the field. A slot holds an ordered list (starter first). Drag a player onto a slot to make him
 * its starter, or pick the slot and reorder its list with the buttons. 「自動」 fills the chart,
 * out-of-position starters get a red frame, and a chart with an empty slot cannot be saved.
 * @see docs/06_ui_ux.md §4.2
 */
import { useMemo, useState, type DragEvent } from 'react';
import { depthIssues, type DepthIssue } from '@etoile/core';
import { SLOT_POSITION, type Slot } from '@etoile/engine';
import type { DepthChart as Chart, DepthData, DepthPlayer } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { shortName } from '../i18n/format.ts';
import { tk } from './parts.tsx';
import { Button, Picker } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/Icon.tsx';
import { tapProps } from '../ui/feel.ts';

type Unit = 'offense' | 'defense' | 'special';

/** Where each slot sits on the diagram: [column, row] in an 8-column grid. */
const LAYOUT: Readonly<Record<Unit, readonly (readonly [Slot, number, number])[]>> = {
  offense: [
    ['X', 1, 1], ['LT', 2, 1], ['LG', 3, 1], ['C', 4, 1], ['RG', 5, 1], ['RT', 6, 1], ['Y', 7, 1], ['Z', 8, 1],
    ['SL', 1, 2], ['QB', 4, 2], ['Y2', 7, 2], ['SR', 8, 2],
    ['S3', 1, 3], ['FB', 4, 3], ['Y3', 7, 3],
    ['RB', 4, 4],
  ],
  defense: [
    ['DE_L', 2, 1], ['DT_L', 3, 1], ['DT_R', 5, 1], ['DE_R', 6, 1],
    ['DL_L', 3, 2], ['NT', 4, 2], ['DL_R', 5, 2],
    ['OLB_L', 1, 3], ['ILB_L', 3, 3], ['MLB', 4, 3], ['ILB_R', 5, 3], ['OLB_R', 7, 3],
    ['CB1', 1, 4], ['CB3', 3, 4], ['CB4', 6, 4], ['CB2', 8, 4],
    ['FS', 3, 5], ['SS', 6, 5],
  ],
  special: [['K', 1, 1], ['P', 3, 1], ['KR', 5, 1], ['PR', 7, 1]],
}; // prettier-ignore

const posOf = (slot: Slot) => SLOT_POSITION[slot] ?? t('depth.returner');

/** The value shown for a player at a slot: OVR at its position, or the returner score. */
const valueAt = (p: DepthPlayer, slot: Slot) => {
  const pos = SLOT_POSITION[slot];
  return pos === null ? p.returner : p.ovrAt[pos];
};
/** How the automatic chart ranks a player at a slot. */
const scoreAt = (p: DepthPlayer, slot: Slot) => {
  const pos = SLOT_POSITION[slot];
  return pos === null ? p.returner : p.scoreAt[pos];
};
const fitAt = (p: DepthPlayer, slot: Slot) => {
  const pos = SLOT_POSITION[slot];
  return pos === null ? 100 : (p.fit[pos] ?? 0);
};

export function DepthChart({
  data,
  onAuto,
  onSave,
}: {
  data: DepthData;
  /** Asks for the automatic chart. */
  onAuto: () => Promise<Chart>;
  /** Saves; resolves with the saved data. */
  onSave: (chart: Chart) => Promise<DepthData>;
}) {
  const [saved, setSaved] = useState<Chart>(data.depth);
  const [chart, setChart] = useState<Chart>(data.depth);
  // The checks fold to their count; an empty slot (an error) opens them (rule ⑤, T21-08).
  const [issuesChoice, setIssuesOpen] = useState<boolean | null>(null);
  const [unit, setUnit] = useState<Unit>('offense');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const byId = useMemo(() => new Map(data.players.map((p) => [p.id, p])), [data.players]);
  const issues = useMemo(() => depthIssues(data, chart), [data, chart]);
  const issuesOpen = issuesChoice ?? issues.some((i) => i.kind === 'EMPTY' || i.kind === 'UNKNOWN_PLAYER');
  const dirty = JSON.stringify(chart) !== JSON.stringify(saved);
  const blocking = issues.some((i) => i.kind === 'EMPTY' || i.kind === 'UNKNOWN_PLAYER');

  const setList = (s: Slot, ids: readonly string[]) => {
    setMessage(null);
    setChart((c) => ({ ...c, [s]: ids }));
  };
  const makeStarter = (s: Slot, id: string) =>
    setList(s, [id, ...(chart[s] ?? []).filter((x) => x !== id)]);

  const name = (id: string) => {
    const p = byId.get(id);
    return p ? `${p.jersey !== undefined ? `#${p.jersey} ` : ''}${p.name}` : id;
  };
  /** A player in a slot's list: name, position, value, and the fit when below 100. */
  const entry = (p: DepthPlayer, s: Slot) => {
    const fit = fitAt(p, s);
    const base = t('depth.entry', { name: name(p.id), pos: p.position, value: valueAt(p, s) });
    return fit < 100 ? `${base}・${t('depth.fitWarn', { fit })}` : base;
  };
  const issueText = (i: DepthIssue) => {
    switch (i.kind) {
      case 'EMPTY':
        return t('issue.EMPTY', { slot: i.slot });
      case 'UNKNOWN_PLAYER':
        return t('issue.UNKNOWN_PLAYER', { slot: i.slot });
      case 'DOUBLE_START':
        return t('issue.DOUBLE_START', { player: name(i.player), slots: i.slots.join('・') });
      case 'LOW_FIT':
        return t('issue.LOW_FIT', { slot: i.slot, player: name(i.player), fit: i.fit });
    }
  };

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const drop = (s: Slot) => (e: DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain');
    if (byId.has(id)) makeStarter(s, id);
  };
  const drag = (id: string) => (e: DragEvent) => e.dataTransfer.setData('text/plain', id);

  const list = slot ? (chart[slot] ?? []) : [];
  const candidates = slot
    ? [...data.players]
        .filter((p) => !list.includes(p.id))
        .sort((a, b) => scoreAt(b, slot) - scoreAt(a, slot) || (a.id < b.id ? -1 : 1))
    : [];

  return (
    <section className="depth" aria-label={t('depth.heading')}>
      <h2>{t('depth.heading')}</h2>
      <div className="toolbar">
        <div role="tablist" className="tabs">
          {(['offense', 'defense', 'special'] as const).map((u) => (
            <button
              key={u}
              type="button"
              role="tab"
              aria-selected={unit === u}
              {...tapProps({
                onClick: () => {
                  setUnit(u);
                  setSlot(null);
                },
              })}
            >
              {tk(`depth.tab.${u}`)}
            </button>
          ))}
        </div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              setChart(await onAuto());
              setMessage(null);
            })
          }
        >
          {t('depth.auto')}
        </Button>
        <Button
          variant="primary"
          disabled={busy || !dirty || blocking}
          title={blocking ? t('depth.cannotSave') : undefined}
          onClick={() =>
            run(async () => {
              const d = await onSave(chart);
              setSaved(d.depth);
              setChart(d.depth);
              setMessage(t('depth.saved'));
            })
          }
        >
          {t('depth.save')}
        </Button>
        <Button disabled={busy || !dirty} onClick={() => setChart(saved)}>
          {t('depth.revert')}
        </Button>
        {dirty && <span className="help">{t('depth.dirty')}</span>}
      </div>
      {message && <p role="status">{message}</p>}
      <div className="depth-layout">
        <div className={`field field-${unit} fit-width`}>
          {LAYOUT[unit].map(([s, col, row]) => {
            const first = (chart[s] ?? []).find((id) => byId.has(id));
            const p = first !== undefined ? byId.get(first) : undefined;
            const low = p !== undefined && fitAt(p, s) < 100;
            return (
              <button
                key={s}
                type="button"
                className={`slot-card${slot === s ? ' selected' : ''}${!p ? ' empty' : ''}${low ? ' low-fit' : ''}`}
                style={{ gridColumn: col, gridRow: row }}
                onClick={() => setSlot(s)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={drop(s)}
                aria-label={`${s} ${p ? p.name : t('depth.empty')}`}
              >
                <span className="slot-code">{s}</span>
                {/* The number and the name apart (T11-02): a portrait screen shows the number big, the name cut short. */}
                <span className="slot-player">
                  {p ? (
                    <>
                      {p.jersey !== undefined && <span className="slot-num">#{p.jersey}</span>} <span className="slot-name">{shortName(p.name)}</span>
                    </>
                  ) : (
                    t('depth.empty')
                  )}
                </span>
                {p && (
                  <span className="slot-value">
                    {valueAt(p, s)}
                    {low && ` ・${t('depth.fitWarn', { fit: fitAt(p, s) })}`}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <aside className="depth-panel">
          {slot ? (
            <>
              <h3>{t('depth.slotPanel', { slot, pos: posOf(slot) })}</h3>
              <ol className="depth-list ds-rowcards">
                {list.map((id, k) => {
                  const p = byId.get(id);
                  const low = p !== undefined && fitAt(p, slot) < 100;
                  return (
                    <li key={id} draggable onDragStart={drag(id)} className={`ds-rowcard${low ? ' low-fit' : ''}`}>
                      <span className="ds-rowcard-main depth-entry">{p ? entry(p, slot) : id}</span>
                      <span className="row-actions">
                        <button
                          type="button"
                          aria-label={`${name(id)} ${t('depth.up')}`}
                          disabled={k === 0}
                          onClick={() => {
                            const x = [...list];
                            [x[k - 1], x[k]] = [x[k]!, x[k - 1]!];
                            setList(slot, x);
                          }}
                        >
                          <Icon name="chevronLeft" size={20} className="depth-up" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${name(id)} ${t('depth.down')}`}
                          disabled={k === list.length - 1}
                          onClick={() => {
                            const x = [...list];
                            [x[k + 1], x[k]] = [x[k]!, x[k + 1]!];
                            setList(slot, x);
                          }}
                        >
                          <Icon name="chevronRight" size={20} className="depth-down" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${name(id)} ${t('depth.remove')}`}
                          onClick={() =>
                            setList(
                              slot,
                              list.filter((x) => x !== id),
                            )
                          }
                        >
                          <Icon name="plus" size={20} className="depth-remove" />
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ol>
              {/* Adding is a step (the picker shows no chosen one): the player goes to the end of the list. */}
              <Picker
                className="depth-add"
                label={t('depth.add')}
                value=""
                options={candidates.map((p) => ({ id: p.id, label: entry(p, slot) }))}
                onChange={(id) => setList(slot, [...list, id])}
              />
              <ul className="bench">
                {candidates.slice(0, 12).map((p) => (
                  <li key={p.id} draggable onDragStart={drag(p.id)}>
                    <button
                      type="button"
                      onClick={() => makeStarter(slot, p.id)}
                      title={t('depth.makeStarter')}
                    >
                      {entry(p, slot)}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="help">{t('depth.pickSlot')}</p>
          )}
          {issues.length === 0 ? (
            <>
              <h3>{t('depth.issues')}</h3>
              <p className="help">{t('depth.noIssues')}</p>
            </>
          ) : (
            <h3>
              <button type="button" className="mg-group-head" aria-expanded={issuesOpen} {...tapProps({ onClick: () => setIssuesOpen(!issuesOpen) })}>
                <span>{t('depth.issues')}</span>
                <span className="ds-num">{t('depth.issueCount', { n: issues.length })}</span>
              </button>
            </h3>
          )}
          {issues.length > 0 && issuesOpen && (
            <ul className="issues">
              {issues.map((i, k) => (
                <li
                  key={k}
                  className={i.kind === 'EMPTY' || i.kind === 'UNKNOWN_PLAYER' ? 'error' : 'warn'}
                >
                  {issueText(i)}
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </section>
  );
}
