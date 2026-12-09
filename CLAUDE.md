# CLAUDE.md — PROJECT ÉTOILE

アメリカンフットボールのプロチームを経営し、成人女性選手を獲得・育成するスポーツ経営シミュレーション。
試合はプレー単位の自動シミュレーション。フランス語の語彙学習が育成と結びつく。

**技術スタック（確定）**：Tauri 2 ＋ React ＋ TypeScript ＋ SQLite。pnpm workspaces のモノレポ。
ゲームのロジックはすべてTypeScriptの純粋なパッケージ（`packages/engine` `core` `learning`）。Rust（`apps/desktop/src-tauri`）はSQL実行・ファイル・画像処理・独自プロトコルだけの薄い層にする。

## 仕様の正（Source of Truth）

**`docs/` の設計書が仕様。** 実装前に該当する節を読むこと。

| 文書 | 内容 |
|---|---|
| `docs/README.md` | 目次と読む順序 |
| `docs/01_analysis.md` | ブリーフの分析、ラベルの意味（【確定】【方針】【仮決定】【提案】） |
| `docs/02_gdd.md` | ゲーム全体のルール |
| `docs/03_football_engine.md` | 試合エンジン（最重要） |
| `docs/04_players_abilities.md` | 能力値・特殊能力 |
| `docs/05_balance.md` | バランスと検証方法 |
| `docs/06_ui_ux.md` | 画面仕様 |
| `docs/07_tech_architecture.md` | 技術構成 |
| `docs/08_data_model.md` | DB・データ構造 |
| `docs/09_roadmap.md` | タスク一覧（T0-01〜） |
| `docs/10_open_decisions.md` | 未決定の論点（D-01〜） |
| `docs/11_art_pipeline.md` | キャラクター画像のインポート・自動生成肖像 |
| `docs/12_assets.md` | 背景・BGM・ジングル・演出動画のアセット基盤（ADR-009） |

- 設計書と実装が食い違う、または設計書に穴がある場合は、**実装する前に指摘して確認を求める**。
- 仕様を変えたら、同じ変更で設計書を更新する。大きな判断は `docs/adr/` に記録。
- 【確定】の事項はユーザーの承認なしに変えない。

## 絶対に守るルール

1. **決定論**：`packages/engine` では `Math.random`・`Date`・`Math.exp/log/pow` を使わない。乱数は引数の `rng`（PCG32）のみ、数学は `dmath`。オブジェクトの列挙順に依存しない（IDでソート）。
2. **純粋性**：`packages/engine`・`packages/core`・`packages/learning` はDOM・Node API・DBに依存しない。`core` はリポジトリIF経由で保存する。
3. **係数の外出し**：エンジンの数値は `content/balance.json` から読む。コードに直書きしない。
4. **能力はデータ**：特殊能力は `content/abilities/*.json`。能力ごとの if 文をエンジンに書かない。フック点と修正子オペレーション（`docs/03` §5.4）だけで表現する。
5. **相性をコードに書かない**：戦術相性の表で結果を補正しない。仕組み（ゾーン責任度・ボックス人数など）から出す。
6. **説明可能性**：確率は `Prob` で組み立て、寄与を `FactorLog` に記録する。
7. **実況の乱数は別ストリーム**：文言を変えても試合結果が変わらないように。
8. **外部APIなし**：実行時のネットワーク通信をしない。画像生成AIもゲームからは呼ばない（プロンプト文の作成とコピーのみ）。
9. **学習の報酬は客観採点のみ**：期限前のカードは0ポイント。
10. **ユーザー画像はリポジトリに入れない**：インポートされた画像は `<ユーザーデータ>/art/` に置くユーザーデータ。テスト用の画像はダミーを自作する。

## TypeScriptの書き方（Nodeで直接実行するため）

- Node 22.18以降は `.ts` を型除去でそのまま実行する。**`erasableSyntaxOnly`**：`enum`・`namespace`・コンストラクタ引数プロパティは使わない（`enum` の代わりに `as const` のオブジェクトと文字列リテラル型）。
- 相対importは拡張子付き（`import { Pcg32 } from './pcg32.ts'`）。
- 純TSパッケージのテストは `node:test` と `node:assert/strict`（依存なし）。UIのテストだけVitest。

## 開発の進め方

- タスクは `docs/09_roadmap.md` のID単位。ブランチ名・コミットに含める（例：`feat/T1-07-man-separation`）。
- **テストを先に書く**（特にエンジン）。単体テストは固定シードで。
- エンジンの挙動を変えたら：`pnpm test`（黄金テスト含む）→ 必要なら `pnpm m2-check`（KPIの判定）と `pnpm calibrate`（能力なしの比較）。黄金テストを更新するときはエンジン版数を上げ、理由をコミットに書く。
- 1タスクで複数の大きな変更を混ぜない。

## コマンド（Phase 0で整備）

```bash
pnpm install
pnpm test               # 全パッケージの単体・ルール・黄金テスト（node:test）
pnpm typecheck          # tsc --noEmit
pnpm golden:update      # ENGINE_VERSION を上げたあと黄金テストを更新
pnpm check:forbidden    # engine内の禁止API（Math.random, Date, Math.exp など）の検出
pnpm content:lint       # コンテンツJSONのスキーマ・相互参照チェック
pnpm m2-check           # 生成リーグ30シーズンのKPI判定（ADR-003）、M2の確認
pnpm calibrate          # 標準ロスター2,000試合のKPI（能力なしの比較用）
pnpm matchup            # 戦術相性の行列
pnpm strength-curve     # 戦力差ごとの勝率曲線
pnpm sensitivity <key>  # 係数±10%のKPI感度
pnpm ep-table           # 期待得点表の生成（content/ep_table.json）
pnpm ability-ab <id>    # 能力のA/Bテスト
pnpm ovr-vs-ability     # OVR80・能力なし vs OVR75・Elite（スキーム別）
pnpm season [--seed 1]  # ヘッドレスで1シーズン（--seasons N で集計）
pnpm league-gen         # 生成24球団を content/league.json に（--check で一致の確認）
pnpm bench              # 性能：1試合・1週・1シーズン（--workers N）
pnpm test:ui            # デスクトップ UI の Vitest（pnpm check に含む）
pnpm layout-check       # 縦（390×844）と横（1280×800）、iPhone の縦3機種で主要画面が崩れないか。iPhone は横のはみ出しなし・44px・ホーム／イベント・会話／試合の観戦／単語の出題中が1画面を判定、ほかの画面の縦スクロールは可（Playwright、T6-06・T8-03・T10-10・T12-18）
pnpm ui-shots --round N # UI の自己点検のスクリーンショット（3機種・全画面、docs/reports/ui-review/、T11-00）
pnpm test:rust          # Rust（src-tauri）の単体テスト（Rust が要る）
pnpm league-sim --seasons 30
pnpm event-sim [--seasons 3]  # イベントの発生数・未読の割合・キャラの偏り（T6-09、docs/05 §13）
pnpm highlights [--seeds 2]   # 1試合の見どころの数（T20-02、docs/05 §14 KPI7）
pnpm taps-week [--weeks 10]   # 1週あたりのタップ数（T22-08、記録だけ、docs/05 §14）
pnpm tauri dev          # デスクトップアプリ（Phase 3〜）
```

## コーディング規約

- TypeScript strict。`any` 禁止（やむを得ない場合は理由をコメント）。
- 能力値コードは `docs/04` §2 の3文字コード（`SPD`, `DAC` など）をそのまま型にする。
- ゲーム内の表示文字列は `ja` の辞書ファイルに置く（コードに日本語を直書きしない）。
- 公開関数にはJSDocで「参照した設計書の節」を書く（例：`/** @see docs/03 §6.4 */`）。

## 完了の定義

- `pnpm test` `pnpm typecheck` `pnpm check:forbidden` が通る（新しい挙動にはテストがある）
- `pnpm content:lint` が通る
- 設計書との差分がない（あれば設計書も更新済み）
- エンジンの変更なら、KPIがレンジ内（`docs/03` §14.1。判定は生成リーグ＝`pnpm m2-check`、ADR-003。T2-15 までは T2-13 の値より悪化させない。32チーム化の T2-21 の後は T2-21 の値を基準にする、ADR-004。T2-15 の後はユーザーの判断で T2-15 の値（`docs/calibration/T2-15.md`）を基準にし、そこで目標の外に残った5つ（プレー数・1試投・10yd以上のラン・3rd down・レッドゾーン）は T1-24b・T2-22 で扱うまで、その値より悪化させない。T4-18 以降、試合の KPI は `pnpm league-sim` の2年目以降の値で判定する、ADR-007）

## やらないこと

- 22人の座標・物理シミュレーション（`docs/03` §0.2）
- 実在のNFL・球団・選手・ロゴの使用
- 設計書にない大きな機能の追加（提案はしてよい）

## 自動で進めるときのルール

- docs/09 のタスクを順に、1タスク＝1ブランチ＝1PR で進める。確認を待たずに次へ進んでよい。
- 細かい判断は自分で決め、PR の説明と設計書（大きければ ADR）に「判断」として残す。
- 次の場合だけ作業を止めて、ユーザーに確認する。
  1. 【確定】の事項を変える必要がある。
  2. 遊び方が変わる大きな仕様で、設計書にない、または設計書と矛盾する（docs/10 の未決定事項を決める必要があるときも）。
  3. 完了の定義を満たせず、別のやり方を2回試しても解決しない。
  4. KPI のトレードオフで、どれかを大きく目標外に出さないと進めない
     （直前の値から少しの悪化で、後のタスクで扱えるなら、その旨を記録して進めてよい）。
  5. 外部への公開、課金、リポジトリの設定の変更。
- 完了の定義をすべて満たしたら、自分の PR を main にマージしてよい。満たさないときはマージせず、
  PR に理由を書いて止まる。
- マージしたら README の進捗表を更新してから、次のタスクに進む。
- 長い計算（m2-check の多シーズンなど）は、タスクの最後に1回だけ。途中はシーズン数を減らして速く回す。
- git の操作（ブランチ、コミット、push、PR、マージ）はすべて自分で行う。
