/**
 * 「エレーヌに任せる」 in the settings (docs/02 §17.6, T21-05): a switch per item — 「自分で」 or
 * 「エレーヌに任せる」. Hers are decided as the AI clubs decide and told in the news.
 * @see docs/02_gdd.md §17.6
 */
import { DELEGATE_ITEMS, type DelegateItem } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { Segmented } from '../ui/controls.tsx';

/** The five switches. @see docs/02 §17.6 */
export function DelegateSettings({ value, busy, onChange }: { value: Readonly<Record<DelegateItem, boolean>>; busy?: boolean; onChange: (item: DelegateItem, on: boolean) => void }) {
  return (
    <section className="delegate-settings" aria-label={t('delegate.title')}>
      <p className="help">{t('delegate.help')}</p>
      {DELEGATE_ITEMS.map((item) => (
        <fieldset key={item} className={`character-setting delegate-${item}`}>
          <legend>{t(`delegate.item.${item}`)}</legend>
          <Segmented
            label={t(`delegate.item.${item}`)}
            options={[
              { id: 'self', label: t('delegate.self'), ...(busy ? { disabled: true } : {}) },
              { id: 'her', label: t('delegate.her'), ...(busy ? { disabled: true } : {}) },
            ]}
            value={value[item] ? 'her' : 'self'}
            onChange={(id) => onChange(item, id === 'her')}
          />
        </fieldset>
      ))}
    </section>
  );
}
