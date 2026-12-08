/**
 * The volumes in the settings (docs/12 §7): overall, music, jingles, effects and mute; a setting of
 * this device.
 * @see docs/12_assets.md §7
 */
import { useState } from 'react';
import { t, type MessageKey } from '../i18n/index.ts';
import { audio, changeVolumes } from './index.ts';
import type { Volumes } from './settings.ts';
import { Toggle } from '../ui/controls.tsx';

const SLIDERS = ['master', 'bgm', 'jingle', 'se', 'voice'] as const;

/** The volumes block of the settings. @see docs/12_assets.md §7 */
export function AudioSettings() {
  const [v, setV] = useState<Volumes>(audio.getVolumes());
  const change = (next: Volumes) => {
    setV(next);
    changeVolumes(next);
  };
  return (
    <fieldset className="audio-settings">
      <legend>{t('audio.heading')}</legend>
      {SLIDERS.map((k) => (
        <label key={k} className="audio-slider">
          <span>{t(`audio.${k}` as MessageKey)}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(v[k] * 100)}
            disabled={v.muted}
            onChange={(e) => change({ ...v, [k]: Number(e.target.value) / 100 })}
          />
          <output>{Math.round(v[k] * 100)}</output>
        </label>
      ))}
      {/* T12-16: a toggle instead of a checkbox. */}
      <Toggle label={t('audio.mute')} checked={v.muted} onChange={(muted) => change({ ...v, muted })} />
      <Toggle label={t('audio.tap')} note={t('audio.tapNote')} checked={v.tap} onChange={(tap) => change({ ...v, tap })} />
      <p className="hint">{t('audio.note')}</p>
    </fieldset>
  );
}
