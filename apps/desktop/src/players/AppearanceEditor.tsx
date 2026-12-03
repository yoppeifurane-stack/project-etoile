/**
 * The appearance profile (docs/11 §5.1; T3-13): shown as one line, edited with lists. The
 * generated portrait and the prompt follow it. The age and the build come from the player data
 * (the build can still be changed here to match a picture).
 * @see docs/11_art_pipeline.md §5.1
 */
import { useState } from 'react';
import {
  EYE_COLORS,
  FEATURES,
  HAIR_COLORS,
  HAIR_STYLES,
  LENGTH_OF,
  type Appearance,
  type Build,
} from '@etoile/core';
import { t } from '../i18n/index.ts';
import { tk } from './parts.tsx';

const BUILDS: readonly Build[] = ['SLIM', 'ATHLETIC', 'STRONG', 'HEAVY'];

/** The profile as one line (docs/11 §9.1). */
export function appearanceLine(a: Appearance, memo: string): string {
  return [
    tk(`look.hairColor.${a.hairColor}`),
    tk(`look.hairStyle.${a.hairStyle}`),
    tk(`look.length.${a.hairLength}`),
    t('look.eyeOf', { eye: tk(`look.eye.${a.eyeColor}`) }),
    t('look.skinOf', { n: a.skinTone }),
    tk(`look.build.${a.build}`),
    ...a.features.map((f) => tk(`look.feature.${f}`)),
    ...(memo ? [memo] : []),
  ].join('／');
}

export function AppearanceEditor({
  appearance,
  memo,
  editable,
  onSave,
}: {
  appearance: Appearance;
  memo: string;
  editable: boolean;
  onSave: (a: Appearance, memo: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<{ a: Appearance; memo: string } | null>(null);
  if (!draft)
    return (
      <section className="card" aria-label={t('look.heading')}>
        <h3>{t('look.heading')}</h3>
        <p>
          {appearanceLine(appearance, memo)}{' '}
          {editable && (
            <button type="button" onClick={() => setDraft({ a: appearance, memo })}>
              {t('look.edit')}
            </button>
          )}
        </p>
      </section>
    );
  const a = draft.a;
  const set = (patch: Partial<Appearance>) => setDraft({ ...draft, a: { ...a, ...patch } });
  const pick = <T extends string>(
    label: string,
    value: T,
    values: readonly T[],
    prefix: string,
    on: (v: T) => void,
  ) => (
    <label>
      {label}
      <select value={value} onChange={(e) => on(e.target.value as T)}>
        {values.map((v) => (
          <option key={v} value={v}>
            {tk(`${prefix}.${v}`)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="card appearance-editor" aria-label={t('look.heading')}>
      <h3>{t('look.heading')}</h3>
      <div className="prompt-options">
        {pick(t('look.hairColor'), a.hairColor, HAIR_COLORS, 'look.hairColor', (v) =>
          set({ hairColor: v }),
        )}
        {pick(t('look.hairStyle'), a.hairStyle, HAIR_STYLES, 'look.hairStyle', (v) =>
          set({ hairStyle: v, hairLength: LENGTH_OF[v] }),
        )}
        {pick(t('look.eye'), a.eyeColor, EYE_COLORS, 'look.eye', (v) => set({ eyeColor: v }))}
        {pick(t('look.build'), a.build, BUILDS, 'look.build', (v) => set({ build: v }))}
        <label>
          {t('look.skinOf', { n: a.skinTone })}
          <input
            type="range"
            min={1}
            max={10}
            value={a.skinTone}
            onChange={(e) => set({ skinTone: Number(e.target.value) })}
          />
        </label>
      </div>
      <fieldset className="features">
        <legend>{t('look.features')}</legend>
        {FEATURES.map((f) => (
          <label key={f}>
            <input
              type="checkbox"
              checked={a.features.includes(f)}
              onChange={(e) =>
                set({
                  features: e.target.checked
                    ? FEATURES.filter((x) => x === f || a.features.includes(x))
                    : a.features.filter((x) => x !== f),
                })
              }
            />
            {tk(`look.feature.${f}`)}
          </label>
        ))}
      </fieldset>
      <label className="memo">
        {t('look.memo')}
        <input
          value={draft.memo}
          maxLength={500}
          onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
        />
      </label>
      <div className="toolbar">
        <button
          type="button"
          onClick={async () => {
            await onSave(draft.a, draft.memo);
            setDraft(null);
          }}
        >
          {t('look.save')}
        </button>
        <button type="button" onClick={() => setDraft(null)}>
          {t('visual.cancel')}
        </button>
      </div>
    </section>
  );
}
