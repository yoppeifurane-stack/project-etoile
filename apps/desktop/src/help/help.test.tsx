/** The glossary, the assistant GM's guides and the help (T7-04, docs/02 §15, docs/06 §8). */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ArtContext } from '../art/library.ts';
import { EYE_COLORS, FEATURES, HAIR_COLORS, HAIR_STYLES, LENGTH_OF } from '@etoile/core';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from '../worker/jobs.ts';
import type { JobResult, WorkerJob } from '../ipc/protocol.ts';
import { SECTIONS } from '../screens/Layout.tsx';
import { findTerm, GLOSSARY, guideLines, searchTerms, TUTORIAL } from './glossary.ts';
import { AssistantGuide, AssistantStagePicture } from './AssistantGuide.tsx';
import { HelpPanel } from './HelpPanel.tsx';
import { Term } from './Term.tsx';
import { choose, pickerValue } from '../ui/testControls.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const club = { colors: { primary: '#23407a', secondary: '#c99a2e' } };

afterEach(cleanup);

describe('the glossary (docs/06 §8)', () => {
  it('about 120 terms and more, found by id, term or alias, searched by any word', () => {
    expect(GLOSSARY.length).toBeGreaterThanOrEqual(120);
    expect(findTerm('COVER3')?.term).toBe('カバー3');
    expect(findTerm('Cover 3')?.id).toBe('COVER3');
    expect(findTerm('QB')?.term).toBe('クォーターバック');
    expect(findTerm('SPD')?.category).toBe('RATING');
    expect(findTerm('nothing')).toBeUndefined();
    expect(searchTerms('深い 3人').map((x) => x.id)).toContain('COVER3');
    expect(searchTerms('', 'ROUTE').every((x) => x.category === 'ROUTE')).toBe(true);
  });
  it('a term explains itself on hover; a word not in it stays plain', () => {
    render(
      <p>
        <Term>Cover 3</Term> <Term>ふつう</Term>
      </p>,
    );
    expect(screen.getByText('Cover 3').closest('.term')?.getAttribute('title')).toContain(
      '深い守備を3人',
    );
    expect(screen.getByText('ふつう').closest('.term')).toBeNull();
  });
});

describe('the assistant GM (docs/02 §15)', () => {
  it('an adult with a valid generated portrait; three lines at most on every screen', () => {
    const a = TUTORIAL.assistant;
    // An adult of 20, like the players (T7-27, the user's decision).
    expect(a.age).toBeGreaterThanOrEqual(20);
    expect(HAIR_COLORS).toContain(a.portrait.appearance.hairColor);
    expect(HAIR_STYLES).toContain(a.portrait.appearance.hairStyle);
    expect(LENGTH_OF[a.portrait.appearance.hairStyle as keyof typeof LENGTH_OF]).toBe(
      a.portrait.appearance.hairLength,
    );
    expect(EYE_COLORS).toContain(a.portrait.appearance.eyeColor);
    for (const f of a.portrait.appearance.features) expect(FEATURES).toContain(f);
    for (const s of [...SECTIONS, 'MATCH_WHY']) {
      expect(guideLines(s).length, s).toBeGreaterThan(0);
      expect(guideLines(s).length, s).toBeLessThanOrEqual(3);
    }
  });
  it('a card shows all her lines at once; on the stage they come one by one', () => {
    const done = vi.fn();
    const a = render(<AssistantGuide lines={['一行目', '二行目']} club={club} onDone={done} />);
    expect(screen.getByText('一行目')).toBeTruthy();
    expect(screen.getByText('二行目')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'わかった' }));
    expect(done).toHaveBeenCalledTimes(1);
    a.unmount();
    render(
      <AssistantGuide variant="stage" lines={['一行目', '二行目']} club={club} onDone={done} />,
    );
    expect(screen.queryByText('二行目')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '次へ ▼' }));
    expect(screen.getByText('二行目')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'わかった' }));
    expect(done).toHaveBeenCalledTimes(2);
  });
  it('Enter reads her on and closes (T9-07)', () => {
    const done = vi.fn();
    render(<AssistantGuide variant="stage" lines={['一行目', '二行目']} club={club} onDone={done} />);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(screen.getByText('二行目')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: ' ' });
    expect(done).toHaveBeenCalledTimes(1);
  });
  it('the help: the screen guide again, and the glossary searched', () => {
    render(<HelpPanel screen="ROSTER" club={club} onClose={() => {}} />);
    expect(screen.getByText(guideLines('ROSTER')[0]!)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '用語集' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'スラント' } });
    expect(screen.getByText('数歩で内へ斜めに切れ込む短いルート。速く投げられる。')).toBeTruthy();
    expect(screen.getByText('1語')).toBeTruthy();
    // T12-16: the category from a picker's sheet (no pull-down).
    expect(document.querySelector('.help-panel select')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    expect(pickerValue('分類')).toBe('すべての分類');
    choose('分類', 'ルート');
    expect(pickerValue('分類')).toBe('ルート');
    expect(screen.getByText('数歩で内へ斜めに切れ込む短いルート。速く投げられる。')).toBeTruthy();
  });
});

describe('the tutorial state (worker)', () => {
  it('the first season shows the guides; one read is kept in the save; asked again, all of them', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const run = <K extends WorkerJob['kind']>(job: Extract<WorkerJob, { kind: K }>) =>
      runJob(job, store.executor) as Promise<Extract<JobResult, { kind: K }>>;
    await run({
      kind: 'newGame',
      masterSeed: '20270301',
      difficulty: 'NORMAL',
      now: '2027-03-01T10:00:00Z',
    });
    expect((await run({ kind: 'tutorial' })).data).toEqual({ active: true, seen: [] });
    await run({ kind: 'tutorialSeen', screen: 'ROSTER' });
    expect((await run({ kind: 'tutorialSeen', screen: 'ROSTER' })).data.seen).toEqual(['ROSTER']);
    expect((await run({ kind: 'tutorialReset' })).data).toEqual({ active: true, seen: [] });
  });
});

describe('her imported picture (T9-08)', () => {
  const asset = (hash: string) => ({ hash, format: 'png', width: 1200, height: 1600, hasAlpha: false, bytes: 1, importedAt: 't' });
  const libWith = (presets: { slot: 'MAIN' | 'ICON'; variant: string; hash: string }[]) =>
    ({
      url: (h: string) => `art://${h}`,
      servesCrops: true,
      get: async (h: string) => asset(h),
      presets: async () => presets.map((p) => ({ ...p, cropJson: null, updatedAt: 't' })),
    }) as never;

  it('the guide card shows the imported face; without one, the generated portrait', async () => {
    render(
      <ArtContext.Provider value={libWith([{ slot: 'MAIN', variant: '', hash: 'base' }, { slot: 'ICON', variant: '', hash: 'base' }])}>
        <AssistantGuide lines={['a']} club={club} onDone={() => {}} />
      </ArtContext.Provider>,
    );
    await waitFor(() => expect(screen.getByRole('img', { name: 'エレーヌ・ボワイエ' }).getAttribute('src')).toMatch(/^art:\/\/base/));
    cleanup();
    render(
      <ArtContext.Provider value={libWith([])}>
        <AssistantGuide lines={['a']} club={club} onDone={() => {}} />
      </ArtContext.Provider>,
    );
    expect((screen.getByRole('img', { name: 'エレーヌ・ボワイエ' }) as HTMLImageElement).src).toMatch(/^data:image\/svg/);
  });

  it('on the stage: the base picture, her smile on the last line when she has one', async () => {
    const lib = libWith([{ slot: 'MAIN', variant: '', hash: 'base' }, { slot: 'MAIN', variant: 'SMILE', hash: 'smile' }]);
    function Scene() {
      const [face, setFace] = useState<string | undefined>(undefined);
      return (
        <>
          <AssistantStagePicture club={club} {...(face ? { expression: face } : {})} />
          <AssistantGuide variant="stage" lines={['one', 'two']} club={club} onDone={() => {}} onFace={setFace} />
        </>
      );
    }
    render(
      <ArtContext.Provider value={lib}>
        <Scene />
      </ArtContext.Provider>,
    );
    const pic = () => (screen.getByRole('img', { name: 'エレーヌ・ボワイエ' }) as HTMLImageElement).getAttribute('src');
    await waitFor(() => expect(pic()).toBe('art://base'));
    fireEvent.click(screen.getByRole('button', { name: /次へ/ }));
    await waitFor(() => expect(pic()).toBe('art://smile'));
  });
});
