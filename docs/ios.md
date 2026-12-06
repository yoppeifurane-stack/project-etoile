# iPhone 版（T8-04、ADR-012）

iPhone 版は、ユーザーの Mac（Xcode）でビルドして、**無料の Apple ID** でユーザー個人の iPhone に入れる。App Store・TestFlight・有料の Apple Developer Program は使わない。ゲームは通信しない（開発用の `pnpm tauri ios dev` のときだけ、iPhone が同じ Wi-Fi の Mac の開発サーバーを読む）。

**いちばん大事なこと**

- **iPhone からアプリを削除しない。** データ（セーブ・学習の記録・取り込んだ画像）はアプリの中の `Documents` にあり、削除すると一緒に消える。7日たって開けなくなっても、削除せずに Mac から入れ直す（§5）。データは残る。
- **バンドルID `app.etoile.ios` を変えない。** 変えると別のアプリとして入り、前のデータが見えなくなる（§2 の例外：最初の1回だけ）。

## 1. 用意するもの

| もの | 内容 |
|---|---|
| Mac | App Store の最新の Xcode が入る macOS（入らないと言われたら macOS を上げる）。Apple Silicon・Intel のどちらでもよい |
| iPhone | iOS 16.4 以降（iPhone XS 以降）。Mac とつなぐケーブル |
| Apple ID | ふだんの無料の Apple ID でよい |
| Mac の開発環境 | `docs/mac-checks.md` の「0. 準備」（Xcode Command Line Tools・Rust・Node.js・pnpm）が済んでいること |

## 2. 最初の1回だけ

### 2.1 Xcode

1. App Store で **Xcode** を入れる（無料。大きいので時間がかかる）。
2. Xcode を1回開き、ライセンスに同意する。追加の部品を聞かれたら **iOS** にチェックを入れて入れる（後からなら Xcode →「設定」→「Components」→ iOS の「Get」）。
3. ターミナルで、コマンドラインの道具を Xcode のものにする（パスワードを聞かれる）：

```bash
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
```

```bash
xcodebuild -runFirstLaunch
```

### 2.2 Rust の iOS 向けの部品と CocoaPods

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
```

Homebrew（[brew.sh](https://brew.sh/)）が無ければ先に入れてから：

```bash
brew install cocoapods
```

### 2.3 Apple ID を Xcode に足す

1. Xcode →「設定」（⌘,）→「Accounts」→ 左下の「＋」→「Apple ID」→ サインイン。
2. 「Personal Team」（あなたの名前）が出る。
3. そのチームを選び「Manage Certificates…」→ 左下の「＋」→「Apple Development」。証明書が1つできる。

### 2.4 チームID を調べて、環境変数にする

チームID は10文字の英数字。証明書から読む：

```bash
security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject
```

出てきた行の `OU=` のあとの10文字がチームID。`~/.zshrc` に書いておく（`XXXXXXXXXX` を自分のものに）：

```bash
echo 'export APPLE_DEVELOPMENT_TEAM=XXXXXXXXXX' >> ~/.zshrc
```

ターミナルを開き直す。チームID は個人の情報なので、リポジトリには書かない（`gen/` はリポジトリに入らない）。

### 2.5 iPhone の準備

1. iPhone を Mac にケーブルでつなぐ。iPhone に「このコンピュータを信頼しますか？」が出たら「信頼」。
2. Xcode →「Window」→「Devices and Simulators」に iPhone が出るのを待つ（初めては準備に数分かかる）。
3. iPhone の「設定」→「プライバシーとセキュリティ」→ いちばん下の「**デベロッパモード**」をオン → 再起動 → 起動後の確認で「オンにする」。（項目が無いときは、2. のあと少し待つか、§3 の実行を1回試すと出る。）

### 2.6 iOS のプロジェクトを作る

リポジトリのフォルダで：

```bash
git pull
```

```bash
pnpm install
```

```bash
pnpm tauri ios init
```

`apps/desktop/src-tauri/gen/apple/` に Xcode のプロジェクトができる（`Info.ios.plist` の「ファイル」アプリの設定もここに入る）。リポジトリには入らない。設定を変えたあと（`git pull` で `tauri.ios.conf.json` や `Info.ios.plist` が変わったとき）は、`gen/apple` を消して作り直す：

```bash
rm -rf apps/desktop/src-tauri/gen/apple && pnpm tauri ios init
```

**バンドルID が使えないと言われたとき（最初の1回だけ）**：Xcode が「`app.etoile.ios` は使えない」（ほかの人が登録済み）と言ったら、まだデータが無いこの時だけ、`apps/desktop/src-tauri/tauri.ios.conf.json` の `identifier` を `app.etoile.ios.` ＋ 自分だけの語（例 `app.etoile.ios.yoppei`）にして §2.6 からやり直す。**一度 iPhone に入れたあとは変えない。**

## 3. 動かしてみる（開発用、Mac が要る）

まずシミュレーターで：

```bash
pnpm tauri ios dev
```

機種の一覧が出るので、iPhone のシミュレーター（例「iPhone 16」）を選ぶ。初めは Rust の部品を作るので 10〜20 分かかる。

実機では、iPhone をつないで（同じ Wi-Fi にも入れて）同じコマンドを実行し、一覧からその iPhone を選ぶ。iPhone に「ローカルネットワーク上のデバイスの検出」を聞かれたら「許可」（Mac の開発サーバーを読むため。開発のときだけ）。

- 開いたら、ニューゲームで舞台が出るところまで確かめる。
- `pnpm tauri ios dev` で入ったアプリは Mac の開発サーバーを読むので、**Mac から離れると動かない**。ふだん遊ぶのは §4 で入れる。
- **シミュレーターで白い画面のまま・「リーグを作っています…」で止まるとき**：`pnpm tauri ios dev` は Tauri の中継（開発サーバーとアプリのあいだ）が 500 のエラーを返すことがあり、そのときアプリが止まる（ゲームの不具合ではない）。実機に入れたビルド（§4）では起きない。シミュレーターは見た目の確認だけに使い、止まったら §4 で実機に入れて確かめる。

## 4. 実機に入れる（ふだん遊ぶ版、Mac なしで動く）

1. 書き出しのビルドを作る（初めは時間がかかる）：

```bash
pnpm tauri ios build --export-method debugging
```

2. できた `.ipa` の場所を確かめる：

```bash
find apps/desktop/src-tauri/gen/apple/build -name "*.ipa"
```

3. iPhone をケーブルでつなぎ、Xcode →「Window」→「Devices and Simulators」→ 左で iPhone を選ぶ →「Installed Apps」の下の「＋」→ 2. の `.ipa` を選ぶ。
4. **初めてのときだけ**：iPhone の「設定」→「一般」→「VPNとデバイス管理」→「デベロッパApp」の自分の Apple ID →「信頼」。
5. ホーム画面の「ÉTOILE」を開く。

**うまくいかないとき**（`.ipa` ができない・入らない）は、Xcode から入れる。

**先に**：iPhone の「デベロッパモード」がオンになっていること（§2.5 の 3.）。オフのままでは入らない。

1. Xcode のプロジェクトを開く（`ios open` ではなく、こちら。Rust の部品も作ってから開く）：

```bash
pnpm tauri ios build --open
```

2. **ターミナルはそのまま開いておく**（閉じたり Ctrl+C で止めたりしない）。Xcode でビルドしている間、ターミナルの処理が Xcode とやり取りしている。
3. **初めてのときだけ**、Xcode で：
   1. 上のバーの実行先で、つないだ iPhone を選ぶ。
   2. 左のプロジェクトを選び →「Signing & Capabilities」→「Team」に自分の Personal Team を選ぶ。
   3. 「Register Device」のボタンが出たら押す（iPhone を自分の Apple ID に登録する）。
   4. 「Product」→「Scheme」→「Edit Scheme…」→ 左の「Run」→「Build Configuration」を **Release** にして閉じる（Debug のままだと Mac の開発サーバーを探して白い画面になる）。
4. ▶（「Product」→「Run」）。
5. 途中で「codesign がキーチェーンの…にアクセスしようとしています」と聞かれたら、**Mac にログインするときのパスワード**を入れて「**常に許可**」を押す（「許可」だと何度も聞かれる）。
6. 初めてのときは iPhone の「設定」→「一般」→「VPNとデバイス管理」で自分の Apple ID を「信頼」してから、ホーム画面の「ÉTOILE」を開く。

## 5. 7日ごとの入れ直し

無料の Apple ID の署名は7日で切れる。切れるとアプリが開かなくなる（「“ÉTOILE”は利用できなくなりました」など）。

1. **アプリは削除しない。** そのまま Mac につなぐ。
2. §4 の 1.〜3.（または「うまくいかないとき」の ▶）をもう一度。上書きで入り、**セーブ・学習の記録・画像はそのまま残る**。
3. 版を上げるとき（`git pull` のあと）も同じ手順。新しい版は古いセーブを自動で直して開く（`docs/release.md` §5）。

- 無料の Apple ID では、同時に入れておける自作アプリは3つまで。
- 7日を待たずに、遊ぶ前の日などに入れ直してもよい（期限はその日から7日に延びる）。

## 6. データの置き場所と、Mac・Windows とのやり取り

iPhone のデータは「ファイル」アプリの「このiPhone内」→「**ÉTOILE**」に見える。

| 中身 | 内容 |
|---|---|
| `saves/` | セーブ（Mac・Windows と同じ形式。`docs/release.md` §4） |
| `learning.db` | 学習の記録 |
| `art/` | 取り込んだ画像（コラボの絵は `art/collab/`、Phase 12） |
| `collab_refs/` | コラボ依頼書の参考画像（依頼書の番号のフォルダに `1_A_…`・`2_B_…`、T12-09） |
| `transfer/` | 受け渡しのフォルダ（書き出したファイル、読み込むファイル） |

`saves/`・`art/`・`learning.db` を「ファイル」アプリで直接動かしたり消したりしない。やり取りはアプリの「データの受け渡し」と `transfer/` で行う。

### 6.1 Mac から iPhone へ（画像とセーブ）

1. **Mac のアプリ**：タイトル →「データの受け渡し」で
   - 「キャラ画像をまとめて zip に」（スロットに使っていない FACE SHEET などの画像も全部入る）
   - 渡したいセーブを選んで「このセーブを書き出す」（遊んでいる途中なら、先に手動セーブしてから）
   - 学習の記録も移すなら「学習の記録（learning.db）」
   
   ファイルは `~/Library/Application Support/app.etoile.desktop/transfer/` にできる（画面に場所が出る。Finder で「移動」→「フォルダへ移動…」に貼り付けると開く）。
2. **iPhone へ送る**（どれか1つ）：
   - **Finder**：iPhone をつなぎ、Finder の左の iPhone →「ファイル」タブ →「ÉTOILE」に、1. のファイルをドラッグする。
   - **AirDrop**：Mac から iPhone に送り、iPhone で「“ファイル”に保存」→「このiPhone内」→「ÉTOILE」→「transfer」。
   - **iCloud Drive**：Mac で iCloud Drive に置き、iPhone のアプリの「ファイルを選ぶ…」で選ぶ（300MB まで。大きい画像の zip は上の2つで）。
3. **iPhone のアプリ**：タイトル →「データの受け渡し」。一覧に出たファイルの「読み込む」：
   - 画像の zip：足すだけ（いまある画像は消さない）。
   - セーブ：入れるスロットを選んでから「読み込む」（使っているスロットは確認のあと上書き。前のものは `.bak` に残る）。タイトルの「ロード」から遊ぶ。
   - 学習の記録：確認のあと置き換え（前のものは `learning.db.bak`）。
   
   Finder で「ÉTOILE」の直下に入れたファイルも、この画面を開くと `transfer/` に移って一覧に出る。

### 6.2 iPhone から Mac へ

1. iPhone のアプリの「データの受け渡し」で書き出す（「共有…」ボタンが出れば、AirDrop などで直接送れる）。
2. Finder の iPhone →「ファイル」タブ →「ÉTOILE」→「transfer」からファイルを Mac にドラッグする（または AirDrop）。
3. Mac のアプリの「データの受け渡し」→「ファイルを選ぶ…」で選ぶか、Mac の `transfer/` に入れて一覧から読み込む。

Windows とも同じ（ファイルは `%APPDATA%\app.etoile.desktop\transfer\`。iPhone との間は iCloud Drive などで運ぶ）。

## 7. iPhone での違い

- 縦画面だけ（iPad は縦横とも）。
- 試合の計算に使う Worker は2〜3（Mac は最大8）。週を送る時間は Mac より長い。
- 画像：3,600万画素を超える画像は読み込めない（取り込みのとき、長辺2048px に縮めて保存する既定のままなら当たらない）。舞台の1枚絵は幅1200px の縮小版で出す。
- 音は最初のタップのあとで鳴る。マナーモード（消音）のときは鳴らない。
- フランス語の読み上げは iOS の声（「設定」→「アクセシビリティ」→「読み上げコンテンツ」→「声」→「フランス語」で、よい声をダウンロードできる）。
- 見やすさの設定・音量は端末ごと（Mac から移らない）。

- 演出（UP!・見せ場の帯・カットイン・ランクアップ）は、「設定」の「動きを減らす」か iOS の「視差効果を減らす」で止まり、結果だけが出る。

確認の項目は `docs/mac-checks.md` の「T8」。

## 8. Phase 12 の iPhone（ADR-016、T12-11）

- **コラボの絵は iPhone だけで作れる**（T12-09）：学習で依頼券を使い、案を選ぶと依頼書が開く。
  1. 「参考画像を書き出す」→「ファイル」→「このiPhone内」→「ÉTOILE」→「collab_refs」→ 依頼書の番号のフォルダに2枚。
  2. 「プロンプトをコピー」→ 画像生成 AI のアプリに貼り、2枚を順に添付して送る（ゲームからは通信しない）。全文は「プロンプト（英語）」で読める。
  3. できた絵を保存し、依頼書の「画像を取り込む」で写真のライブラリから選ぶ（HEIC でもよい）。
- 完成した絵は、キャラクター →「アルバム・回想」→「コラボ」、全画面ビューア、ホームの背景、「今日の1枚」に出る。依頼券・依頼書・絵はすべてのセーブで共通（`learning.db` と `art/collab/`）。Mac へ移すときは「データの受け渡し」の画像の zip に入る（T12-10）。
- 縦の画面はどこもスクロールせず、押すところは44px以上（`pnpm layout-check` が iPhone SE・16・16 Pro Max の縦で、ホーム・練習・今週の成長・試合（観戦・結果と MVP）・学習の入口・依頼券のカード・依頼書・プロンプト・依頼書の一覧・今日の1枚・アルバムのコラボを確かめる）。
- 確認の項目は `docs/mac-checks.md` の「T12」。
