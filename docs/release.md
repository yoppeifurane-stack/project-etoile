# 配布ビルド（T7-07）

iPhone 版は [`docs/ios.md`](ios.md)（T8、ADR-012）。

v1.0 の配布ビルドは、ユーザーが手元の Mac と Windows で作る（クラウドの macOS・Windows のランナーは使わない）。コード署名・公証はしない（個人で遊ぶため。`07` §8）。自動アップデートもない（オフライン前提）。

## 1. 作るもの

| OS | コマンド | できるもの（`apps/desktop/src-tauri/target/release/bundle/` の下） |
|---|---|---|
| Mac（Apple Silicon、macOS 11 以降） | `pnpm tauri build` | `macos/PROJECT ÉTOILE.app` と `dmg/PROJECT ÉTOILE_1.0.0_aarch64.dmg` |
| Windows 10・11（64ビット） | `pnpm tauri build` | `nsis/PROJECT ÉTOILE_1.0.0_x64-setup.exe`（インストーラ） |

- 設定は `tauri.conf.json`（共通：名前・版 1.0.0・識別子 `app.etoile.desktop`・分類 SportsGame）、`tauri.macos.conf.json`（.app と .dmg、macOS 11 以降）、`tauri.windows.conf.json`（NSIS。管理者の権限なしで自分のユーザーに入れる。日本語と英語）。Tauri が OS に合うファイルを自動で重ねる。
- 版は `tauri.conf.json`・`apps/desktop/package.json`・`Cargo.toml` の3か所で同じにする。
- 初めのビルドは Rust の部品をまとめて作るので 10〜20 分かかる。2回目からは数分。

## 2. 前提

**Mac**（`docs/mac-checks.md` の「0. 準備」と同じ）：Xcode Command Line Tools、Rust（rustup）、Node.js 22.18 以上、pnpm（`package.json` の `packageManager` で 12.25.1 に固定）。

**Windows**：

1. **Microsoft C++ Build Tools**：[Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) を入れ、「C++ によるデスクトップ開発」にチェックを入れてインストール。
2. **WebView2**：Windows 11 は最初から入っている。Windows 10 で無ければ、インストーラが入れる（インターネットにつながっている必要がある。ゲームの実行中は通信しない）。
3. **Rust**：[rustup](https://rustup.rs/) の `rustup-init.exe` を実行し、既定（`x86_64-pc-windows-msvc`）のまま入れる。
4. **Node.js 22.18 以上**：[nodejs.org](https://nodejs.org/) の LTS のインストーラ。
5. **pnpm**：PowerShell で `corepack enable`（Node に付いている。プロジェクトの版が自動で使われる）。
6. **Git** か GitHub Desktop でリポジトリを取ってくる。

## 3. 手順

Mac は「ターミナル」、Windows は「PowerShell」で、リポジトリのフォルダに移ってから：

```bash
git pull
```

```bash
pnpm install
```

```bash
pnpm tauri build
```

- Mac：できた `.dmg` を開き、`PROJECT ÉTOILE` を「アプリケーション」に入れる。自分の Mac で作ったアプリはそのまま開ける。**ほかの Mac に渡したとき**は署名がないので「開けません」と出る。Finder でアプリを右クリック →「開く」→「開く」で1回だけ許可する（または「システム設定」→「プライバシーとセキュリティ」→「このまま開く」）。
- Windows：`PROJECT ÉTOILE_1.0.0_x64-setup.exe` を実行する。ほかの PC に渡したときは SmartScreen の「WindowsによってPCが保護されました」が出るので、「詳細情報」→「実行」。アンインストールは「設定」→「アプリ」から（データは消さない。消すかどうかを聞かれたら、残すならチェックを外したまま）。

## 4. データの置き場所

アプリのデータは、アプリの外の**ユーザーデータのフォルダ**に置く（アプリを入れ直しても、版を上げても残る）。

| OS | 場所 |
|---|---|
| Mac | `~/Library/Application Support/app.etoile.desktop/` |
| Windows | `%APPDATA%\app.etoile.desktop\`（エクスプローラーのアドレス欄に `%APPDATA%` と入れると開く） |
| iPhone | アプリの `Documents`（「ファイル」アプリ →「このiPhone内」→「ÉTOILE」。ADR-012、`docs/ios.md`） |

| 中身 | 内容 |
|---|---|
| `saves/current.db` | 遊んでいる最中のゲーム（`-wal`・`-shm` は書き込み途中の分。アプリを閉じると畳まれる） |
| `saves/manual-N.etoile`・`.etoile.bak` | 手動セーブ（前の版を `.bak` に1つ残す） |
| `saves/auto-N.etoile` | オートセーブ（3つを順に使う） |
| `learning.db` | フランス語の学習の記録（どのセーブとも共通、`08` §11） |
| `art/` | 取り込んだキャラクターの画像（ユーザーデータ、`11` §7.1。リポジトリには入れない） |

- 開発用の `pnpm tauri dev` と配布ビルドは識別子が同じなので、**同じフォルダ**を使う（開発中のセーブがそのまま配布ビルドで遊べる）。
- 見やすさの設定（文字の大きさ・拡大率・動き）と音量は、この端末の WebView の保存領域にある。移行では引き継がれないので、新しい端末で設定し直す。

## 5. 移行・バックアップ

- **別の Mac・PC へ**：両方でアプリを閉じてから、上のフォルダを丸ごとコピーする（Mac ↔ Windows も同じファイルで遊べる。SQLite のファイルは OS に依存しない）。
- **版を上げるとき**：新しい版は古い版のセーブを開くとき、自動でいまの形に直す（マイグレーション）。直したセーブは古い版では開けない（「このビルドより新しい」と出る）ので、上げる前にフォルダをコピーしておくと安心。Phase 6 より前のセーブは「旧形式」で開けない（ADR-008）。
- **学習の記録だけ**：`learning.db` だけをコピーすれば、別のセーブでも同じ学習の記録で遊べる。
- **アプリの中から（T8-02、iPhone とも）**：タイトル →「データの受け渡し」で、キャラ画像のまとめ zip・セーブ（スロットごと）・`learning.db` を、ユーザーデータのフォルダの `transfer/` に書き出す。相手の端末の `transfer/` に入れて（iPhone は「ファイル」アプリか Finder、`docs/ios.md`）、同じ画面で読み込む。セーブは選んだ手動スロットに入り（前のものは `.bak`）、`learning.db` は置き換え（前のものは `learning.db.bak`）、画像は足すだけ。

## 6. v1.0 の完了条件（`09` Phase 7）

| 条件 | 確かめ方 | 状態 |
|---|---|---|
| 全 KPI・健全性の指標が目標内 | `pnpm league-sim --seasons 30`（試合の KPI は2年目以降）、`docs/calibration/T7-01.md` | T7-01 で目標内 |
| 10シーズン続けて遊んでも致命的な不具合がない | ヘッドレス：`pnpm year-bench --years 10 --store file`（アプリと同じ Worker のコード・ファイルの DB で「次の予定へ」を10年。イベントは最初の選択肢）。実機：ユーザーの確認 | ヘッドレスは `docs/calibration/T7-07.md` |
| Mac のビルドが起動する | `docs/mac-checks.md` の T7-07 | ユーザーの確認 |
| Windows のビルドが起動する | 同上 | ユーザーの確認 |
| セーブが互換（Mac ↔ Windows、版の更新） | 同上（フォルダのコピー） | ユーザーの確認 |
| `pnpm check`（テスト・型・禁止 API・コンテンツ・UI）が通る | クラウド | 済み |

すべて満たしたら、`tauri.conf.json` の版を 1.0.0 のまま、README の進捗に「v1.0」を書く。
