/**
 * The accessibility block of the settings (docs/06 §7, T7-05): text size, UI zoom, less motion.
 * @see docs/06_ui_ux.md §7
 */
import { useState } from 'react';
import { t } from '../i18n/index.ts';
import {
  applyPrefs,
  loadPrefs,
  TEXT_SIZES,
  ZOOMS,
  type A11yPrefs,
  type TextSize,
} from './prefs.ts';

export function AccessibilitySettings() {
  const [p, setP] = useState<A11yPrefs>(loadPrefs);
  const set = (x: Partial<A11yPrefs>) => {
    const next = { ...p, ...x };
    setP(next);
    applyPrefs(next);
  };
  return (
    <fieldset className="a11y-settings">
      <legend>{t('a11y.heading')}</legend>
      <label className="choice">
        <span>{t('a11y.text')}</span>
        <select value={p.text} onChange={(e) => set({ text: e.target.value as TextSize })}>
          {TEXT_SIZES.map((s) => (
            <option key={s} value={s}>
              {t(`a11y.text.${s}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="choice">
        <span>{t('a11y.zoom')}</span>
        <select value={p.zoom} onChange={(e) => set({ zoom: Number(e.target.value) })}>
          {ZOOMS.map((z) => (
            <option key={z} value={z}>
              {t('a11y.zoomValue', { n: z })}
            </option>
          ))}
        </select>
      </label>
      <label className="choice">
        <input
          type="checkbox"
          checked={p.reduceMotion}
          onChange={(e) => set({ reduceMotion: e.target.checked })}
        />
        <span>{t('a11y.motion')}</span>
      </label>
      <label className="choice">
        <input type="checkbox" checked={p.stageEnter} onChange={(e) => set({ stageEnter: e.target.checked })} />
        <span>{t('a11y.stageEnter')}</span>
      </label>
      <p className="help">{t('a11y.note')}</p>
    </fieldset>
  );
}
