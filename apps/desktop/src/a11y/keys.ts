/**
 * The keys that move a scene on (T9-07, docs/06 §7): Enter and Space for 「次へ」, the numbers and
 * the arrows for the choices. Each screen part that can take them registers a layer; a key goes
 * to the layers from the top (the highest priority, then the latest) until one takes it or stops it.
 * A box with a focused button of its own lets the button take its Enter and Space (and stops the
 * key there), so nothing moves twice. Keys typed in a text box are never taken.
 * @see docs/06_ui_ux.md §7
 */
import { useEffect, useRef } from 'react';

/** What a layer did with a key: took it, let the page's own button take it (and stopped it), or passed it down. */
export type KeyResult = 'taken' | 'native' | 'pass';

/** The layers' priorities: a screen, the stage's commands under it, a dialogue box over it. */
export const KEY_LAYER = { stageCommands: -1, screen: 0, dialogue: 1, modal: 2 } as const;

interface Layer {
  readonly priority: number;
  readonly seq: number;
  readonly onKey: (e: KeyboardEvent) => KeyResult;
}

const layers = new Map<number, Layer>();
let nextId = 1;
let seq = 0;
let installed = false;

function dispatch(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
  const order = [...layers.values()].sort((a, b) => b.priority - a.priority || b.seq - a.seq);
  for (const l of order) {
    const r = l.onKey(e);
    if (r === 'taken') {
      e.preventDefault();
      return;
    }
    if (r === 'native') return;
  }
}

/** Adds a layer; returns its removal. */
export function addKeyLayer(priority: number, onKey: (e: KeyboardEvent) => KeyResult): () => void {
  if (!installed && typeof window !== 'undefined') {
    window.addEventListener('keydown', dispatch);
    installed = true;
  }
  const id = nextId++;
  layers.set(id, { priority, seq: seq++, onKey });
  return () => void layers.delete(id);
}

/** A layer while the component is shown (and `enabled`); the latest `onKey` is always used. */
export function useKeyLayer(priority: number, onKey: (e: KeyboardEvent) => KeyResult, enabled = true): void {
  const ref = useRef(onKey);
  ref.current = onKey;
  useEffect(() => (enabled ? addKeyLayer(priority, (e) => ref.current(e)) : undefined), [priority, enabled]);
}

/** Whether a key is typed in a text box (Enter there is the box's own). */
export function typing(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable === true;
}

const enabledButtons = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLButtonElement>('button')].filter((b) => !b.disabled && b.getAttribute('aria-hidden') !== 'true');

/**
 * The common keys of a box with 「次へ」 or choices: Enter/Space is `next` (none: nothing), 1–9
 * choose among `choices` (the buttons in order), ↑↓ move the focus among them (then Enter chooses).
 * A focused button inside the box takes its own Enter and Space.
 */
export function stepKeys(
  e: KeyboardEvent,
  box: HTMLElement | null,
  opt: { readonly next?: (() => void) | undefined; readonly choices?: readonly HTMLButtonElement[] | undefined },
): KeyResult {
  if (typing(e)) return 'pass';
  const el = e.target as HTMLElement | null;
  const focusedHere = !!box && !!el && el.tagName === 'BUTTON' && box.contains(el) && !(el as HTMLButtonElement).disabled;
  const choices = opt.choices?.filter((b) => !b.disabled) ?? [];
  if (/^[1-9]$/.test(e.key) && choices.length > 0) {
    const b = choices[Number(e.key) - 1];
    if (!b) return 'pass';
    b.click();
    return 'taken';
  }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && choices.length > 0) {
    const at = choices.indexOf((globalThis.document?.activeElement ?? el) as HTMLButtonElement);
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const to = at < 0 ? (step > 0 ? 0 : choices.length - 1) : (at + step + choices.length) % choices.length;
    choices[to]!.focus();
    return 'taken';
  }
  if (e.key === 'Enter' || e.key === ' ') {
    if (focusedHere) return 'native';
    if (opt.next) {
      opt.next();
      return 'taken';
    }
    if (choices.length > 0) return 'taken'; // choose with a number or the arrows first
  }
  return 'pass';
}

/** The buttons of a box that are its choices (a selector inside it). */
export function choiceButtons(box: HTMLElement | null, selector = 'button'): HTMLButtonElement[] {
  if (!box) return [];
  return selector === 'button' ? enabledButtons(box) : [...box.querySelectorAll<HTMLButtonElement>(selector)].filter((b) => !b.disabled);
}
