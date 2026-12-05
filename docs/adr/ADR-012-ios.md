# ADR-012 iPhone 版（Tauri 2 の iOS ターゲット）

- 日付：2026-12-05
- 状態：決定（ユーザーの指示）
- 変えるもの：`07` §8（ビルド・配布）、`10` D-08、`docs/release.md` §4、`06` §9、`11` §7.1。手順は `docs/ios.md`、確認は `docs/mac-checks.md`

## 決定

ユーザーの指示：「iPhone 版の準備」。ADR-008 の「iOS ビルドはまだしない」を改め、**ゲーム全体**（学習だけのコンパニオンではない）を iPhone で動かす。

1. **ビルドはユーザーの Mac（Xcode）で**。クラウドではコード・設定・手順書まで作る。Mac で `pnpm tauri ios init` → `pnpm tauri ios dev` を実行するだけで動く状態にする。
2. **無料の Apple ID（Personal Team）でユーザー個人の iPhone に入れる**。署名の有効期限は7日。7日ごとに Xcode から入れ直す（データは残る）。App Store・TestFlight・有料の Apple Developer Program は使わない。
3. **バンドルID は `app.etoile.ios`**（`tauri.ios.conf.json` で識別子を上書き）。**一度入れたら変えない**（変えると別のアプリになり、データの置き場所が変わる）。Mac・Windows は `app.etoile.desktop` のまま（データの置き場所を変えないため）。
4. **ユーザーデータはアプリ本体の外**：iOS ではアプリの `Documents`（`saves/`・`learning.db`・`art/`）。アップデート・入れ直しで消えない（**アプリを削除すると消える**）。`UIFileSharingEnabled` と `LSSupportsOpeningDocumentsInPlace` で「ファイル」アプリに見せる。
5. **データの受け渡し**（Mac・Windows・iPhone 共通）：キャラ画像のまとめ zip、セーブ、learning.db の書き出しと読み込み（T8-02）。
6. **外部通信なしは変わらない**。開発中の `pnpm tauri ios dev` だけ、iPhone が同じ Wi-Fi の Mac の開発サーバーを読む（配布物にはサーバーがない）。

## タスク（`09` Phase 8）

T8-01 iOS ターゲットの設定と保存場所／T8-02 データの受け渡し／T8-03 iPhone 向けの調整／T8-04 `docs/ios.md` と Mac の確認項目。

## 判断（作業の中で決めたこと）

- **最低の iOS は 16.4**：入れ子の Worker（試合の worker を game worker から作る、T4-14）と ES2022（Vite の `build.target`）が使える版。iPhone XS 以降が対象。
- **Info.plist の追加分は `src-tauri/Info.ios.plist`**：Tauri CLI が生成する `gen/apple` の Info.plist に重ねる。`gen/` はこれまでどおりリポジトリに入れない（ユーザーの Mac で `ios init` が作る。署名のチームID は個人の情報なので、環境変数 `APPLE_DEVELOPMENT_TEAM` か Xcode で設定する）。
- **ホーム画面の名前は「ÉTOILE」**（「PROJECT ÉTOILE」は長くて切れる）。向きは縦と横の両方（`06` §9 のレイアウトが両方に対応）。
- **保存場所の切り替えは Rust の1か所**（`src-tauri/src/paths.rs` の `user_data_dir`）。TypeScript 側はこれまでどおりパスを知らない。
- **Rust の依存**：`rusqlite`（`bundled`、SQLite を C から作る）・`image`（png・jpeg・webp、純 Rust）・`sha2`（純 Rust）。どれも iOS（`aarch64-apple-ios`・`aarch64-apple-ios-sim`）向けにビルドできる種類。クラウドには iOS の SDK が無く、実際のビルドは Mac で確かめる（`docs/mac-checks.md` の T8）。
- **開発サーバー**：`TAURI_DEV_HOST` があれば Vite がその番地で待ち受け、ホットリロードは 1421 番（Tauri 2 のモバイルの標準の形）。
- **設定（文字の大きさ・音量など）は WebView の保存領域**のまま（`release.md` §4 と同じ。端末ごと）。

### T8-04 手順書

- 手順は `docs/ios.md`、確認は `docs/mac-checks.md` の T8。**ふだん遊ぶ版**は `pnpm tauri ios build --export-method debugging` の `.ipa` を Xcode の「Devices and Simulators」で入れる（Mac から離れても動く）。うまくいかないときは Xcode で Release の構成にして ▶。`pnpm tauri ios dev` は開発用（Mac の開発サーバーを読む）。
- **Finder の「ファイル」タブで入れたファイル**は、アプリの `Documents` の直下に入る（`transfer/` を選べない）。受け渡しの画面を開くと、直下の zip・セーブ・SQLite のファイル（アプリ自身の `learning.db` と `.bak` は除く）を `transfer/` に移して一覧に出す（`transfer::collect_dropped`。手順を書く中で見つけたので、ここで足した）。
- チームID は環境変数 `APPLE_DEVELOPMENT_TEAM`（`~/.zshrc`）。証明書の `OU=` から読む。

### T8-03 iPhone 向けの調整

- **試合の Worker は2〜3**（デスクトップは変えない）。結果はプールの大きさによらない（T4-14 のテスト）ので、黄金テスト・KPI は変わらない。
- **画像**：スマホでは1枚絵を幅1200px の縮小版で出し、Rust は 3,600万画素を超える画像を読まない（取り込み・縮小版・zip の読み込みで理由を出す）。原本は取り込み時に長辺2048px へ縮める既定のままなので、ふつうは当たらない。
- **音**：ジェスチャーのたびに、止まっていれば再開する（iPhone の `pointerdown` は解禁にならない、電話のあとも止まる）。マナーモードでは鳴らない（ゲームの効果音として既定のまま）。
- **OS の音声合成**：最初のタップで空の発話、声の一覧を待つ、`speak` をタップの中で始める。
- **iPhone は縦だけ**（横は試して崩れた）。layout-check に iPhone の縦3機種。

### T8-02 データの受け渡し

- **受け渡しのフォルダ `<ユーザーデータ>/transfer/` を1つ置く**。書き出しはいつもここに書き、読み込みはここから読む。iPhone では「ファイル」アプリでそのまま見え、Mac・Windows では画面に場所を出す。新しい Tauri のプラグイン（ダイアログ・共有）は足さない：ファイル選択は HTML の `<input type="file">`（iPhone では「ファイル」アプリの選択画面が出る）、共有は WebView の Web Share API（使える端末だけ「共有…」ボタンが出る。100MB まで）。
- **「FACE SHEET も含めて」は、スロットに割り当てていない画像も全部入れる、と読んだ**。ライブラリの画像はすべて `originals/` にあるので、zip はライブラリ全体（`art.db` の台帳・プリセット・テンプレートは manifest の JSON にして入れ、`art.db` のファイルそのものは入れない：読み込み側で足し合わせるため）。
- **zip の中の画像は圧縮しない**（PNG・JPEG・WebP はすでに圧縮済みで、速さを優先）。manifest だけ deflate。
- **セーブは手動スロット単位**（スロットのファイルは `VACUUM INTO` で作った完全なファイルなので、そのまま写す）。遊んでいる途中のものは、先にセーブしてから書き出す。読み込みは選んだ手動スロットへ（空いている最初のスロットが既定。使っているスロットは確認してから上書きし、前のものを `.bak` に残す）。
- **learning.db の読み込みは置き換え**（足し合わせると間隔反復の記録が矛盾するため）。前のものは `learning.db.bak`。画面はタイトルからだけ開く（ゲームを開いていない間に置き換える）。
- 読み込めないファイルは理由を出し、ほかは続ける（画像の zip）。SQLite は見出し・`quick_check`・表（セーブは `save_meta`・`teams`・`seasons`、学習は `vocab_cards`・`review_logs`・`learning_profile`）を確かめてから入れる。
