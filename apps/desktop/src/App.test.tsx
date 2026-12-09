/**
 * The UI frame (T3-03) with the real jobs run in-process and the browser store on sql.js:
 * new game → home → save → title → load.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from './App.tsx';
import type { FromWorker, ToWorker } from './ipc/protocol.ts';
import { browserSaveStore } from './save-slots/browser-store.ts';
import type { SaveStore } from './save-slots/store.ts';
import { runJob } from './worker/jobs.ts';
import { pickerButton, pickerValue } from './ui/testControls.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

/** A stand-in worker that runs the jobs in-process on the store's executor. */
class InProcessWorker extends EventTarget {
  posted: ToWorker[] = [];
  readonly store: () => SaveStore;
  constructor(store: () => SaveStore) {
    super();
    this.store = store;
  }
  postMessage(m: ToWorker) {
    this.posted.push(m);
    if (m.type !== 'job') return;
    const reply = (data: FromWorker) => this.dispatchEvent(new MessageEvent('message', { data }));
    runJob(m.job, this.store().executor).then(
      (result) => reply({ type: 'jobDone', id: m.id, result }),
      (e: unknown) => reply({ type: 'jobFailed', id: m.id, error: String(e) }),
    );
  }
  terminate() {}
}

async function setup() {
  const store = browserSaveStore(await sqlJs);
  const worker = new InProcessWorker(() => store);
  render(
    <App
      makeStore={() => Promise.resolve(store)}
      makeWorker={() => worker as unknown as Worker}
      now={() => '2027-03-01T10:00:00.000Z'}
    />,
  );
  await screen.findByRole('button', { name: 'ニューゲーム' });
  return { store, worker };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('App (T3-03, T3-04)', () => {
  it('the title: the lead big in her light, a new game the one main step (T11-04)', async () => {
    await setup();
    expect(button('ニューゲーム').classList.contains('main-action')).toBe(true);
    expect(document.querySelector('main.app-title .title-showcase')).toBeTruthy();
  });
  afterEach(cleanup);

  it('starts a new game, autosaves, saves into a slot and loads it back', async () => {
    const { store, worker } = await setup();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('PROJECT ÉTOILE');
    fireEvent.click(button('ニューゲーム'));
    const nick = screen.getByRole('textbox');
    expect((nick as HTMLInputElement).value).toBe('Charles-de-Gaulle Étoile');
    // An invalid nickname blocks the start.
    fireEvent.change(nick, { target: { value: '!!' } });
    expect((button('この設定で始める') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(nick, { target: { value: 'Comets' } });
    fireEvent.click(screen.getByRole('radio', { name: /Veteran/ }));
    fireEvent.click(button('この設定で始める'));
    // The dashboard (T3-04): header, next match, the division table.
    await screen.findByRole('region', { name: '舞台' }, { timeout: 30_000 });
    fireEvent.click(button('チームの状況'));
    await screen.findByRole('region', { name: '次の試合' });
    expect(screen.getByText('2027シーズン オフシーズン 1')).toBeTruthy();
    expect(screen.getByText(/^PCE 0-0・Soleil East \d位$/)).toBeTruthy();
    expect(screen.getByText(/^第\d+週 (vs|@) .+（(ホーム|アウェー)）$/)).toBeTruthy();
    expect(screen.getByText(/予想勝率 \d+%/)).toBeTruthy();
    const table = screen.getByRole('region', { name: /^順位/ });
    expect(table.querySelectorAll('.ds-rowcard')).toHaveLength(4);
    expect(table.querySelector('.ds-rowcard.mine')!.textContent).toContain('Paris Comets');
    expect((button(/PLAYERS/) as HTMLButtonElement).disabled).toBe(true);
    expect(worker.posted[0]).toMatchObject({ job: { kind: 'newGame', difficulty: 'VETERAN' } });
    expect((await store.list()).map((s) => s.slot)).toEqual(['auto-1']);

    // Save into slot 1 (settings).
    fireEvent.click(button(/SETTINGS/));
    fireEvent.click(button('セーブ'));
    fireEvent.click(await screen.findByRole('button', { name: /スロット 1\s*（空き）/ }));
    await screen.findByRole('status');
    expect(screen.getByRole('status').textContent).toBe('スロット 1 にセーブしました。');
    // Overwriting asks once.
    fireEvent.click(await screen.findByRole('button', { name: /スロット 1\s*Paris Comets/ }));
    expect(button('上書きする')).toBeTruthy();
    fireEvent.click(button('やめる'));
    fireEvent.click(button('戻る'));
    fireEvent.click(button('タイトルへ'));
    await screen.findByRole('button', { name: 'ロード' });
    // The open game can be continued from the title.
    fireEvent.click(button('つづきから（Paris Comets）'));
    await screen.findByRole('region', { name: '舞台' });
    fireEvent.click(button(/SETTINGS/));
    fireEvent.click(button('タイトルへ'));

    // A new game replaces the open one; loading slot 1 brings the Comets back.
    await act(() => store.openGame(true));
    fireEvent.click(button('ロード'));
    const slot = await screen.findByRole('button', {
      name: /スロット 1\s*Paris Comets・2027年・オフシーズン 1/,
    });
    expect(screen.getByRole('button', { name: /自動セーブ 1/ })).toBeTruthy();
    fireEvent.click(slot);
    await screen.findByRole('region', { name: '舞台' });
    fireEvent.click(button('チームの状況'));
    expect(screen.getByRole('region', { name: /^順位/ }).textContent).toContain('Paris Comets');
  }, 60_000);

  it('deletes a slot after asking', async () => {
    const { store } = await setup();
    await act(async () => {
      await store.openGame(true);
      await store.executor.execBatch([{ sql: 'CREATE TABLE x (a)' }]);
      await store.save('manual-3');
    });
    fireEvent.click(button('ロード'));
    await screen.findByText(/読み込めません/);
    fireEvent.click(button('削除'));
    fireEvent.click(button('削除する'));
    await waitFor(() => expect(screen.getByText('セーブデータはありません。')).toBeTruthy());
    expect(await store.list()).toEqual([]);
  });

  it('the team: cards, filters, the list sorted, the player detail with its arrows (T3-05, T12-14)', async () => {
    await setup();
    fireEvent.click(button('ニューゲーム'));
    fireEvent.click(button('この設定で始める'));
    await screen.findByRole('region', { name: '舞台' }, { timeout: 30_000 });
    fireEvent.click(button(/ROSTER/));
    const team = await screen.findByRole('region', { name: 'ロースター（45人）' });
    // The team opens on the cards: every player (no pages, T12-18), the rank top left, the position and the OVR.
    expect(screen.getByRole('tab', { name: 'カード' }).getAttribute('aria-selected')).toBe('true');
    const cards = () => [...team.querySelectorAll('.team-card')] as HTMLElement[];
    expect(cards()).toHaveLength(45);
    expect(team.querySelector('.page-count')).toBeNull();
    expect(cards()[0]!.querySelector('.rank')).toBeTruthy();
    expect(cards()[0]!.querySelector('.team-card-ovr')!.textContent).toMatch(/^\d+$/);
    // The main characters: fifteen, gold cards with their affinity (one heart and the level, T16-01).
    fireEvent.click(button('主要キャラ'));
    expect(cards().every((c) => c.classList.contains('main'))).toBe(true);
    expect(cards()[0]!.querySelector('.ds-bond-badge')).toBeTruthy();
    expect(cards().length).toBeGreaterThan(9);
    fireEvent.click(button('全員'));
    // The list: row cards, sorted by OVR from the round button.
    fireEvent.click(screen.getByRole('tab', { name: '一覧' }));
    const list = await screen.findByRole('region', { name: 'ロースター（45人）' });
    expect(list.querySelector('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^並べ替え/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('radio', { name: 'OVR（高い順）' }));
    const ovrs = [...list.querySelectorAll('.team-row-ovr b')].map((b) => Number(b.textContent));
    expect(ovrs.length).toBeGreaterThan(1);
    expect(ovrs).toEqual([...ovrs].sort((a, b) => b - a));
    // The best player's detail: 1 / 45, the OVR box, six status rows; everything else in sheets.
    // The row shows the short name (B. Lowe, T21-08); the full one is in its label.
    const first = list.querySelector('.team-row-open')!.getAttribute('aria-label')!.split('（')[0]!;
    fireEvent.click(list.querySelector('.team-row-open')!);
    const detail = screen.getByRole('region', { name: first });
    expect(detail.querySelector('.cd-count')!.textContent).toBe('1 / 45');
    expect(detail.querySelector('.cd-ovr b')!.textContent).toBe(String(ovrs[0]));
    expect(detail.querySelectorAll('.ds-statrow')).toHaveLength(6);
    expect(detail.querySelector('.ds-nametag')!.textContent).toContain(first);
    fireEvent.click(button('全能力・適性'));
    expect(document.querySelectorAll('.attr-row')).toHaveLength(48);
    expect(screen.getByText(/^[A-Z]+ 適性 100・OVR \d+$/)).toBeTruthy();
    fireEvent.click(button('閉じる'));
    fireEvent.click(screen.getByRole('radio', { name: 'プロフィール' }));
    fireEvent.click(button('連携'));
    const meters = screen.getAllByRole('meter');
    expect(meters.length).toBeGreaterThan(0);
    expect(meters[0]!.getAttribute('aria-valuemax')).toBe('100');
    fireEvent.click(button('閉じる'));
    // The arrow: the next player of the order shown.
    fireEvent.click(button('次の選手'));
    expect(document.querySelector('.cd-count')!.textContent).toBe('2 / 45');
    expect(screen.queryByRole('region', { name: first })).toBeNull();
    fireEvent.click(button('ロースターへ戻る'));
    expect(await screen.findByRole('region', { name: 'ロースター（45人）' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '一覧' }).getAttribute('aria-selected')).toBe('true');
  }, 60_000);

  it('the depth chart: reorder, drop, warnings, auto and save (T3-06)', async () => {
    const { store } = await setup();
    fireEvent.click(button('ニューゲーム'));
    fireEvent.click(button('この設定で始める'));
    await screen.findByRole('region', { name: '舞台' }, { timeout: 30_000 });
    fireEvent.click(button(/ROSTER/));
    fireEvent.click(await screen.findByRole('tab', { name: 'デプス' }));
    await screen.findByRole('region', { name: 'デプスチャート' });
    const qbSlot = () => screen.getByRole('button', { name: /^QB / });
    const starter = qbSlot().getAttribute('aria-label')!.slice(3);
    fireEvent.click(qbSlot());
    // The second QB goes up: he starts now.
    const items = () => [...document.querySelectorAll('.depth-list li')];
    const second = items()[1]!.textContent!;
    fireEvent.click(screen.getAllByRole('button', { name: /上へ$/ })[1]!);
    expect(items()[0]!.textContent).toBe(second);
    expect(qbSlot().getAttribute('aria-label')).not.toBe(`QB ${starter}`);
    expect(screen.getByText('保存していない変更があります。')).toBeTruthy();
    fireEvent.click(button('保存'));
    await screen.findByText('保存しました。');
    const rows = await store.executor.query(
      `SELECT p.first_name || ' ' || p.last_name AS name FROM depth_charts d
         JOIN players p USING (player_id) JOIN teams t ON t.team_id = d.team_id
        WHERE t.abbr = 'PCE' AND d.slot = 'QB' AND d.depth = 1`,
    );
    expect(second).toContain(String(rows[0]!['name']));
    // Dropping an offensive lineman on CB1 (defense) gives a red warning.
    fireEvent.click(screen.getByRole('tab', { name: '守備' }));
    const [ltRow] = await store.executor.query(
      `SELECT d.player_id FROM depth_charts d JOIN teams t ON t.team_id = d.team_id
        WHERE t.abbr = 'PCE' AND d.slot = 'LT' AND d.depth = 1`,
    );
    const lt = `P${Number(ltRow!['player_id'])}`;
    fireEvent.drop(screen.getByRole('button', { name: /^CB1 / }), {
      dataTransfer: { getData: () => lt },
    });
    expect(screen.getByRole('button', { name: /^CB1 / }).className).toContain('low-fit');
    // The checks fold to their count (T21-08); opened, the warning.
    fireEvent.click(screen.getByRole('button', { name: /^確認/ }));
    expect(screen.getByText(/CB1 の先発 .+ は本来のポジションではありません/)).toBeTruthy();
    // Emptying a slot blocks the save; 「自動」 fills it again.
    fireEvent.click(screen.getByRole('button', { name: /^FS / }));
    for (const x of screen.getAllByRole('button', { name: /外す$/ })) fireEvent.click(x);
    expect(screen.getByText('FS が空いています。')).toBeTruthy();
    expect((button('保存') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button('自動'));
    await waitFor(() => expect(screen.queryByText('FS が空いています。')).toBeNull());
    expect((button('保存') as HTMLButtonElement).disabled).toBe(false);
  }, 60_000);

  it('the playbook: turn a play off, set a weight, save; the diagram draws (T3-07)', async () => {
    const { store } = await setup();
    fireEvent.click(button('ニューゲーム'));
    fireEvent.click(button('この設定で始める'));
    await screen.findByRole('region', { name: '舞台' }, { timeout: 30_000 });
    fireEvent.click(button(/TACTICS/));
    fireEvent.click(await screen.findByRole('tab', { name: 'プレーブック' }));
    await screen.findByRole('region', { name: 'プレーブック' });
    expect(screen.getByText(/^採用 \d+\/\d+$/)).toBeTruthy();
    expect(document.querySelector('.play-diagram .route path')).toBeTruthy();
    const toggle = screen.getAllByRole('switch')[0]!;
    const name = toggle.getAttribute('aria-label')!.replace(/ を採用$/, '');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.change(screen.getAllByRole('slider')[1]!, { target: { value: '5' } });
    expect(screen.getByText('保存していない変更があります。')).toBeTruthy();
    // About 90 plays (T7-06), at most 40 adopted: trim to the 40 with the highest weight.
    expect((button('保存') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button('重みの高い40プレーに絞る'));
    expect(screen.getByText('採用 40/40')).toBeTruthy();
    fireEvent.click(button('保存'));
    await screen.findByText('保存しました。');
    const rows = await store.executor.query(
      `SELECT b.play_id, b.enabled, b.weight FROM team_playbooks b
         JOIN teams t ON t.team_id = b.team_id WHERE t.abbr = 'PCE' AND b.side = 'OFFENSE'`,
    );
    expect(rows.some((r) => Number(r['enabled']) === 0)).toBe(true);
    expect(rows.some((r) => Number(r['weight']) === 5)).toBe(true);
    expect(screen.getByRole('switch', { name: `${name} を採用` }).getAttribute('aria-checked')).toBe('false');
    // Defense: about 45 calls (T7-06), at most 20 adopted (docs/02 §9.3); a zone call shows its zones.
    fireEvent.click(screen.getByRole('tab', { name: '守備' }));
    expect(screen.getByText(/^採用 4\d\/20$/)).toBeTruthy();
    fireEvent.change(screen.getAllByRole('slider')[0]!, { target: { value: '4' } });
    expect(screen.getByText(/あと2\dつOFFにすると保存できます/)).toBeTruthy();
    expect((button('保存') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button('重みの高い20プレーに絞る'));
    expect(screen.getByText('採用 20/20')).toBeTruthy();
    expect((button('保存') as HTMLButtonElement).disabled).toBe(false);
    for (const g of [...document.querySelectorAll('.pb-groups button')]) {
      fireEvent.click(g);
      if (document.querySelector('.play-diagram .zone rect')) break;
      for (const r of [...document.querySelectorAll('.pb-plays .pb-play-open')]) {
        fireEvent.click(r);
        if (document.querySelector('.play-diagram .zone rect')) break;
      }
      if (document.querySelector('.play-diagram .zone rect')) break;
    }
    expect(document.querySelector('.play-diagram .zone rect')).toBeTruthy();
  }, 60_000);

  it('the game plan: preview follows the slider, advice, save for the opponent; scouting (T3-08b)', async () => {
    const { store } = await setup();
    fireEvent.click(button('ニューゲーム'));
    fireEvent.click(button('この設定で始める'));
    await screen.findByRole('region', { name: '舞台' }, { timeout: 30_000 });
    fireEvent.click(button(/TACTICS/));
    await screen.findByRole('region', { name: 'ゲームプラン' });
    expect(screen.getByText(/^W1 (ホーム|アウェイ) 相手：/)).toBeTruthy();
    expect(screen.getByText(/^守備傾向：.+ブリッツ \d+%/)).toBeTruthy();
    const runShare = () =>
      Number(/ラン (\d+)%/.exec(screen.getByText(/^攻撃：ラン/).textContent!)![1]);
    const before = runShare();
    fireEvent.change(screen.getByRole('slider', { name: 'ラン/パス' }), {
      target: { value: '70' },
    });
    await waitFor(() => expect(runShare()).toBeLessThan(before - 5));
    // The QB spy and the shadow, then save as the plan for this opponent.
    // T12-16: pickers (a sheet of choices); the first one after 「OFF」.
    const pickSecond = (label: string) => {
      fireEvent.click(pickerButton(label));
      const choice = within(screen.getByRole('radiogroup', { name: label })).getAllByRole('radio')[1]!;
      const text = choice.textContent!;
      fireEvent.click(choice);
      expect(pickerValue(label)).toBe(text);
    };
    pickSecond('QBスパイ');
    pickSecond('CBシャドー');
    // The settings with a few choices are switches.
    const tempo = screen.getByRole('radiogroup', { name: 'テンポ' });
    fireEvent.click(within(tempo).getByRole('radio', { name: 'Hurry' }));
    fireEvent.click(button(/戦用に保存$/));
    await screen.findByText('保存しました。');
    const rows = await store.executor.query(
      `SELECT g.plan_json, o.abbr FROM gameplans g JOIN teams t ON t.team_id = g.team_id
         JOIN teams o ON o.team_id = g.opponent_team_id WHERE t.abbr = 'PCE'`,
    );
    expect(rows).toHaveLength(1);
    const saved = JSON.parse(String(rows[0]!['plan_json']));
    expect(saved.plan.passRatio).toBe(70);
    expect(saved.defensePlan.qbSpy).toMatch(/\S/);
    expect(saved.defensePlan.cbShadow).toMatch(/\S/);
    expect(saved.plan.tempo).toBe('HURRY');
    expect(screen.getByText(/戦用のプランを表示しています。$/)).toBeTruthy();
    // The coach's advice applies to the plan (not saved until asked).
    const apply = button('推奨を適用') as HTMLButtonElement;
    if (!apply.disabled) {
      fireEvent.click(apply);
      expect(screen.getByText('推奨を適用しました（まだ保存していません）。')).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('tab', { name: '相手スカウティング' }));
    await screen.findByRole('region', { name: '相手スカウティング' });
    expect(screen.getByText('主要選手')).toBeTruthy();
    expect(screen.getByText(/^\d+%（3rd down \d+%）$/)).toBeTruthy();
  }, 60_000);

  it('watches the next game: halftime, the second half, the final score (T3-09c)', async () => {
    const { store } = await setup();
    fireEvent.click(button('ニューゲーム'));
    fireEvent.click(button('この設定で始める'));
    await screen.findByRole('region', { name: '舞台' }, { timeout: 30_000 });
    fireEvent.click(button('チームの状況'));
    const next = await screen.findByRole('region', { name: '次の試合' });
    const week = /第(\d+)週/.exec(next.textContent!)![1];
    // T4-01: the game can be watched in its own turn (T6-03: from O1 through the off-season and the preseason to week 1).
    expect(screen.queryByRole('button', { name: '観戦する' })).toBeNull();
    for (let i = 0; i < 9; i++) {
      fireEvent.click(screen.getByRole('button', { name: /^次へ進む/ }));
      await waitFor(() =>
        expect(screen.getByRole('status').textContent).toContain('試合を行いました'),
      );
      await waitFor(() =>
        expect(
          (screen.queryByRole('button', { name: /^次へ進む/ }) as HTMLButtonElement | null)
            ?.disabled ?? false,
        ).toBe(false),
      );
    }
    fireEvent.click(await screen.findByRole('button', { name: '観戦する' }));
    // 「今日の鍵」 first (T20-01): the coach's card.
    fireEvent.click(await screen.findByRole('listitem', { name: /コーチの推奨/ }, { timeout: 30_000 }));
    await screen.findByRole('region', { name: '試合観戦' }, { timeout: 30_000 });
    // Autosaved at each new turn and before the game (docs/02 §13): the three slots rotate.
    expect((await store.list()).filter((s) => s.slot.startsWith('auto'))).toHaveLength(3);
    fireEvent.click(button('結果だけ見る'));
    const half = await screen.findByRole('region', { name: 'ハーフタイム' });
    expect(half.textContent).toMatch(/相手の守備：.+ブリッツ \d+%/);
    // The commentary and 「このプレー」 with 「なぜ？」.
    // T12-06: the key plays only; all of them behind 「全文」.
    const log = screen.getByRole('region', { name: '実況' });
    const keyOnly = log.querySelectorAll('li').length;
    fireEvent.click(within(log).getByRole('button', { name: '全プレー' }));
    expect(log.querySelectorAll('li').length).toBeGreaterThan(40);
    expect(log.querySelectorAll('li').length).toBeGreaterThan(keyOnly);
    expect(screen.getByRole('region', { name: 'このプレー' }).textContent).toContain('なぜ？');
    fireEvent.click(button('後半へ'));
    const final = await screen.findByRole('region', { name: '試合終了' }, { timeout: 30_000 });
    expect(final.textContent).toMatch(/(勝利！|敗戦|引き分け)/);
    // T11-11: the result as a band at the top of the card.
    expect(final.querySelector('.final-banner .final-result')).toBeTruthy();
    expect(final.textContent).toContain('今週のほかの試合');
    // The result (T3-10), then the schedule.
    fireEvent.click(button('試合結果を見る'));
    const report = await screen.findByRole('region', { name: '試合結果' }, { timeout: 30_000 });
    expect(report.textContent).toMatch(/勝因・敗因/);
    expect(
      screen.getByRole('region', { name: 'チーム統計' }).querySelectorAll('.ds-rowcard'),
    ).toHaveLength(14);
    expect(
      screen.getByRole('region', { name: 'ドライブチャート' }).querySelectorAll('.ds-rowcard').length,
    ).toBeGreaterThan(10);
    expect(
      screen.getByRole('region', { name: 'キープレー（なぜ？付き）' }).querySelectorAll('li')
        .length,
    ).toBeGreaterThan(3);
    fireEvent.click(button('日程に戻る'));
    const sched = await screen.findByRole('region', { name: '日程と結果' });
    expect(sched.textContent).toMatch(/[○●△] \d+-\d+/);
    expect(screen.getAllByRole('button', { name: '結果を見る' })).toHaveLength(1);
    fireEvent.click(button(/DASHBOARD/));
    await screen.findByRole('region', { name: '舞台' }, { timeout: 30_000 });
    fireEvent.click(button('チームの状況'));
    const after = await screen.findByRole('region', { name: '次の試合' });
    expect(/第(\d+)週/.exec(after.textContent!)![1]).toBe(String(Number(week) + 1));
  }, 90_000);
});

describe('a worker that cannot load (T10-01)', () => {
  afterEach(cleanup);

  it('the waiting jobs fail and the screen says so with a reload button, instead of 「リーグを作っています…」 for ever', async () => {
    const store = browserSaveStore(await sqlJs);
    // A worker whose script never answers, then fails to load.
    const dead = new (class extends EventTarget {
      postMessage() {}
      terminate() {}
    })();
    render(<App makeStore={() => Promise.resolve(store)} makeWorker={() => dead as unknown as Worker} now={() => '2027-03-01T10:00:00.000Z'} />);
    fireEvent.click(await screen.findByRole('button', { name: 'ニューゲーム' }));
    fireEvent.click(button('この設定で始める'));
    await screen.findByText('リーグを作っています…');
    act(() => void dead.dispatchEvent(new Event('error')));
    const box = await screen.findByRole('alertdialog', { name: '計算の準備に失敗しました' });
    expect(box.textContent).toContain('再読み込み');
    expect(screen.getByRole('button', { name: '再読み込み' })).toBeTruthy();
    // T11-06: the raw error is folded away, not in the open.
    const detail = box.querySelector('details.worker-detail') as HTMLDetailsElement;
    expect(detail.open).toBe(false);
  });
});
