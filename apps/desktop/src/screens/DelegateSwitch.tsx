/**
 * The 「エレーヌに任せる」 switch on a management screen (T21-07, docs/02 §17.6): the same setting as
 * the settings' (`DelegateSettings`), where the GM does the item.
 * @see docs/02_gdd.md §17.6
 */
import type { DelegateItem } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { Segmented } from '../ui/controls.tsx';

export function DelegateSwitch({ item, on, busy, onChange }: { item: DelegateItem; on: boolean; busy?: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className={`delegate-switch delegate-${item}`}>
      <Segmented
        label={t('delegate.switch', { item: t(`delegate.item.${item}`) })}
        options={[
          { id: 'self', label: t('delegate.self'), ...(busy ? { disabled: true } : {}) },
          { id: 'her', label: t('delegate.her'), ...(busy ? { disabled: true } : {}) },
        ]}
        value={on ? 'her' : 'self'}
        onChange={(id) => onChange(id === 'her')}
      />
    </div>
  );
}
