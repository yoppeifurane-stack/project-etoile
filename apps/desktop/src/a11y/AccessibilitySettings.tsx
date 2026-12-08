/**
 * The accessibility block of the settings (docs/06 §7, T7-05): text size, UI zoom, less motion.
 * @see docs/06_ui_ux.md §7
 */
import { useState } from 'react';
import { t } from '../i18n/index.ts';
import { Picker, Segmented, Toggle } from '../ui/controls.tsx';
import {
  applyPrefs,
  loadPrefs,
  TEXT_SIZES,
  ZOOMS,
  type A11yPrefs,
  type TextSize,
} from './prefs.ts';

/** The accessibility block of the settings. @see docs/06_ui_ux.md §7 */
export function AccessibilitySettings() {
  const [p, setP] = useState<A11yPrefs>(loadPrefs);
  const set = (x: Partial<A11yPrefs>) => {
    const next = { ...p, ...x };
    setP(next);
    applyPrefs(next);
  };
  // T12-16: a switch for the three sizes, a sheet for the seven zooms, toggles instead of checkboxes.
  return (
    <fieldset className="a11y-settings">
      <legend>{t('a11y.heading')}</legend>
      <div className="settings-line">
        <span className="settings-line-label">{t('a11y.text')}</span>
        <Segmented<TextSize>
          label={t('a11y.text')}
          options={TEXT_SIZES.map((s) => ({ id: s, label: t(`a11y.text.${s}`) }))}
          value={p.text}
          onChange={(text) => set({ text })}
        />
      </div>
      <Picker
        label={t('a11y.zoom')}
        value={String(p.zoom)}
        options={ZOOMS.map((z) => ({ id: String(z), label: t('a11y.zoomValue', { n: z }) }))}
        onChange={(z) => set({ zoom: Number(z) })}
      />
      <Toggle label={t('a11y.motion')} checked={p.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} />
      <Toggle label={t('a11y.vibrate')} checked={p.vibrate} onChange={(vibrate) => set({ vibrate })} />
      <Toggle label={t('a11y.stageEnter')} checked={p.stageEnter} onChange={(stageEnter) => set({ stageEnter })} />
      <p className="help">{t('a11y.note')}</p>
    </fieldset>
  );
}
