/**
 * The character layer's settings (docs/02 §14.1, T6-12): fan service 0–3, romance 0–2 and how much of
 * the characters shows. Chosen at a new game and changeable at any time.
 * @see docs/02_gdd.md §14.1
 */
import { t, type MessageKey } from '../i18n/index.ts';
import { Segmented } from '../ui/controls.tsx';

export interface CharacterChoice {
  readonly fanService: number;
  readonly romance: number;
  readonly display: 'FULL' | 'MINIMAL';
  /** Whom the GM may date at once (T7-17). */
  readonly partners: 'ONE' | 'MANY';
}

/** The character settings: a switch per setting. @see docs/02_gdd.md §14.1 */
export function CharacterSettings({ value, busy, onChange }: { value: CharacterChoice; busy?: boolean; onChange: (v: CharacterChoice) => void }) {
  // T12-16: a switch per setting instead of radio buttons; the chosen one's line below it.
  const group = <K extends keyof CharacterChoice>(key: K, options: readonly CharacterChoice[K][]) => (
    <fieldset className={`character-setting setting-${key}`}>
      <legend>{t(`settings.${key}` as MessageKey)}</legend>
      <Segmented
        label={t(`settings.${key}` as MessageKey)}
        options={options.map((o) => ({ id: String(o), label: t(`settings.${key}.${o}` as MessageKey), ...(busy ? { disabled: true } : {}) }))}
        value={String(value[key])}
        onChange={(id) => {
          const o = options.find((x) => String(x) === id);
          if (o !== undefined) onChange({ ...value, [key]: o });
        }}
      />
      <p className="help">{t(`settings.${key}.${String(value[key])}.desc` as MessageKey)}</p>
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
