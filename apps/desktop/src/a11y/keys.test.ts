/** T9-07: the key layers — the top one first; a box's focused button keeps its keys; text boxes keep theirs. */
import { afterEach, describe, expect, it } from 'vitest';
import { addKeyLayer, stepKeys } from './keys.ts';

const off: (() => void)[] = [];
afterEach(() => off.splice(0).forEach((f) => f()));
const press = (key: string, target: EventTarget = document.body) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
};

describe('key layers (T9-07)', () => {
  it('the highest priority, then the latest, takes a key; a pass goes down; native stops it', () => {
    const got: string[] = [];
    off.push(addKeyLayer(0, () => (got.push('screen'), 'taken')));
    off.push(addKeyLayer(-1, () => (got.push('commands'), 'taken')));
    off.push(addKeyLayer(1, (e) => (got.push('dialogue'), e.key === 'x' ? 'pass' : e.key === 'n' ? 'native' : 'taken')));
    expect(press('Enter').defaultPrevented).toBe(true);
    expect(got).toEqual(['dialogue']);
    got.length = 0;
    press('x');
    expect(got).toEqual(['dialogue', 'screen']);
    got.length = 0;
    expect(press('n').defaultPrevented).toBe(false);
    expect(got).toEqual(['dialogue']);
  });
  it('stepKeys: Enter is next, unless a button of the box has the focus or a text box has it', () => {
    const box = document.createElement('div');
    const b = document.createElement('button');
    box.appendChild(b);
    document.body.appendChild(box);
    let n = 0;
    const next = () => void n++;
    const ev = (key: string, target: Element) => {
      const e = new KeyboardEvent('keydown', { key });
      Object.defineProperty(e, 'target', { value: target });
      return e;
    };
    expect(stepKeys(ev('Enter', document.body), box, { next })).toBe('taken');
    expect(stepKeys(ev('Enter', b), box, { next })).toBe('native');
    const input = document.createElement('input');
    expect(stepKeys(ev('Enter', input), box, { next })).toBe('pass');
    expect(n).toBe(1);
    box.remove();
  });
});
