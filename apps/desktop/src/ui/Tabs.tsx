/**
 * Tabs (ADR-015): 44 px buttons, an icon before a short word; on a narrow screen they wrap onto a
 * second row instead of scrolling.
 * @see docs/06_ui_ux.md §9
 */
import type { ReactNode } from 'react';
import { tapProps } from './feel.ts';

export interface TabItem<K extends string> {
  readonly id: K;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
}

export function Tabs<K extends string>({ tabs, value, onChange, label }: { tabs: readonly TabItem<K>[]; value: K; onChange: (k: K) => void; label?: string }) {
  return (
    <div className="tabs ui-tabs" role="tablist" aria-label={label}>
      {tabs.map((x) => (
        <button key={x.id} type="button" role="tab" aria-selected={x.id === value} disabled={x.disabled} {...tapProps({ onClick: () => onChange(x.id), disabled: x.disabled })}>
          {x.icon}
          <span>{x.label}</span>
        </button>
      ))}
    </div>
  );
}
