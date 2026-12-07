import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetStatus, standIn } from './AssetStatus.tsx';
import ja from '../i18n/ja.json';
import scenes from '../../../../content/assets/scenes.json';

afterEach(cleanup);

describe('the asset status screen (AS-10)', () => {
  it('lists the scenes with the missing names, what is shown instead, and copies a prompt', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const onBack = vi.fn();
    render(<AssetStatus onBack={onBack} />);
    expect(screen.getByRole('region', { name: '素材の状況' })).toBeTruthy();
    // the stage is open: its missing backgrounds with a prompt and a copy button
    const stage = screen.getByText('舞台').closest('details')!;
    expect(stage.textContent).toContain('office_day');
    expect(stage.textContent).toContain('グラデーション');
    const copy = stage.querySelectorAll('button')[0]!;
    fireEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(String((writeText.mock.calls[0] as unknown[])[0])).toContain('No people, no text, no logos');
    // T12-16: 「only the missing」 is a toggle (no checkbox); the rows are row cards.
    expect(document.querySelector('.asset-status input[type="checkbox"]')).toBeNull();
    expect(stage.querySelector('li.ds-rowcard')).toBeTruthy();
    const only = screen.getByRole('switch');
    expect(only.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(only);
    expect(only.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: '設定へ戻る' }));
    expect(onBack).toHaveBeenCalled();
    // About 23 s alone now (every scene's thumbnail); the whole suite's load can push it past 30 s.
  }, 60_000);
  it('every scene has a label; nothing stands in when there are no assets', () => {
    for (const k of Object.keys(scenes.scenes)) expect((ja as Record<string, string>)[`assets.scene.${k}`], k).toBeTruthy();
    expect(standIn({ kind: 'bg', key: 'cafe_day', optional: false })).toBeUndefined();
  });
});
