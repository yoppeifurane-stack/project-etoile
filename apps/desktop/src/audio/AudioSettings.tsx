/**
 * The volumes in the settings (docs/12 §7): overall, music, jingles, effects and mute; a setting of
 * this device.
 * @see docs/12_assets.md §7
 */
import { useState } from 'react';
import { t, type MessageKey } from '../i18n/index.ts';
import { audio, changeVolumes } from './index.ts';
import type { Volumes } from './settings.ts';

const SLIDERS = ['master', 'bgm', 'jingle', 'se'] as const;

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
      <label className="choice audio-mute">
        <input type="checkbox" checked={v.muted} onChange={(e) => change({ ...v, muted: e.target.checked })} />
        {t('audio.mute')}
      </label>
      <p className="hint">{t('audio.note')}</p>
    </fieldset>
  );
}
