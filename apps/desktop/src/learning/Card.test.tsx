/** T9-03: the answer laid out — the gender by a symbol and a word as well as a colour; the French in the bundled serif. */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { VocabItem } from '@etoile/learning';
import { Feedback, GenderBadge } from './Card.tsx';

afterEach(cleanup);
const noun = {
  id: 'x-1',
  lemma: 'défense',
  pos: 'n',
  gender: 'f',
  ipa: 'de.fɑ̃s',
  meanings: ['守備', '防御'],
  exampleFr: 'Notre défense a été parfaite.',
  exampleJa: '私たちの守備は完璧だった。',
  notes: 'アメフトでも使う',
} as unknown as VocabItem;

describe('the learning card (T9-03)', () => {
  it('the gender is a symbol and a word, not a colour only', () => {
    render(<GenderBadge gender="m" />);
    expect(screen.getByText('♂ 男性名詞').className).toContain('learn-gender m');
    cleanup();
    render(<GenderBadge gender="f" />);
    expect(screen.getByText('♀ 女性名詞')).toBeTruthy();
  });
  it('after an answer: the verdict with the points, the word with its article and sound, the meaning, the example', () => {
    const said: string[] = [];
    render(
      <Feedback item={noun} verdict="CORRECT" outcome={{ earned: 3, points: 3, type: 'IT' } as never} say={(s) => said.push(s)} />,
    );
    expect(screen.getByText('✔ 正解')).toBeTruthy();
    expect(screen.getByText('+3 IT')).toBeTruthy();
    expect(screen.getByText('la défense').getAttribute('lang')).toBe('fr');
    expect(screen.getByText('/de.fɑ̃s/')).toBeTruthy();
    expect(screen.getByText('♀ 女性名詞')).toBeTruthy();
    expect(screen.getByText('守備、防御')).toBeTruthy();
    expect(screen.getByText('私たちの守備は完璧だった。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '語を聞く' }));
    fireEvent.click(screen.getByRole('button', { name: '例文を聞く' }));
    expect(said).toEqual(['la défense', 'Notre défense a été parfaite.']);
  });
  it('no sound: no speaker buttons', () => {
    render(<Feedback item={noun} verdict="WRONG" outcome={null} say={null} />);
    expect(screen.getByText('✘ 不正解')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('the serif is bundled with its licence (no network)', () => {
    const dir = join(__dirname, '../../public/fonts/charis-sil');
    expect(readFileSync(join(dir, 'OFL.txt'), 'utf8')).toContain('SIL Open Font License');
    for (const f of ['latin', 'latin-ext'].map((s) => `charis-sil-${s}-400-normal.woff2`)) expect(existsSync(join(dir, f)), f).toBe(true);
    const css = readFileSync(join(__dirname, '../style.css'), 'utf8');
    expect(css).toMatch(/font-family: 'Charis SIL'/);
    expect(css).not.toMatch(/fonts\.googleapis|https?:\/\/[^'")]*\.woff2/);
  });
});
