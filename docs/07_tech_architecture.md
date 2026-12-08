# 07 技術アーキテクチャ

> 【確定 2026-12-01】技術スタックは **Tauri 2＋React＋TypeScript＋SQLite**（D-07）。§2は判断時の比較の記録として残す。
> 【重要な希望】外部APIの利用料金を避ける。ローカル・オフラインで主要機能が動く。外部AI APIを必須にしない。

---

## 1. ゲームの性質から導いた技術要件

| # | 要件 | 理由 |
|---|---|---|
| R1 | UI（表・フォーム・グラフ・ドラッグ）の実装が容易 | 画面の大半は管理画面。3D表現は不要 |
| R2 | ヘッドレスで大量の試合を高速に回せる | キャリブレーション（数千試合）、AI同士の試合、長期シミュレーション |
| R3 | 決定論（同じシード→同じ結果）をMac/Windowsで保証 | 再現性・黄金テスト |
| R4 | 大量の構造化データを扱える | 400人規模の選手、年間7,000超のプレー記録、数十年の歴史 |
| R5 | ローカル保存・オフライン | 要望 |
| R6 | Mac（M4）とWindows（3060 Ti）の両方で開発・実行 | 所有環境 |
| R7 | Claude Codeでの開発と相性が良い | テキストで完結するコード・設定・テスト。GUIエディタ依存が少ない |
| R8 | 2D表現（カード、立ち絵、簡単なアニメーション） | キャラクターと試合の図解 |
| R9 | 将来のスマホ展開の余地 | 学習コンパニオン（D-08） |

---

## 2. 候補の比較

評価：◎ 非常に良い ／ ○ 良い ／ △ 課題あり ／ × 不向き

| 観点 | Electron＋React＋TS | Tauri 2＋React＋TS | Godot 4（GDScript/C#） | Unity（C#） |
|---|---|---|---|---|
| 2D/3D表現 | ○（2DはCanvas/SVG/CSSで十分、3Dは不要） | ○ | ◎ | ◎ |
| UIの実装容易性 | ◎（Web技術。表・フォームが圧倒的に楽） | ◎ | △（Controlノードで可能だが、大量の表・フォームは手間） | △ |
| 大量データ管理 | ◎（SQLite＋同期API） | ○（SQLiteはプラグイン経由・非同期IPC） | △（SQLiteはアドオン） | ○ |
| 長期シミュレーション性能 | ○（V8で十分高速。1試合 数ms〜数十ms見込み） | ○ | ○ | ◎ |
| ローカル保存・オフライン | ◎ | ◎ | ◎ | ◎ |
| Mac/Windows開発・実行 | ◎ | ◎ | ◎ | ○ |
| 決定論（R3） | ◎（両OSで同じV8） | △（MacはWebKit、WindowsはChromium系で、Math関数の結果が微小に異なりうる） | ○ | ○ |
| ビルド・配布 | ○（サイズ大：100MB超） | ◎（小さい） | ◎ | ○ |
| Claude Codeとの相性 | ◎（TS/React/テストはAI支援の最も得意な領域。全てテキスト） | ○（Rust部分が増えると難度上昇） | ○（.tscnはテキストだがレイアウト調整はエディタ前提） | △（シーン・プレハブがエディタ依存） |
| 開発・保守コスト | ◎（ユーザーに既存経験あり） | ○ | ○ | △ |
| スマホ展開（R9） | △（別途Capacitor等） | ○（iOS/Android対応） | ○ | ○ |

**決定（2026-12-01）：Tauri 2＋React＋TypeScript＋SQLite。**（比較時の推奨はElectronだったが、ユーザーがTauriを選択）

Tauriを選んだことによる設計上の帰結：

| 課題 | 対応 |
|---|---|
| MacはWKWebView（JavaScriptCore）、WindowsはWebView2（V8）で、JSエンジンが異なる | エンジン内の数学は自前の `dmath` を**必須**とし、黄金テストをV8（Node）とJavaScriptCore（BunまたはPlaywrightのWebKit）の両方で実行する（§5） |
| Rustが加わる | **Rust側は薄く保つ**：SQLの実行、ファイル操作、画像の縮小・変換、独自プロトコル、ダイアログだけ。ゲームのロジックはすべてTypeScript（§3.3） |
| SQLiteをWebViewから直接使えない | Rust側に汎用の「SQL実行器」コマンドを置き、TS側のリポジトリ実装から呼ぶ。テスト・ツールではNode 22の `node:sqlite` で同じインターフェースを実装する |
| TauriのWebDriverテスト（tauri-driver）はmacOS非対応 | UIのE2EはViteの開発サーバーに対してPlaywrightで実行（IPCはモック）。Windowsでの実機E2Eは任意 |
| 利点 | 配布物が小さい。将来の学習用スマホコンパニオン（D-08）をTauriのモバイル対応で作れる |

- エンジンとゲームロジックは**UIフレームワークに依存しない純粋なTypeScriptパッケージ**のまま。Nodeでヘッドレス実行でき、キャリブレーションや長期シミュレーションはこれまでどおり。

---

## 3. 構成

### 3.1 リポジトリ構成（pnpm workspaces のモノレポ）

```
project-etoile/
├─ CLAUDE.md                     # Claude Code向けの開発ルール
├─ docs/                         # 本設計書一式、ADR、キャリブレーション記録
├─ packages/
│  ├─ engine/                    # ② Football Simulation Engine（純TS・依存なし）
│  │   ├─ src/rng/               # PCG32、決定論的数学（§5）
│  │   ├─ src/state/             # GameState、ルール、時計
│  │   ├─ src/resolve/           # pass/ run/ special/ penalty/
│  │   ├─ src/ai/                # コーチAI
│  │   ├─ src/abilities/         # フック・修正子パイプライン
│  │   └─ src/record/            # PlayRecord、統計、実況テキスト
│  ├─ core/                      # ① Game Core（純TS）
│  │   ├─ src/players/           # ③ 選手（生成・成長・加齢）
│  │   ├─ src/characters/        # ③ キャラクター
│  │   ├─ src/team/              # ④ ロースター・デプス・プラン・練習
│  │   ├─ src/league/            # ⑤ 日程・順位・プレーオフ・表彰・ドラフト・FA・トレード・AI GM
│  │   ├─ src/development/       # ⑥ 練習・成長
│  │   ├─ src/economy/           # ⑦ 財務・契約・施設
│  │   └─ src/week/              # 週進行のオーケストレーション（リポジトリIF経由で保存）
│  ├─ learning/                  # ⑥ SRS・採点・報酬（純TS）
│  ├─ content/                   # Zodスキーマ＋型＋読み込み（JSON本体はルートの content/）
│  └─ persistence/               # ⑨ SQLスキーマ・マイグレーション（SQLファイル）・TSのリポジトリ実装（SQL実行器IF経由）
├─ apps/
│  ├─ cli/                       # ヘッドレスのシーズン実行（`pnpm season`、T1-26。Node）
│  └─ desktop/                   # ⑧ Tauri 2アプリ
│      ├─ src/                   #    React UI（Vite）＋ Web Worker（core/engineを実行）
│      └─ src-tauri/             #    Rust：SQL実行器・ファイル・画像処理・独自プロトコル
├─ content/                      # 同梱コンテンツJSON（`08` §12）
├─ tools/                        # calibrate / matchup / ability-ab / ovr-vs-ability / league-sim / sensitivity / ep-table / content-lint
└─ assets/                       # 画像・音声（Git LFS）
```

### 3.2 依存関係のルール

```
apps/desktop ──▶ core ──▶ engine ──▶ content(型のみ)
      │            │
      └──▶ persistence ──▶ core（リポジトリIFの実装）
tools ──▶ core / engine / content
learning ──▶ （依存なし）
```
- `engine` は他のどのパッケージにも依存しない（コンテンツは型と、呼び出し側から渡されるデータとして受け取る）。
- `core` はDBを直接触らない。リポジトリのインターフェースを定義し、`persistence` が実装する。
- ブリーフ §15.4 の9領域は上記の①〜⑨に対応。

### 3.3 プロセス構成（Tauri 2）

| 層 | 役割 |
|---|---|
| WebView（UIスレッド） | React UI。Workerとの中継、Tauri IPC（`invoke`）の呼び出し |
| Web Worker | `core`・`engine`・`learning` を実行（週進行、全試合のシミュレーション、成長、AI GM）。UIを固めない |
| Rust（Tauriコア） | SQLite実行器（rusqlite、バッチを1トランザクションで実行）、セーブファイルの管理・バックアップ、画像の縮小・変換（imageクレート）、独自プロトコル `etoile-art://`、ファイル選択ダイアログ |

- Web WorkerからTauriのIPCは直接呼べない前提で、**UIスレッドが中継**する（Phase 3の最初に要検証）。
- DBへの書き込みは、週進行の結果をWorker内で溜めて**1回のバッチ（1トランザクション）**で送る。IPCの往復を1週あたり数回に抑える。
- 自チームの試合：Workerが前半をシミュレートし `PlayRecord` を渡す → UIがアニメーション表示 → ハーフタイムで一時停止 → 修正したプランで後半をシミュレート（`createMatch/step` API）。
- 他チームの試合：一括シミュレートして結果だけ保存。
- **worker が読み込めないとき（T10-01、ADR-015）**：シミュレーションの worker の `error`・`messageerror` で、待っているジョブをすべて `WorkerBrokenError` で失敗にし、以後のジョブもすぐ失敗にする。画面は「計算の準備に失敗しました」と再読み込みのボタンだけを出す。試合の worker（`matchPool`）は `messageerror` でも `error` と同じくその場の計算に切り替える。

```ts
// packages/persistence が依存する唯一のDBインターフェース
interface SqlExecutor {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  execBatch(statements: { sql: string; params?: unknown[] }[]): Promise<void>; // 1トランザクション
}
// 実装：TauriSqlExecutor（invoke('db_query' / 'db_exec_batch')）／ NodeSqliteExecutor（node:sqlite。テスト・ツール用）
```

**実装（T3-01）**：
- `apps/desktop`：React＋Vite。`src/worker/sim.worker.ts` が core・engine を動かす（コンテンツは Vite が JSON を文字列としてワーカーに同梱し、`loadContent` で読み込む）。表示文字列は `src/i18n/ja.json`。UI のテストは Vitest（`pnpm test:ui`、`pnpm check` に含む）。Node 25 から Node 自身の Web Storage が既定で有効になり、`--localstorage-file` が無いとメソッドの無い `localStorage` が jsdom のものを上書きするため、Vitest のテストのプロセス（forks）は `--no-experimental-webstorage` で起動する（`apps/desktop/vite.config.ts`）。
- 中継：ワーカーの DB 呼び出しは `workerSqlExecutor` が UI スレッドへメッセージで送り、UI の `relaySql` が実際の実行器（Tauri の `invoke`）で実行して返す（`src/ipc/`）。ブラウザだけで動かすとき（`pnpm --filter @etoile/desktop dev`）は DB なし（T3-02 で用意する）。
- Rust（`src-tauri`）：`game_open`（アプリのデータフォルダの `saves/current.db` を開く。`fresh` で空にする。T3-03 で `db_open` から置き換え）・`save_write`／`save_load`／`save_list`／`save_delete`（スロット、`02` §13 の実装メモ）・`db_query`（列名→値の行）・`db_exec_batch`（1トランザクション）。値は null・整数・実数・文字列・バイト列（数の配列）。`PRAGMA foreign_keys = ON`・WAL。単体テストは `pnpm test:rust`。
- ブラウザだけで動かすとき（`vite` の開発サーバー・Playwright・Vitest）は、Tauri の代わりに sql.js（WebAssembly の SQLite、`apps/desktop/src/save-slots/browser-store.ts`）を同じ SqlExecutor として使う。セーブはメモリ上だけ。ワーカーのジョブ（`src/worker/jobs.ts`）はテストではそのまま同じスレッドで動かす。
- `packages/persistence`：`SqlExecutor` の型（T3-02 でスキーマ・マイグレーション・リポジトリ）。
- 「ワーカーから IPC を直接呼べない」前提の確認は Mac で行う（`docs/mac-checks.md`）。

---

## 4. 主要ライブラリ（候補）

| 用途 | 候補 | 備考 |
|---|---|---|
| 言語 | TypeScript（strict） | |
| パッケージ管理 | pnpm workspaces | |
| UI | React＋Vite | |
| 状態管理（UI） | Zustand | ゲーム状態の正はDB。UIはキャッシュのみ |
| 表 | TanStack Table（仮想スクロール） | ロースター、選手検索 |
| グラフ | Recharts または visx | |
| スタイル | Tailwind CSS または CSS Modules | |
| アプリ基盤 | Tauri 2（プラグイン：dialog、fs） | Rust側は薄く保つ |
| DB（アプリ） | rusqlite（SQLite同梱ビルド）を自前コマンドで公開 | 代案：tauri-plugin-sql |
| DB（テスト・ツール） | `node:sqlite`（Node 22の組み込み） | 依存パッケージ不要 |
| クエリ | 素のSQL＋型付きリポジトリ（必要ならKysely） | マイグレーションはSQLファイル |
| 画像処理 | imageクレート（Rust） | 縮小・切り抜き・WebP変換（`11` §7.2） |
| TypeScriptの実行 | Node 22.18以降の型除去（`.ts` を直接実行） | `erasableSyntaxOnly`（enum・namespace・引数プロパティ禁止）、import は `.ts` 拡張子付き |
| データ検証 | Zod | コンテンツJSON・balance.json・セーブの読み込み時 |
| SRS | ts-fsrs 5.4.2（FSRSのTypeScript実装） | MIT、依存なし。6.x は Node 24 以上なので 5.x（T5-02） |
| テスト | 純TSパッケージは `node:test`（依存なし）（プロパティテストは自作の `forAll`。`03` §14.3）、UIはVitest、E2EはPlaywright（Vite開発サーバー＋IPCモック） | |
| 多言語 | i18next | 日本語を基本、英語は将来 |
| 配布 | `tauri build` | Mac（.app／dmg）、Windows（NSIS／MSI） |
| 音声生成（開発時のみ） | オフラインのニューラルTTS（例：Piper）。`pnpm tts-build`（T5-06） | ビルド時に音声ファイルを生成して同梱。音声モデルごとのライセンスを要確認（D-11）。T5-06 の時点では同梱0件で、OS の音声合成だけ（`02` §10.9） |

> 具体的なバージョンは Phase 0 で最新の安定版を確認して固定する。

---

## 5. 決定論の実装方針

1. **乱数**：PCG32を自前実装（`packages/engine/src/rng`）。`Math.random` は使用禁止（lintで検出）。
2. **数学関数**：`Math.exp / log / pow / sin / cos` の結果はJSエンジン間で最終桁が異なりうる。TauriではMac（JavaScriptCore）とWindows（V8）でエンジンが違うため、**エンジン内では自前の `dmath`（exp/log/正規乱数/指数乱数）を必ず使う**。四則演算と `Math.sqrt`・`Math.floor`・`Math.abs`・`Math.min/max`・`Math.imul` はIEEE 754・仕様で結果が決まっているので使ってよい。
3. **反復順序**：`Object.keys` や `Map` の列挙順に依存しない。選手リストは常にID順で処理。
4. **時刻**：エンジン内で `Date` を使わない。
5. **浮動小数の記録**：統計の集計はプレーごとの整数ヤードで行う。
6. **検証**：黄金テストを V8（Node）と JavaScriptCore（Bun、またはPlaywrightのWebKitでエンジンを実行）の両方で回し、checksumの一致を確認する。加えてMac・Windowsの実機アプリでも確認（Phase 1・Phase 3の完了条件）。

---

## 6. データ保存

| データ | 保存先 | 理由 |
|---|---|---|
| ゲームの進行（選手・試合・契約…） | セーブスロットごとのSQLite（`saves/<slot>.etoile`） | トランザクション、検索、長期記録 |
| 学習データ（カード・復習履歴・ポイント財布） | 共通の `learning.db`【提案 D-16】 | 学習成果はゲームのやり直しで消さない |
| ゲームコンテンツ（フォーメーション、プレー、ルート、能力、名前、語彙） | アプリ同梱のJSON（読み取り専用） | Claude Codeで編集・レビューしやすい。版数管理 |
| ユーザーがインポートした画像 | `<ユーザーデータ>/art/`（原本・縮小版）と共通の `art.db` | セーブ間で共有。リポジトリ・配布物には含めない（`11` §7） |
| 設定 | `settings.json` | |
| 画像・音声 | アプリ同梱ファイル | |

詳細なテーブル設計は `08`。

---

## 7. アセット管理

| 種類 | 形式 | 方針 |
|---|---|---|
| 自チーム・固有キャラの画像 | ユーザーがインポート（PNG/JPEG/WebP）→ 表示用にWebPへ縮小 | 同梱しない。ユーザーデータ扱い（`11`） |
| 自動生成肖像 | レイヤー分けしたSVGパーツ（同梱） | 顔型・目・眉・口・髪（前後）・肌色・ユニフォームを合成。チームカラーは色置換（`11` §6） |
| UIアイコン・能力アイコン | SVG | |
| チームロゴ | SVG | 独自デザイン（実在チームのロゴは使わない） |
| 音声（語彙・例文） | Opus/OGG | ビルド時生成。`audio/fr/<itemId>.ogg` |
| ライセンス台帳 | `assets/LICENSES.md` | 素材ごとの出所・ライセンス・クレジットを記録 |

- バイナリは Git LFS で管理。
- アート制作の方式は決定済み（D-10）：自チーム等はユーザーが画像生成AIで作成してインポート、他チームは自動生成。詳細は `11`。

---

## 8. ビルド・配布

- 開発：`pnpm tauri dev`（Viteのホットリロード＋Rustの再ビルド）。
- 必要な環境：Rust（rustup）。Mac：Xcode Command Line Tools。Windows：Microsoft C++ Build Tools と WebView2（Windows 11は標準搭載）。
- 配布：`pnpm tauri build` で Mac（Apple Silicon）とWindowsのインストーラ。個人利用ならコード署名は任意。
- 自動アップデートは不要（オフライン前提）。
- **実装（T7-07、判断）**：配布ビルドはユーザーが手元の Mac・Windows で `pnpm tauri build` で作る（クラウドの macOS・Windows のランナーは使わない。署名・公証なし）。Mac は .app と .dmg（Apple Silicon、macOS 11 以降）、Windows は NSIS のインストーラ（管理者の権限なし・自分のユーザーに入れる、日本語）。設定は `tauri.conf.json`（共通、版 1.0.0）と `tauri.macos.conf.json`・`tauri.windows.conf.json`（OS ごと。Tauri が自動で重ねる）。前提・手順・データの置き場所（`app_data_dir` の `saves/`・`learning.db`・`art/`）・移行・v1.0 の完了条件は `docs/release.md`、起動の確認は `docs/mac-checks.md`。
- **データの受け渡し（T8-02、ADR-012）**：Rust の `transfer_*`（`src-tauri/src/transfer.rs`）。`<ユーザーデータ>/transfer/` に、画像のまとめ zip（`zip` クレート、`deflate-flate2-zlib-rs`＝純 Rust、画像は無圧縮で格納）・セーブ・learning.db（`VACUUM INTO`）を書き出し、そこから読み込む。アプリで選んだファイルは先にそのフォルダへ写してから読む（大きな zip を WebView のメモリに置かない。選べるのは 300MB まで）。読み込む前に SQLite の見出し・`quick_check`・表の有無を確かめる。画面は `src/transfer/`。
- **iPhone（T8-01、ADR-012）**：Tauri 2 の iOS ターゲット。ユーザーの Mac で `pnpm tauri ios init` → `pnpm tauri ios dev`（無料の Apple ID の Personal Team で署名、7日ごとに入れ直し）。設定は `tauri.ios.conf.json`（識別子 `app.etoile.ios`、iOS 16.4 以降）と `Info.ios.plist`（「ファイル」アプリに見せる `UIFileSharingEnabled`・`LSSupportsOpeningDocumentsInPlace`、向き）。ユーザーデータは iOS では `Documents`（Rust の `paths::user_data_dir`。デスクトップは `app_data_dir`）。手順は `docs/ios.md`。
- CI（任意）：GitHub Actions でエンジンの単体テスト・黄金テストを macOS と Windows のランナーで実行（決定論の確認）。

---

## 9. テスト戦略

| 層 | ツール | 内容 |
|---|---|---|
| エンジン | `node:test`（プロパティテストは自作の `forAll`） | 単体・ルールシナリオ・不変条件・黄金テスト（`03` §14.3）。黄金テストはJavaScriptCoreでも実行 |
| コア | `node:test` | 成長、契約、ドラフト、AI GM、日程、順位、財務の単体テスト。週進行の統合テスト（メモリ上のリポジトリ） |
| 学習 | `node:test` | 採点、FSRS連携、報酬計算、日次上限、日付の巻き戻し |
| 永続化 | `node:test`＋`node:sqlite`（一時DB）、Rust側は `cargo test` | マイグレーション、往復（保存→読込で同一）、SQL実行器 |
| UI | Vitest（部品）、Playwright（Vite開発サーバー＋IPCモック） | 主要動線：ニューゲーム→1週進行→試合観戦→セーブ→ロード |
| バランス | tools/ | `05` §2 のレポート（CIではなく手動・夜間） |

---

## 10. パフォーマンス目標

| 項目 | 目標（M4、ヘッドレス） |
|---|---|
| 1試合のシミュレーション | 80ms未満（ADR-004。T2-14 の後で約280ms → T2-17 で約73ms。能力・連携のある生成リーグの試合は約175ms） |
| 週進行（16試合＋成長＋AI GM＋保存） | 1.5秒未満（週の試合は互いに独立なので Worker で並列に回してよい。試合ごとのシードで決定論は保つ） |
| シーズン一気送り（ヘッドレス、レギュラー272試合＋プレーオフ13試合） | 30秒未満（T2-17：4ワーカーで約20秒。`pnpm bench`、`docs/calibration/T2-17.md`。シーズンは `seasonSteps` で週ごとに試合の設定を渡し、ヘッドレスは `worker_threads`、アプリは Web Worker で並列に回す） |
| キャリブレーション2,000試合 | 2分未満 |
| アプリ起動 | 3秒未満 |
| ロースター表（46行）の再描画 | 16ms未満 |
| セーブファイル（30シーズン後） | 300MB未満（古いプレー記録の間引き、`08` §13.3。32チームでは試合数が約4.6倍。T7-02 の実測 265MB） |

Windows（3060 Ti機）でも同等の目標を満たすことを確認する（CPU依存。GPUは不要）。

- **実装（T4-14）**：アプリの週の試合も並列にした。ゲームの Worker（`sim.worker.ts`）が、空いているコア（最大4つ、コア数−1）だけ試合の Worker（`match.worker.ts`）を作り、`turnGames` はそのターンの全試合のチームを先に読み、試合をまとめてプールに渡し、結果を試合の順に保存する（`setMatchSimulator`、`matchPool.ts`）。送るのはシードとチームと設定だけで、残りは同じ同梱コンテンツから作るので、結果はその場で回すのと同じ（テストあり）。Worker が作れない・落ちたときは、その場で回す。`pnpm league-sim` は同じ仕組みを `worker_threads`（`tools/lib/match-pool.ts`）で使う。
  - 計測（4コアの Linux、Node）：アプリと同じコードで1年（オフシーズンを含む31ターン、285試合と保存・AI GM・成長）が、その場で回すと約80秒、4スレッドで約55秒（1ターン平均 約1.8秒。試合のない週は保存と AI GM がほとんど）。試合の部分はスレッドの数だけ速くなるが、保存・成長・AI GM（sql.js）の部分は変わらないので、週の 1.5 秒にはまだ届かない週がある（残りは後のタスクで保存と成長の処理を詰める）。Mac の実機での計測は `docs/mac-checks.md`。
- **実装（T7-02）**：「次の予定へ」で1年を送る時間を詰めた。計測は `pnpm year-bench`（アプリと同じ Worker のコードで1年を送り、試合・SQL・残りの内訳、ターン別、遅い文・多い文、セーブの大きさを出す。`--load` で長く続けたセーブから、`--store file` でアプリと同じファイルの DB＋JSON の往復で）。
  - 読み取りのキャッシュ（`cachedReads`、`persistence/readCache.ts`）：書き込みの間の同じ SELECT は結果を使い回す（書き込みで全部捨てる。行は凍結して共有）。ジョブごとに空にする。ストアへの文は 1年で約5.9万 → 約3.6万。
  - リーグ全体を一度に読む（`loadLeagueRows`）：ターンの全試合・AI の深さ表・TSI で、32球団の選手・適性・能力・深さ表・連携を球団ごとに読む代わりに1回で読む。`seasonMatches` は節・球団で絞る。
  - 長いゲームで遅くなる問い合わせ：記録の更新は PO1 の1回だけ、過去シーズンの最高は `game_settings` に保つ（1回の走査で全スタット）。優勝の衣装・FA・イベントの直近の試合は直近のシーズンだけ、`match_player_stats` は `match_id IN (…)` で主キーの索引を使う。
  - 試合の Worker は空いたものから次の試合を取る（アプリは最大8つ）。
- **実装（T8-03）**：試合の Worker の数を端末で変える（`worker/poolSize.ts` の `matchWorkers`）。デスクトップはこれまでどおり「コア数−1、最大8」。スマホ（`platform.ts` の `isMobile`、WebView の UA）は2〜3（コア数−2 を 2〜3 に収める）：iPhone は速いコア2つと遅いコア数個で、エンジンの写しを多く持つとメモリが足りず、WebKit はコア数を少なめに言うことがあるため。Rust は、スマホでは 3,600万画素を超える画像を読まない（デコードで約144MB。`art::check_pixels`、取り込み・縮小版・zip の読み込み）。能力の提供（`abilities/provider.ts`）は修正子・同じ側の選手を WeakMap に保つ（結果は同じ、黄金テストは変わらない）。sql.js の行の読み出しを速くした。
  - Rust：`prepare_cached`、WAL・`synchronous = NORMAL`。
  - 計測（4コアのクラウド、4スレッド）：1年目 63.2秒 → **46.9秒**（試合 23.9・SQL 11.4・残り 11.6）。31年目（30年のセーブから）105.7秒 → **58.6秒**（試合 25.0・SQL 20.9・残り 12.7）。目標の「約70秒の半分以下（35秒）」には 4コアでは届かない。試合の部分（約24秒）はスレッドの数で縮むので、8つの Worker を使う Mac で確かめる（`docs/mac-checks.md`）。残りの大きなものは AI GM・成長・イベントの判定（1スレッド）。
  - 能力の修正子を球団全体へ展開する作り（フックの呼び出し1回で約76個）は変えていない。全ての読み手に触れ、結果が変わるおそれがあるため（判断）。


---

## 11. オフラインとコスト

- 実行時のネットワーク通信は**一切なし**。外部APIに依存しない。
- 開発時に、語彙の日本語訳や例文の下書き、名前リスト、イベント文の下書きなどにAIを使うことはできるが、**生成物はレビューしてJSONとして同梱**し、実行時には使わない。
- 音声は開発時にオフラインTTSで生成。

---

## 12. Claude Codeとの協働方針

- リポジトリ直下の `CLAUDE.md` に開発ルールを集約（作成済み）。
- **設計書（docs/）が仕様の正**。実装で仕様を変えるときは、同じ変更で設計書を更新する。
- 1タスク＝1セッションで完結する粒度（`09`）。各タスクは「読むべき設計書の節」「テスト」「完了条件」を持つ。
- テストを先に書く（特にエンジン）。
- 大きな判断はADR（`docs/adr/ADR-xxx.md`）に残す。

---

## 13. 将来の拡張

| 拡張 | 方針 |
|---|---|
| 学習コンパニオン（スマホ） | 学習だけを行う軽量アプリ（Tauri 2のモバイル対応で `learning` パッケージを再利用）。学習履歴とポイントを**ファイル（QRコードまたはiCloud Drive等の共有フォルダ）で同期**し、サーバー費用ゼロを維持（D-08） |
| 試合の2Dアニメーション | プレー定義とゾーン情報から図解アニメーションを再構成（`06` §5.3） |
| 別の基盤への移行 | `engine`・`core`・`learning` はそのまま。SQL実行器とIPC層だけ差し替え |
| リーグ拡張（12〜16チーム） | `leagues`・`divisions` テーブルと日程生成を一般化済み（`08`） |
| 天候・スタジアム | 風（深いパス・キック）、ドーム、天然芝（負傷率） |
