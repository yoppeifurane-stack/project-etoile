/**
 * Test helpers for the shared controls (T12-16): a `Picker` (the button, then the choice in its
 * sheet) and a `Toggle` (a switch), the way a user taps them. Imported by tests only.
 * @see docs/06_ui_ux.md §3.2
 */
import { fireEvent, screen, within } from '@testing-library/react';

const starts = (label: string | RegExp) => (label instanceof RegExp ? label : new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));

/** The picker's button by its label (its name is the label and the choice now). */
export function pickerButton(label: string | RegExp, root: HTMLElement = document.body): HTMLButtonElement {
  return within(root).getByRole('button', { name: starts(label) }) as HTMLButtonElement;
}

/** The choice shown on a picker (its value part). */
export function pickerValue(label: string | RegExp, root?: HTMLElement): string {
  const b = pickerButton(label, root);
  return b.querySelector('.ds-picker-value')?.textContent ?? b.getAttribute('aria-label')?.split('：').at(-1) ?? '';
}

/** Opens the picker and taps the choice (by its text). */
export function choose(label: string | RegExp, option: string | RegExp, root?: HTMLElement): void {
  fireEvent.click(pickerButton(label, root));
  const name = typeof label === 'string' ? label : undefined;
  const sheet = name ? screen.getByRole('radiogroup', { name }) : screen.getAllByRole('radiogroup').at(-1)!;
  fireEvent.click(within(sheet).getByRole('radio', { name: option instanceof RegExp ? option : new RegExp(`^${option.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }));
}

/** A toggle by its label. */
export function toggleSwitch(label: string | RegExp, root: HTMLElement = document.body): HTMLButtonElement {
  return within(root).getByRole('switch', { name: starts(label) }) as HTMLButtonElement;
}

/** Whether a toggle is on. */
export const isOn = (label: string | RegExp, root?: HTMLElement) => toggleSwitch(label, root).getAttribute('aria-checked') === 'true';
