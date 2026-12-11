/**
 * The shared controls of the design rules (T12-12, docs/06 「デザインの決まり」): the buttons (main,
 * secondary, gold), the command tile, the switch (instead of radio buttons and short pull-downs),
 * the toggle (instead of a checkbox), the filter chip, the picker (a sheet from below, instead of
 * a long pull-down) and the page buttons. Real buttons, 44 px or more (ADR-015).
 * @see docs/06_ui_ux.md 「デザインの決まり」
 */
import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { Icon, type IconName } from './icons/Icon.tsx';
import { Sheet } from './Sheet.tsx';
import { tapProps } from './feel.ts';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** main: violet; secondary: white with a violet rim; gold: only for the special decisions; plain: white. */
  variant?: 'primary' | 'secondary' | 'gold' | 'plain';
  /** The gold 「＞」 on the right (the main step forward). */
  chevron?: boolean;
  /** The big one (52–56 px). */
  big?: boolean;
};

/** A button of the rules. @see docs/06 「デザインの決まり」 共通部品 */
export function Button({ variant = 'plain', chevron = false, big = false, className = '', children, type = 'button', onClick, onPointerDown, ...rest }: BtnProps) {
  const v = variant === 'plain' ? '' : variant;
  // The tap's feel (T18-01): the main and gold ones 「decide」; a named effect (`data-se`) stays theirs.
  const se = (rest as Record<string, unknown>)['data-se'];
  const tap = tapProps({ onClick, onPointerDown, disabled: rest.disabled }, variant === 'primary' || variant === 'gold' ? 'decide' : 'tap', typeof se === 'string' ? se : undefined);
  return (
    <button
      type={type}
      className={`ds-btn ${v} ${big ? 'ds-big' : ''} ${className}`.replace(/\s+/g, ' ').trim()}
      {...(variant === 'primary' ? { 'data-primary': '' } : {})}
      {...rest}
      {...tap}
    >
      <span className="ds-btn-label">{children}</span>
      {chevron && (
        <span className="ds-chev" aria-hidden="true">
          <Icon name="chevronRight" size={20} />
        </span>
      )}
    </button>
  );
}

/**
 * A command tile: a white rounded square, a small coloured icon over a short word, and its preview
 * in words under the word (T25-01: 「話題 1」「親密度 小」「コツ」, one or two lines; never over the
 * icon). `rim` gold sets a tile apart (the French, which uses the day). Only a tile that cannot be
 * pressed is grey.
 * @see docs/06 §3.3, §4.0
 */
export function CommandTile({
  icon,
  label,
  tone = 'violet',
  onClick,
  disabled,
  note,
  rim,
}: {
  icon: IconName;
  label: string;
  /** The icon's colour: violet by default; heart (date) and moon (rest) have their own. */
  tone?: 'violet' | 'heart' | 'moon' | 'gold';
  onClick?: () => void;
  disabled?: boolean;
  /** The words under the label (the preview, a count, why it is off): one line each. */
  note?: string | readonly string[];
  /** A gold rim (the French tile, T25-01). */
  rim?: 'gold';
}) {
  const notes = note === undefined ? [] : typeof note === 'string' ? [note] : note;
  return (
    <button type="button" className={`ds-tile tone-${tone}${rim ? ` rim-${rim}` : ''}`} disabled={disabled} {...tapProps({ onClick, disabled })}>
      <Icon name={icon} size={18} />
      <span className="ds-tile-label">{label}</span>
      {/* The spaces keep the words apart when read out (「会話 話題 1 親密度 小」); a flex box draws none. */}
      {notes.length > 0 && ' '}
      {notes.length > 0 && (
        <span className="ds-tile-notes">
          {notes.map((n, i) => (
            <span key={n} className="ds-tile-note">
              {i > 0 && ' '}
              {n}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

export interface SegOption<K extends string> {
  readonly id: K;
  readonly label: string;
  readonly icon?: IconName;
  readonly disabled?: boolean;
}

/**
 * The switch: a groove with the chosen one on a white tag (or violet). For tabs inside a screen,
 * strengths, speeds and views; the replacement of radio buttons and of short pull-downs.
 */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
  violet = false,
  className = '',
}: {
  options: readonly SegOption<K>[];
  value: K;
  onChange: (k: K) => void;
  label: string;
  violet?: boolean;
  className?: string;
}) {
  return (
    <div className={`ds-seg ${violet ? 'violet' : ''} ${className}`.trim()} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} disabled={o.disabled} {...tapProps({ onClick: () => onChange(o.id), disabled: o.disabled })}>
          {o.icon && <Icon name={o.icon} size={18} />}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** The toggle (instead of a checkbox): the word, and a track with a knob. */
export function Toggle({ checked, onChange, label, note, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; note?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="ds-toggle" disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="ds-toggle-text">
        <span className="ds-toggle-label">{label}</span>
        {note && <span className="ds-toggle-note">{note}</span>}
      </span>
      <span className="ds-toggle-track" aria-hidden="true">
        <span className="ds-toggle-knob" />
      </span>
    </button>
  );
}

/** A filter chip: a round tag; the chosen one with a violet rim on #F3ECFF. */
export function FilterChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="ds-chip" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}

export interface PickOption<K extends string> {
  readonly id: K;
  readonly label: string;
  readonly hint?: string;
  readonly disabled?: boolean;
}

/**
 * The picker: a button with the label and the chosen one; a tap opens a sheet from below with every
 * choice as a big button (for choices too many for a switch).
 */
export function Picker<K extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  className = '',
  icon,
}: {
  label: string;
  value: K;
  options: readonly PickOption<K>[];
  onChange: (k: K) => void;
  disabled?: boolean;
  className?: string;
  /** A round button with only this icon (the sort at a list's top right). */
  icon?: IconName;
}) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.id === value);
  return (
    <>
      {icon ? (
        <button
          type="button"
          className={`ds-picker-round ${className}`.trim()}
          aria-haspopup="dialog"
          aria-label={`${label}：${chosen?.label ?? '—'}`}
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          <Icon name={icon} size={22} />
        </button>
      ) : (
        <button type="button" className={`ds-picker ${className}`.trim()} aria-haspopup="dialog" disabled={disabled} onClick={() => setOpen(true)}>
          <span className="ds-picker-label">{label}</span>
          <span className="ds-picker-value">{chosen?.label ?? '—'}</span>
          <Icon name="chevronRight" size={18} />
        </button>
      )}
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)} className="ds-pick-sheet">
          <div className="ds-pick-list" role="radiogroup" aria-label={label}>
            {options.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={o.id === value}
                disabled={o.disabled}
                onClick={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
              >
                <span className="ds-pick-name">{o.label}</span>
                {o.hint && <span className="ds-pick-hint">{o.hint}</span>}
                {o.id === value && <Icon name="check" size={20} />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** The page buttons: back a white square, on a violet square, 「1 / 6」 between. */
export function PageNav({ page, pages, onPage, label }: { page: number; pages: number; onPage: (p: number) => void; label?: string }) {
  if (pages <= 1) return null;
  return (
    <div className="page-bar ds-pagenav" role="group" aria-label={label ?? t('pager.label')}>
      <button type="button" className="ds-page-prev" aria-label={t('pager.prev')} disabled={page <= 0} onClick={() => onPage(page - 1)}>
        <Icon name="chevronLeft" size={22} />
      </button>
      <span className="page-count" aria-live="polite">
        {t('pager.count', { n: page + 1, total: pages })}
      </span>
      <button type="button" className="ds-page-next" aria-label={t('pager.next')} disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        <Icon name="chevronRight" size={22} />
      </button>
    </div>
  );
}
