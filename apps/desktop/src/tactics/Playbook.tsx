/**
 * The playbook (docs/06 §4.5): per side, the formations (offense) or fronts (defense) on the left,
 * their plays with a weight 1–5 and ON/OFF in the middle, and the selected play's diagram with the
 * coach's read (good / bad against, from the play's tags) on the right. The engine's coach draws
 * only from plays that are ON, with these weights (docs/03 §11.2–11.3).
 * @see docs/06_ui_ux.md §4.5
 */
import { Term } from '../help/Term.tsx';
import { Icon } from '../ui/icons/index.ts';
import { Button, Picker } from '../ui/controls.tsx';
import { useMemo, useState } from 'react';
import type { PlaybookEntry } from '@etoile/engine';
import type { PlaybookCall, PlaybookData, PlaybookPlay } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { DefenseDiagram, OffenseDiagram } from './PlayDiagram.tsx';
import { tapProps } from '../ui/feel.ts';

type Side = 'offense' | 'defense';
type Entries = Readonly<Record<string, PlaybookEntry>>;

/** Above this many adopted plays, the scheme's understanding grows more slowly (docs/02 §9.3). */
export const ADOPTED_SOFT_LIMIT = 30;
/** The most plays a side may adopt (docs/02 §9.3). */
export const ADOPTED_MAX: Readonly<Record<Side, number>> = { offense: 40, defense: 20 };

/** The identity presets: which plays they favour (weight 5) or play down (weight 1). */
const PRESETS: Readonly<Record<Side, readonly string[]>> = {
  offense: ['BALANCED', 'PASS', 'RUN'],
  defense: ['STANDARD', 'ZONE', 'MAN', 'BLITZ'],
};
const MAN_COVERAGES = new Set(['C0', 'C1', 'C2M']);

function presetWeight(side: Side, preset: string, p: PlaybookPlay | PlaybookCall): number {
  if (side === 'offense') {
    const q = p as PlaybookPlay;
    if (preset === 'PASS') return q.kind === 'PASS' ? 4 : 2;
    if (preset === 'RUN') return q.kind === 'RUN' ? 4 : 2;
  } else {
    const q = p as PlaybookCall;
    if (preset === 'ZONE') return MAN_COVERAGES.has(q.coverage) ? 2 : 4;
    if (preset === 'MAN') return MAN_COVERAGES.has(q.coverage) ? 4 : 2;
    if (preset === 'BLITZ') return q.blitz ? 5 : 3;
  }
  return p.baseWeight;
}

/** The weight shown for a play: its entry, or its base weight clamped to 1–5. */
const clampW = (w: number) => Math.min(5, Math.max(1, Math.round(w)));
const entryOf = (entries: Entries, p: PlaybookPlay | PlaybookCall): PlaybookEntry =>
  entries[p.id] ?? { enabled: true, weight: clampW(p.baseWeight) };

/**
 * The plays kept by "trim to the limit" (T7-06): the adopted plays with the highest weight (ties
 * by id), at most `max`; on offense the runs and passes keep their share of the adopted plays.
 */
export function trimToMax(
  plays: readonly (PlaybookPlay | PlaybookCall)[],
  entries: Entries,
  max: number,
  offense: boolean,
): Set<string> {
  const on = plays.filter((p) => entryOf(entries, p).enabled);
  const rank = (xs: readonly (PlaybookPlay | PlaybookCall)[]) =>
    [...xs].sort(
      (a, b) => entryOf(entries, b).weight - entryOf(entries, a).weight || (a.id < b.id ? -1 : 1),
    );
  if (!offense) return new Set(rank(on).slice(0, max).map((p) => p.id));
  const runs = on.filter((p) => (p as PlaybookPlay).kind === 'RUN');
  const passes = on.filter((p) => (p as PlaybookPlay).kind !== 'RUN');
  const nRun = Math.min(runs.length, Math.max(1, Math.round((max * runs.length) / on.length)));
  const nPass = Math.min(passes.length, max - nRun);
  return new Set([...rank(runs).slice(0, nRun), ...rank(passes).slice(0, nPass)].map((p) => p.id));
}

/** The coach's read from the tags: good against (vs*), bad against (badVs*). */
function coachRead(tags: readonly string[]) {
  const good = tags.filter((x) => /^vs[A-Z]/.test(x)).map((x) => tk(`tag.${x}`));
  const bad = tags.filter((x) => /^badVs[A-Z]/.test(x)).map((x) => tk(`tag.${x}`));
  const when = tags.filter((x) => !/^(vs|badVs)[A-Z]/.test(x)).map((x) => tk(`tag.${x}`));
  return { good, bad, when };
}

export function Playbook({
  data,
  onSave,
}: {
  data: PlaybookData;
  /** Saves one side; resolves with the saved data. */
  onSave: (side: Side, entries: Entries) => Promise<PlaybookData>;
}) {
  const [saved, setSaved] = useState(data.entries);
  const [entries, setEntries] = useState(data.entries);
  const [side, setSide] = useState<Side>('offense');
  const [group, setGroup] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const plays: readonly (PlaybookPlay | PlaybookCall)[] =
    side === 'offense' ? data.offense : data.defense;
  const groupOf = (p: PlaybookPlay | PlaybookCall) =>
    side === 'offense' ? (p as PlaybookPlay).formation : (p as PlaybookCall).front;
  const groups = useMemo(() => {
    const names = new Map<string, string>(
      (side === 'offense' ? data.formations : data.fronts).map((f) => [f.id, f.nameJa]),
    );
    const ids = [...new Set(plays.map(groupOf))];
    return ids.map((id) => ({
      id,
      nameJa: names.get(id) ?? id,
      n: plays.filter((p) => groupOf(p) === id).length,
    }));
  }, [side, data, plays]);
  const current = group ?? groups[0]?.id ?? null;
  const shown = plays.filter((p) => groupOf(p) === current);
  const mine = entries[side];
  const adopted = plays.filter((p) => entryOf(mine, p).enabled).length;
  const dirty = JSON.stringify(entries[side]) !== JSON.stringify(saved[side]);
  const on = (p: PlaybookPlay | PlaybookCall) => entryOf(mine, p).enabled;
  const noRun = side === 'offense' && !data.offense.some((p) => p.kind === 'RUN' && on(p));
  const noPass = side === 'offense' && !data.offense.some((p) => p.kind === 'PASS' && on(p));
  const overMax = adopted > ADOPTED_MAX[side];
  const sel = plays.find((p) => p.id === selected) ?? shown[0];

  const setEntry = (p: PlaybookPlay | PlaybookCall, e: Partial<PlaybookEntry>) => {
    setMessage(null);
    setEntries((x) => ({ ...x, [side]: { ...x[side], [p.id]: { ...entryOf(x[side], p), ...e } } }));
  };
  const applyPreset = (preset: string) => {
    setMessage(null);
    setEntries((x) => ({
      ...x,
      [side]: Object.fromEntries(
        plays.map((p) => [
          p.id,
          { enabled: entryOf(x[side], p).enabled, weight: clampW(presetWeight(side, preset, p)) },
        ]),
      ),
    }));
  };
  const trim = () => {
    setMessage(null);
    const keep = trimToMax(plays, entries[side], ADOPTED_MAX[side], side === 'offense');
    setEntries((x) => ({
      ...x,
      [side]: Object.fromEntries(
        plays.map((p) => [p.id, { ...entryOf(x[side], p), enabled: keep.has(p.id) }]),
      ),
    }));
  };
  const switchSide = (s: Side) => {
    setSide(s);
    setGroup(null);
    setSelected(null);
  };
  const save = async () => {
    setBusy(true);
    try {
      const d = await onSave(side, entries[side]);
      setSaved(d.entries);
      setEntries((x) => ({ ...x, [side]: d.entries[side] }));
      setMessage(t('playbook.saved'));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const read = sel ? coachRead(sel.aiTags) : null;
  return (
    <section className="playbook" aria-label={t('playbook.heading')}>
      <h2>{t('playbook.heading')}</h2>
      <div className="toolbar">
        <div role="tablist" className="tabs">
          {(['offense', 'defense'] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={side === s}
              {...tapProps({ onClick: () => switchSide(s) })}
            >
              {tk(`depth.tab.${s}`)}
            </button>
          ))}
        </div>
        <span className={overMax ? 'adopted over' : 'adopted'}>
          {t('playbook.adopted', { n: adopted, max: ADOPTED_MAX[side] })}
        </span>
        {/* A preset is a one-off step (it sets the weights), so the picker shows no chosen one. */}
        <Picker
          className="pb-preset"
          label={t('playbook.preset')}
          value=""
          options={PRESETS[side].map((x) => ({ id: x, label: tk(`playbook.preset.${x}`) }))}
          onChange={applyPreset}
        />
        {/* The one main step (T10-09): saving (narrowing to the limit first when over it). */}
        <Button
          variant={overMax ? 'plain' : 'primary'}
          className={overMax ? '' : 'main-action'}
          disabled={busy || !dirty || noRun || noPass || overMax}
          onClick={save}
        >
          <Icon name="save" size={20} /> {t('playbook.save')}
        </Button>
        <Button disabled={busy || !dirty} onClick={() => setEntries((x) => ({ ...x, [side]: saved[side] }))}>
          <Icon name="undo" size={18} /> {t('playbook.revert')}
        </Button>
        {dirty && <span className="help">{t('playbook.dirty')}</span>}
      </div>
      {side === 'offense' && (
        <p className="help">
          {t('playbook.limitNote', { n: ADOPTED_SOFT_LIMIT })}
          {adopted > ADOPTED_SOFT_LIMIT && ` ${t('playbook.overLimit')}`}
        </p>
      )}
      {overMax && (
        <p className="warn" role="alert">
          {t('playbook.overMax', { max: ADOPTED_MAX[side], n: adopted - ADOPTED_MAX[side] })}{' '}
          <Button variant="primary" className="main-action" onClick={trim}>
            <Icon name="check" size={20} /> {t('playbook.trim', { max: ADOPTED_MAX[side] })}
          </Button>
        </p>
      )}
      {(noRun || noPass) && (
        <p className="warn" role="alert">
          {t(noRun ? 'playbook.noRun' : 'playbook.noPass')}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <div className="playbook-layout">
        <ul
          className="pb-groups"
          aria-label={t(side === 'offense' ? 'playbook.formations' : 'playbook.fronts')}
        >
          {groups.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                className={g.id === current ? 'selected' : ''}
                aria-pressed={g.id === current}
                onClick={() => {
                  setGroup(g.id);
                  setSelected(null);
                }}
              >
                <Term>{g.nameJa}</Term> <span className="count">{g.n}</span>
              </button>
            </li>
          ))}
        </ul>
        <ul className="ds-rowcards pb-plays" aria-label={t('playbook.col.name')}>
          {shown.map((p) => {
            const e = entryOf(mine, p);
            const family =
              side === 'offense'
                ? tk(`family.${(p as PlaybookPlay).family}`)
                : (data.coverages[(p as PlaybookCall).coverage] ?? (p as PlaybookCall).coverage) +
                  ((p as PlaybookCall).blitz ? ` ・${t('playbook.blitz')}` : '');
            return (
              <li key={p.id} className={`ds-rowcard pb-play${sel?.id === p.id ? ' selected' : ''}${e.enabled ? '' : ' off'}`}>
                <button type="button" className="pb-play-open ds-rowcard-main" aria-pressed={sel?.id === p.id} onClick={() => setSelected(p.id)}>
                  <span className="pb-play-name">{p.nameJa}</span>
                  <span className="pb-play-meta">
                    <span className="ds-chip-static">{family}</span>
                    <span>
                      {t('playbook.col.season')} —
                    </span>
                  </span>
                </button>
                {/* The adopt switch: the toggle's look, named after the play (the row says which). */}
                <button
                  type="button"
                  role="switch"
                  className="ds-toggle pb-on"
                  aria-checked={e.enabled}
                  aria-label={t('playbook.toggle', { name: p.nameJa })}
                  onClick={() => setEntry(p, { enabled: !e.enabled })}
                >
                  <span className="ds-toggle-label" aria-hidden="true">
                    {t('playbook.col.on')}
                  </span>
                  <span className="ds-toggle-track" aria-hidden="true">
                    <span className="ds-toggle-knob" />
                  </span>
                </button>
                <label className="pb-weight">
                  <span className="pb-weight-label">{t('playbook.col.weight')}</span>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={e.weight}
                    aria-label={t('playbook.weightOf', { name: p.nameJa })}
                    onChange={(x) => setEntry(p, { weight: Number(x.target.value) })}
                  />
                  <b className="weight ds-num">{e.weight}</b>
                </label>
              </li>
            );
          })}
        </ul>
        <aside className="pb-detail">
          {sel && read && (
            <>
              <h3>{sel.nameJa}</h3>
              {side === 'offense' ? (
                <OffenseDiagram play={sel as PlaybookPlay} data={data} />
              ) : (
                <DefenseDiagram call={sel as PlaybookCall} data={data} />
              )}
              <dl>
                {read.when.length > 0 && (
                  <>
                    <dt>{t('playbook.when')}</dt>
                    <dd>{read.when.join('・')}</dd>
                  </>
                )}
                <dt>{t(side === 'offense' ? 'playbook.good' : 'playbook.goodD')}</dt>
                <dd>{read.good.length ? read.good.join('・') : t('playbook.none')}</dd>
                <dt>{t(side === 'offense' ? 'playbook.bad' : 'playbook.badD')}</dt>
                <dd>{read.bad.length ? read.bad.join('・') : t('playbook.none')}</dd>
              </dl>
              <p className="help">{t('playbook.readNote')}</p>
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
