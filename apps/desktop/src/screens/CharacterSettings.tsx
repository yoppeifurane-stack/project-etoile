/**
 * The character layer's settings (docs/02 §14.1, T6-12): fan service 0–3, romance 0–2 and how much of
 * the characters shows. Chosen at a new game and changeable at any time.
 * @see docs/02_gdd.md §14.1
 */
import { t, type MessageKey } from '../i18n/index.ts';

export interface CharacterChoice {
  readonly fanService: number;
  readonly romance: number;
  readonly display: 'FULL' | 'MINIMAL';
  /** Whom the GM may date at once (T7-17). */
  readonly partners: 'ONE' | 'MANY';
}

export function CharacterSettings({ value, busy, onChange }: { value: CharacterChoice; busy?: boolean; onChange: (v: CharacterChoice) => void }) {
  const group = <K extends keyof CharacterChoice>(key: K, options: readonly CharacterChoice[K][]) => (
    <fieldset>
      <legend>{t(`settings.${key}` as MessageKey)}</legend>
      {options.map((o) => (
        <label key={String(o)} className="choice">
          <input type="radio" name={key} checked={value[key] === o} disabled={busy} onChange={() => onChange({ ...value, [key]: o })} />
          <strong>{t(`settings.${key}.${o}` as MessageKey)}</strong>
          <span className="help">{t(`settings.${key}.${o}.desc` as MessageKey)}</span>
        </label>
      ))}
    </fieldset>
  );
  return (
    <div className="character-settings">
      {group('fanService', [0, 1, 2, 3])}
      {group('romance', [0, 1, 2])}
      {value.romance === 2 && group('partners', ['MANY', 'ONE'])}
      {group('display', ['FULL', 'MINIMAL'])}
    </div>
  );
}
