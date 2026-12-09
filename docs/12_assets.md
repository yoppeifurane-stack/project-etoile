# 12. アセット基盤（背景・BGM・ジングル・演出動画）

ADR-009。ユーザーは素材を作って GitHub のブラウザ画面から `raw_assets/` にアップロードするだけ。変換と組み込みは GitHub Actions が自動で行う。ゲームは場面に合わせて素材を切り替え、素材が無いときは決まった順で代わりを選ぶ。**キャラクターの画像は対象外**（ユーザーデータ、`11`・ルール10）。実行時のネットワーク通信はしない（ルール8）：素材はアプリに同梱する。

## 1. 素材の種類

| 種類 | アップロード先 | 入力 | 出力（`apps/desktop/public/assets/`） |
|---|---|---|---|
| 背景 | `raw_assets/bg/` | PNG・JPEG・WebP。**縦2:3が基本**（ChatGPT の縦長の出力 1024×1536 を想定）、横長（`_wide`）は任意 | `bg/<名前>.webp`（長辺2560px：縦は 1707×2560、横は 2560×1440 など。品質85）と `bg/thumb/<名前>.webp`（長辺480px） |
| BGM | `raw_assets/bgm/` | MP3・WAV・OGG・M4A・FLAC | `bgm/<名前>.mp3`（192kbps、−18 LUFS、トゥルーピーク −1.5 dBTP） |
| ジングル | `raw_assets/jingle/` | 同上 | `jingle/<名前>.mp3`（−16 LUFS、−1.5 dBTP） |
| 演出動画 | `raw_assets/fx/` | MP4・MOV・WebM・GIF | `fx/<名前>.mp4`（H.264、幅1280px、音なし）と `fx/<名前>.webp`（最初のコマ）。8秒を超えたら警告 |

1ファイル25MBまで（GitHub のブラウザからのアップロードの上限）。素材の合計が700MBを超えたら警告する（アプリの大きさ）。

**背景は iPhone の縦画面が基準**（AS-12、ADR-009 の追記）。ゲームの基準の画面は iPhone 16 Pro Max の縦（440×956pt）。背景は縦2:3で作り、横長の画面（デスクトップ）用の横長は任意で足す（§7 の表示）。

## 2. 名前の規則

英小文字・数字・アンダースコアだけ。拡張子は小文字・大文字どちらでもよい。語の一覧は `content/assets/vocabulary.json`。

| 種類 | 形 | 例 |
|---|---|---|
| 背景 | `場所_時間帯[_天気][_番号][_wide]` | `stadium_night_rain.png`、`cafe_day.png`、`city_evening_2.jpg`、横長は `office_day_wide.png`・`city_evening_2_wide.jpg` |
| BGM | `場面[_雰囲気][_番号]` | `home_calm.mp3`、`match_tense_2.wav` |
| ジングル | `出来事[_番号]` | `touchdown.mp3`、`win_2.mp3` |
| 演出動画 | `出来事[_番号]` | `win.mp4`、`touchdown_2.gif` |

- 場所はゲームの場所ID（舞台の12か所・外出の9か所・恋愛の6か所・学習の図書館、計28）：office・locker・practice_field・stadium・gym・cafeteria・city・cafe・hotel・airport・beach・camp・cinema・aquarium・night_view・shopping・amusement_park・museum・bowling・food_stall・drive・night_drive・onsen・night_pool・cruise・festival・apartment・library。アンダースコアを含む場所があるので、名前は**一覧の語に最長で合わせて**読む（`practice_field_day` は場所 `practice_field`・時間帯 `day`）。
- 時間帯は `day`・`evening`・`night`。天気は `rain`・`snow`・`fog`（晴れは書かない）。
- BGM の場面・雰囲気、ジングル・演出動画の出来事は `vocabulary.json` の一覧から。
- 番号つき（`_2`、`_3`…）は同じ条件の差し替え候補。番号なしは1番目。表示のたびに順に使う。
- **横長の背景**（AS-12）：名前の**最後**に `_wide`（番号のあと。語は `vocabulary.json` の `bg.wide`）。`_wide` の無い背景は縦。`office_day_wide_2` のように番号を後ろにすると読めない（候補に `office_day_2_wide` が出る）。
- 名前の「キー」は番号と `_wide` を除いた部分（`city_evening_2` も `city_evening_2_wide` もキーは `city_evening`）。縦と横は同じキーに並び、manifest の `orientation` で分ける。

## 3. 変換パイプライン（`.github/workflows/assets.yml`）

- きっかけ：main への push のうち `raw_assets/**` の変更、と手動実行（workflow_dispatch）。`concurrency` で1本ずつ。ランナーは Ubuntu だけ。
- 手順：ffmpeg と libwebp（cwebp）を入れ、`pnpm assets:build` を動かす。
- `pnpm assets:build`（`tools/assets/build.ts`）：
  1. `raw_assets/{bg,bgm,jingle,fx}/` のファイルを、名前の規則で読む（`packages/assets`）。README.md と `.gitkeep` は無視。
  2. 合うものを変換して `apps/desktop/public/assets/` に書く（同じ名前は置き換え）。
  3. `content/assets/manifest.generated.json`（素材の一覧）と `docs/assets-todo.md`（足りない素材と Gemini プロンプト）を作り直す。
  4. 処理した元ファイルを `raw_assets/` から消す。合わないファイル・変換できないファイルは残す。
  5. 結果を `tools/assets/out/summary.md`（追加したもの、警告、合わない名前と近い正しい名前の候補、素材の合計サイズ）に書く。
- 変換できたら、出力・manifest・`assets-todo.md`・消した元ファイルを1つのコミットにして main に push する（ボットのコミットは `raw_assets/**` を変えるが、push したのが Actions なので次の実行は起きない）。
- 名前が規則に合わないファイルや警告があれば、ラベル `assets` の Issue を1つ開く（開いたものがあれば本文を更新）。追加したものの要約も同じ Issue に書く。
- permissions は `contents: write` と `issues: write`。
- ローカルでも同じコマンドで動く（ffmpeg・ffprobe・cwebp が要る）。`--dry-run` で変換せずに名前の確認だけ。
- 実装：`tools/assets/build.ts`（手順）、`convert.ts`（ffmpeg・cwebp。音量は loudnorm の2パス）、`lib.ts`（読み取り・manifest・一覧・要約）、`ja.json`（生成する文書の文言）。`$GITHUB_OUTPUT` に `issue=true|false`（合わない名前・変換の失敗・警告があるか）と `added=<数>` を書く。
- 拡大はしない（長辺が2560px より小さい背景はそのまま、警告だけ。ChatGPT の縦長 1024×1536 もそのまま入る）。同じ名前・同じ番号・同じ向きのファイルが2つあれば、2つ目は合わない名前として残す。
- 背景の向き（AS-12）：manifest には**絵の形**で記録する（高さ＞幅なら `portrait`）。名前（`_wide` の有無）と形が食い違えば警告する。`--dry-run` は名前だけを読み、追加の行に（縦）（横）を付ける。
- manifest は出力フォルダから作り直す。前の manifest と同じファイル・同じ大きさの項目はそのまま使う（測り直さない）。

## 4. manifest（`content/assets/manifest.generated.json`、手で編集しない）

```json
{
  "version": 1,
  "totalBytes": 123456,
  "bg": { "stadium_night": [
    { "file": "bg/stadium_night.webp", "thumb": "bg/thumb/stadium_night.webp", "width": 1707, "height": 2560, "bytes": 456789, "orientation": "portrait" },
    { "file": "bg/stadium_night_wide.webp", "thumb": "bg/thumb/stadium_night_wide.webp", "width": 2560, "height": 1440, "bytes": 512345, "orientation": "landscape" }
  ] },
  "bgm": { "home_calm": [{ "file": "bgm/home_calm.mp3", "bytes": 3456789, "seconds": 120.5 }] },
  "jingle": { "touchdown": [{ "file": "jingle/touchdown.mp3", "bytes": 45678, "seconds": 3.2 }] },
  "fx": { "win": [{ "file": "fx/win.mp4", "poster": "fx/win.webp", "bytes": 567890, "seconds": 4.0 }] }
}
```

キーごとに、番号の順に並べる（同じ番号は縦、横の順）。パスは `public/assets/` からの相対。`orientation` の無い古い項目は大きさで判断する（大きさも無ければ横）。

## 5. 場面と素材の対応（`content/assets/scenes.json`）

画面は**場面キー**と文脈（日付・場所・時間帯・天気・会場・試合の状況・結果・出来事）を渡すだけ。`scenes.json` が場面キーから背景・BGM・ジングル・演出動画の名前を決める。

- 名前の型は `{変数}` を差し込む：`{location}`・`{time}`・`{weather}`（`clear` のときは空、前のアンダースコアごと消える）・`{event}`・`{outcome}` など。
- `variables` は文脈から雰囲気などを引く表（例：`timeMood` は時間帯から day→bright、evening→warm、night→calm）。
- 場面キーの一覧：title・stage・office・event・date・learning・learning.answer・learning.end・points.spend・points.up・match・match.score・match.end・offseason・draft・playoff・milestone。
- **学習（T9-02、ADR-014）**：`learning` の背景は `{studyPlace}_{time}`（昼は `library`、夕・夜は `cafe`。`library` が無ければ近い場所の `locker`）、BGM は `study_{studyMood}`（昼 calm・夕 warm・夜 night）。`learning.answer` は回答のジングル（`{answerJingle}`：正解とアクセントの誤りは `answer_correct`、不正解は `answer_wrong`）、`learning.end` はセッションの終わりの `session_complete`。どれも短く控えめに（音量・ミュートはほかのジングルと同じ設定）。
- **ポイントを使う（T10-07、ADR-015）**：`points.spend` は使ったときの `points_spend`、`points.up` は来週上がる能力ができたときの `growth_up`。
- `first`：最初に作ると効果の大きい素材（`assets-todo.md` の先頭に出す）。

## 6. 代わりの選び方（`packages/assets` の `resolve*`）

| 種類 | 順番 |
|---|---|
| 背景 | そのまま → 天気を外す → 時間帯を外す（同じ場所のほかの時間帯：day・evening・night の近い順）→ 近い場所（`vocabulary.json` の `near`、1段）で同じ順 → チームカラーのグラデーション |
| BGM | そのまま → 同じ場面の別の雰囲気（`nearMoods` の順、それから一覧の順）→ 今の曲を続ける → 無音 |
| ジングル | そのまま → 無音 |
| 演出動画 | そのまま → 文字のバナー |

- **背景の向き**（AS-12）：上の順の**キーごと**に、画面の形に合う向きから選ぶ。縦の画面：縦の背景（cover）→ 同じキーの横の背景（cover）。横の画面：横（`_wide`、cover）→ 同じキーの縦の背景（高さいっぱいに中央、左右はぼかし）。同じキーに別の向きがあれば、次のキーより先に使う（場所と時間帯が合うほうを優先する）。どの向きも無いときの代わりの順は上のまま。
- **街の背景（ADR-020、T14-04）**：パリの街の背景6つ（`city_montmartre`・`city_marais`・`city_seine`・`city_saint_germain`・`city_champs`・`city_canal`）は、絵がなければ `city`（同じ時間帯・天気の順）を出す。仕組みは今の「近い場所」（`vocabulary.json` の `near`）で、6つとも `near` を `city` にした。イベントの場面の場所（`EVENT_LOCATIONS`）にも6つを足した。素材の画面には「パリの街」のページを足した。必須の数に入る（絵を作るときの一覧に出すため）。`city` を使っている場面には、内容に合う街の背景を割り当てる。素材の画面（§10.3）の一覧にも出す。
- 番号つきの候補は、同じキー・同じ向きで呼ばれるたびに順に使う（キーごとの回数で選ぶ。乱数は使わない）。
- 読み込めないファイルは記録し、そのセッションでは以後使わない（次の候補へ）。

## 7. ゲーム側

- **AssetProvider**：manifest を読み、名前からファイルの URL を返す。読めなかったファイルを覚える。
- **SceneDirector と `useScene(key, context)`**：場面キーから背景・BGM・ジングル・演出を決めて、背景（`registerBackground` の代わりに直接）・`AudioManager`・`FxPlayer` に渡す。舞台（T6-05）の `playBgm`・`playSe`・背景の差し込み口はここにつなぐ。
  - 実装：`apps/desktop/src/scene/`（`provider.ts`・`director.ts`・`useScene.ts`）。
  - 画面は**層**で場面を出す（`useScene(key, context, priority)`）。いちばん上の層（優先度が高い方、同じなら後から出た方）が背景と BGM を決め、閉じると下の層に戻る。優先度：基本（タイトル・事務の画面・学習・ドラフト・オフシーズン）0 → 舞台 1 → イベント・デート 2 → 試合 3。
  - 背景は名前が変わったときだけ選び直す（番号つきの候補は表示のたびに順に）。BGM は同じキーが流れていれば続ける。
  - 一瞬の出来事（`match.score`・`match.end`・`milestone`）は `director.cue(key, context)` でジングルと演出動画だけを出す。試合では、ユーザーのタッチダウン・フィールドゴール・セーフティ・守備のターンオーバー（4プレー以上を一度に進めたときは出さない）と、終了時の勝敗。
  - 試合の場面の時間帯・天気は今は夜・晴れに固定（試合の天気は表示用のデータに無い）。
- **背景の形**（AS-12）：画面の形（CSS の `(orientation: portrait)`、iPhone の縦画面とデスクトップの縦長の窓が縦）を `director.setScreen` に渡し、変われば背景を選び直す。縦の画面と横の背景は `center / cover`。横の画面で縦の背景しか無いときは、層の中に「同じ絵を大きくぼかして暗くした左右」（`.backdrop-fill`、blur 36px・明るさ0.62）と「高さいっぱいの絵」（`.backdrop-pillar`、`center / contain`）を重ねる（`data-fit="pillar"`）。layout-check が縦3機種とデスクトップ（`_wide` あり・なし）の背景を確かめて `bg-<画面>.png` に撮る（作った manifest とダミーの絵で）。
- **背景**：切り替えのときクロスフェード（0.6秒、「視差効果を減らす」ではすぐ切り替え）。素材が無ければ今までのグラデーション（場所の色、時間帯と天気の色を重ねる）に、下からチームカラーを重ねる（§6 の最後の代わり）。絵には時間帯・天気の色を重ねない（その時間帯で描かれているため）。実装：`scene/SceneBackdrop.tsx`（舞台の後ろの2枚の層。読めない絵は director に知らせる）。
- **AudioManager（Web Audio）**：
  - 最初のクリックかタップで音を有効にする（ブラウザの自動再生の制限）。**T8-03**：iPhone ではタッチの `pointerdown` は数えられず、指を離したとき（`touchend`・`pointerup`・`click`）に許されるので、それらも聞く。音が止まっている間はジェスチャーのたびに再開を試み（電話・他のアプリの音のあとも）、ジェスチャーの中で無音を1つ鳴らす（古い WebKit の解禁）。iPhone のマナーモードでは鳴らない（Web Audio の既定。`navigator.audioSession` は変えない）。最初のジェスチャーで OS の音声合成にも空の発話を1つ送り、あとで台詞の読み上げがタップの外でも鳴るようにする。
  - ループの継ぎ目は、曲の終わりの前で次の再生を重ねるクロスフェードで隠す（MP3 の前後の無音）。曲の切り替えは1.5秒のクロスフェード。
  - ジングルの間は BGM の音量を下げる（ダッキング）。
  - 音量は全体・BGM・ジングル・効果の4つとミュート。アプリの設定（`game_settings` ではなく端末ごとの設定）に保存する。
  - ウィンドウが裏に回ったら止め、戻ったら続ける。
  - 実装：`apps/desktop/src/audio/`（`manager.ts`・`settings.ts`・`AudioSettings.tsx`）。音量は WebView の保存領域（`localStorage` の `etoile.audio.v1`、端末ごと）。読めないときは既定値（全体0.8・BGM0.6・ジングル0.8・効果0.6）。
  - ループの継ぎ目のクロスフェードは2秒（曲の長さの1/4まで）。ダッキングは BGM を0.3倍に下げ、ジングルの後0.6秒で戻す。
  - 効果音（ボタンのクリック）は素材を使わず短い音を合成する（効果音はアセットの種類に無いため）。音量の「効果」はこれにかかる。
  - **合成の効果音（T12-02、ADR-016）**：13種（タップ・決定・キャンセル・UP!・正解・不正解・ポイント・券の獲得・カードをめくる・ランクアップ・サック・タッチダウン・勝利）。音色は `apps/desktop/src/audio/synth.ts`（短い音の組み合わせ。めくる音・サックはノイズ）。**素材が先**：場面の出来事のジングル（`answer_correct`・`touchdown`・`win` など）にファイルがあればそれを鳴らし、無いときだけ合成の音で代わる（`SceneDirector.cue` と、画面から名前で呼ぶ `SceneDirector.sound`）。音量の「効果」と消音に従い、最初のタップで音が出るようになる（T8-03）まで鳴らない。画面が隠れている間も鳴らない。
  - ボタンは押すと鳴る（押したボタンの処理のあと。主ボタンは「決定」、ほかは「タップ」、`data-se` で別の音、シートの閉じるは「キャンセル」）。画面が自分で音を鳴らしたときは重ねない。同じ音は 90ms の間に1回（UP! が並んでも1回）。UP! の部品（`UpBurst`）が出ると「UP!」。券の獲得・めくる・ランクアップ・サックは、それを出す画面（T12-06・T12-08・T12-09）が `playSe` で呼ぶ。
  - 読めない・デコードできない曲は SceneDirector に知らせ、次の候補を選び直す。
- **FxPlayer**：演出動画を画面の上に重ねて1回再生する（音なし）。OS の「視差効果を減らす」（`prefers-reduced-motion`）がオンなら、文字のバナーにする。動画が無いときも文字のバナー。
  - 実装：`scene/FxPlayer.tsx`。クリックを受けない重ね表示（ゲームは止まらない）。バナーは1.8秒、動画は終わるか8秒で消える。待ちは3つまで（続けて起きても積み上がらない）。読めない動画は director に知らせてバナーにする。バナーの文言は `ja.json` の `fx.<出来事>`（演出動画の出来事すべてに必要、テストで確認）。
  - 画面に出すのは演出動画の出来事だけ（フィールドゴールなどジングルだけの出来事はバナーも出さない）。
  - 今つないでいる出来事：試合のタッチダウン（ユーザー）、勝ち・負け、イベントの結果の絆のレベルアップ（`level_up`）とコツ（`knack`、ジングルのみ）。`champion`・`playoff_berth`・`ability`・`memorial` などは素材の名前と文言を用意済みで、呼ぶ場所は今後つなぐ。
- **素材の状況の画面**：場面ごとに、使っている素材・足りない素材とアップロード先（T16-02、ADR-022 でプロンプトとコピーは外した。以下の「プロンプトとコピー」は記録）。実装：`scene/AssetStatus.tsx`（設定 →「素材の状況」）。全体と必須の数、場面ごと（舞台は開いた状態）に、使用中（背景はサムネイル）／足りない名前と今その代わりに出るもの（別の名前・グラデーション・無音・バナー）、アップロード先と名前、プロンプトとコピー。「足りないものだけ」で絞り込み、天気の差し替えは「任意」にたたむ。

## 8. プロンプト（`content/assets/prompts.json`）

> **T22-07（T16-02b）で `prompts.json`・`promptFor` と `docs/assets-todo.md` の Prompt の列を外した。** 画面からは T16-02 で外している。以下は記録として残す。

- 背景（AS-12、縦画面用）：縦2:3のスマートフォンのゲームの場面の背景（1024×1536）。人物なし、文字やロゴなし、実在のチーム・ブランドなし（架空のリーグ）。構図：見どころと奥行きは上半分に。キャラクターが中央に立つので、中央の縦の帯は落ち着かせる。下の4分の1は会話とボタンで一部隠れるので、床や地面だけにする。iPhone の縦長の画面では左右が切れるので、大事なものは幅の中央3分の2に収める。目線の高さのカメラ。写実に強く寄せた高品質な背景美術（アニメ調でも写真でもない）。場所・時間帯・天気の言い回しを差し込む。
- 横長（`_wide`、任意）：`prompts.json` の `bg.wide.template`。今までの16:9の文（2560px 以上、画面の中央から右にキャラクターが立つ前提の構図）。`assets-todo.md` の最後の「任意：横長の背景」の節に、必須の背景ごとに出す（数には入れない）。
- 画風の文（2026-12-05）：`Style: high-end semi-realistic environment art leaning strongly toward realism — realistic materials, light and atmosphere, cinematic soft lighting — to match key visuals of realistically rendered characters. Not anime-style, not a photograph.` 変えたら `pnpm assets:build` で `docs/assets-todo.md` を作り直す。
- **パリ（ADR-020、T14-04）**：場所の背景はパリにする（office＝窓の向こうに凱旋門とオスマン様式の屋根、practice_field＝上空を低く飛ぶ三角翼の超音速機と遠くの管制塔、stadium＝夜の新しいスタジアムと客席の向こうのパリ北部の灯り、city＝オスマン様式の通り・カフェのテラス・メトロの入口、apartment＝窓の外にパリの屋根と煙突、airport＝搭乗口の窓の外に三角翼の超音速機、camp＝フォンテーヌブローの森のそばの合宿所、night_view＝モンマルトルの階段から見る夜のパリ、night_drive＝夜のシャンゼリゼとコンコルド広場、cruise＝セーヌの遊覧船のデッキ、beach＝ノルマンディーの浜の縞のパラソル、festival＝音楽の日の通りと花火（提灯なし）、ほか）。三角翼の超音速機は特定の実在機に似せない。人物・文字・ロゴ・実在のチームとブランドなしの決まりは変えない。
- **注意**：夜のエッフェル塔の照明（きらめき）は、商用で使うときに許可が要るとされている。個人で遊ぶ分には問題ないが、公開するなら確かめる。
- BGM：場面と雰囲気、長さ（90〜150秒）、ループしやすいこと（終わりが始まりにつながる、フェードなし）、歌なし。
- ジングル：2〜5秒、出来事。演出動画：2〜6秒、文字・ロゴ・人物なし。

## 9. 足りない素材の一覧（`docs/assets-todo.md`、自動生成）

`scenes.json` から呼ばれうる名前のうち、manifest に無いもの。背景は場所×時間帯（縦。天気は任意として後ろに。最後に横長 `_wide` の任意の節）、BGM は場面×呼ばれうる雰囲気、ジングル・演出は出来事の一覧。先頭に `first` の10個。各行に名前（拡張子なし）とプロンプト。`first` の語がジングルと演出動画の両方にあるとき（`touchdown`・`win`）は、ジングルだけを先頭に数える。

## 10. アプリの中での取り込み（AS-13）

ADR-009 の追記（2026-12-07）。GitHub の `raw_assets/` に上げる仕組み（§3、**アプリの標準の素材**）はそのまま残し、それとは別に、ユーザーがアプリの中（iPhone の写真・ファイル）から**名前を付けずに**背景・BGM・ジングル・演出動画を取り込めるようにする。取り込んだ素材は**ユーザーデータ**で、リポジトリには入れない（ルール10）。実行時の通信はしない（ルール8）。

### 10.1 置き場所（AS-13a）

- 画像ライブラリ（`<ユーザーデータ>/art/`、すべてのセーブで共通）の `assets/` に置き、台帳は art.db の `user_assets`（`11` §7.3、`user_version = 3`。古いライブラリは開いたときに表が足される。今の行は変わらない）。
- ファイル：`assets/<SHA-256>.<拡張子>`（ハッシュは**取り込んだときのファイル**のもの。同じファイルを同じキーに2回入れない）、背景のサムネイル `assets/<ハッシュ>_thumb.webp`、演出動画の静止画 `assets/<ハッシュ>_poster.webp`。
- **背景**：取り込むときに Rust（`src-tauri/src/user_assets.rs`）が §1 と同じ大きさにする：長辺2560px・品質85の WebP（非可逆。`webp` クレート＝libwebp）と、長辺480px のサムネイル。**拡大はしない**。向きは**絵の形**で決める（高さ＞幅なら縦、正方形は横）。名前の `_wide` は使わない（名前が無いため）。PNG・JPEG・WebP、30MB まで。
- **BGM・ジングル**：ファイルのまま（MP3・M4A・WAV、25MB まで）。音量の調整（§1 の loudnorm）はしない。形式はファイルの先頭のバイトで判定する。長さ（秒）は WebView が読んで台帳に残す（無くてよい）。
- **演出動画**：ファイルのまま（MP4・MOV、30MB まで）。最初のコマは WebView が `<video>` から描いて送り、Rust が長辺1280px の WebP の静止画にする（ffmpeg を使わない）。
- **番号**：キーごとに1から。指定の番号が空いていればそれ、無ければ最後の次（自動）。
- **データの受け渡し**：ライブラリ全体の zip（`11` §4.3）に `assets/<ファイル>`（変換済みのまま）と `assets.json`（台帳の行）が入る。読み込みはファイルを戻してから、ファイルのある行だけ台帳に戻す（番号が埋まっていれば最後の次）。結果に「取り込んだ素材 n 件。」。
- Rust のコマンド：`asset_import`（本文はファイルのバイト列。ヘッダー `x-asset-kind`・`x-asset-key`・`x-asset-number`（なくてよい）・`x-asset-seconds`（なくてよい）・`x-asset-now`）、`asset_poster`（本文は静止画、ヘッダー `x-asset-hash`）、`asset_list`、`asset_remove`（1件。ほかの行が使っていなければファイルも消す）、`asset_clear`（キーの全部＝「アプリの標準に戻す」）。表示は独自プロトコル `etoile-art://<hash>/asset`・`asset-thumb`・`asset-poster`。
- キーの語（場所・時間帯・天気・場面・出来事）が正しいかは TypeScript（`packages/assets`）が決める。Rust は形（英小文字・数字・`_`）だけを確かめる。

### 10.2 選ばれ方（AS-13a）

- `packages/assets` の `withUserAssets(manifest, rows, url)` が、アプリの manifest に取り込んだ素材を足す：キーごとに**取り込んだ素材（番号の順）→ アプリの標準**の順に並べ、取り込んだ項目は `source: 'user'`・`file` は完全な URL。AssetProvider（`setUserAssets`）が起動時と取り込み・外したあとにこれを作り直し、SceneDirector が背景を選び直す（流れている曲のキーのファイルが変われば曲も選び直す）。
- **同じキーに取り込んだ素材があれば、アプリの標準より先**：キーの中で、読めるものが1つでもあれば取り込んだものだけから選び、無ければ（または全部読めなければ）アプリの標準から選ぶ。同じキーに複数あれば、番号つきと同じく順に使う（取り込んだものとアプリのものは別に数える）。
- **代わりの順**（§6：天気を外す → ほかの時間帯 → 近い場所 → グラデーション）は、取り込んだ素材とアプリの標準を合わせた候補で同じように回す。前のキーにアプリの標準があれば、後ろのキーに取り込んだ素材があっても前のキーを使う（場所と時間帯が合うほうを優先）。
- **向き**（AS-12）：キーの中で、取り込んだ素材があればその中で向きの順（縦の画面：縦 → 横、横の画面：横 → 縦を中央＋ぼかし）、無ければアプリの標準で同じ順。取り込んだ縦の絵は、同じキーのアプリの横長より先に出る【判断：ユーザーが選んで入れた絵を見せる】。
- 外したら（`asset_remove`・`asset_clear`）その場でアプリの標準（なければ代わりの順）に戻る。
- 演出動画：取り込んだ動画は、いったん全部を読んで blob の URL で再生する（独自プロトコルがバイト範囲の要求に答えないため。アプリの標準はそのまま）。
- 必須の素材の数（「素材の状況」の n / 138）は、合わせた manifest で数える（取り込んだ素材も埋まった数に入る）。

### 10.3 画面「素材」（AS-13b）

設定 →「素材」。画面の仕様は `06` §4.20。

- 種類のタブ（背景・BGM・ジングル・演出動画）。背景は場所の種類ごとのページ（毎日の舞台・学習・遠征と合宿・外出・恋愛・リカバリー施設＝§2 の33か所）に、場所×昼・夕方・夜のマス目（「取込／標準／なし」の印、天気の切り替え）。
- マスの画面：入っている絵（取り込んだもの → アプリの標準、全画面ビューア）、「写真から追加」「ファイルから追加」（複数、番号は自動）、取り込んだものごとの「外す」とキーの「アプリの標準に戻す」、（T16-02 で「プロンプトをコピー」は外した）。
- まとめて追加：名前が §2 に合うものはそのキー・番号で入れ（番号が埋まっていれば最後の次）、合わないものは確認の表で場所・時間帯・天気を選んでから入れる。
- BGM・ジングル・演出動画：キーごとの行（BGM は場面が呼ぶキー、ジングル・演出動画は出来事）。試しに鳴らす・見る、追加、外す、アプリの標準に戻す（プロンプトのコピーは T16-02 で外した）。
- 上に必須の素材の埋まっている数（取り込んだ素材とアプリの標準を合わせる）。総数は `allNeeds` から数える（今 171。指示の 138 は Phase 13 の場所を足す前の数、153 は T14-04 でパリの街の背景6つ×3時間帯を足す前の数）。
- 取り込むと AssetProvider を作り直す（`refreshUserAssets`）ので、その場で場面に出る。

- **乾杯（T17-05）**：ジングルの `toast`（勉強会の乾杯のグラスの音）。素材がなければ合成の効果音を鳴らす。

### 10.4 勉強会のボイス（ADR-023、T17-06）

- ふたりきりの勉強会（`02` §10.13）の特別ボイス。ユーザーが外で作った音声を、画面「素材」から取り込む（AS-13 と同じ置き場所の仕組み、名前は付けなくてよい）。
- 枠はキャラ×場面：`start`（始まり）・`right`（正解）・`streak5`・`streak10`（連続正解）・`wrong`（不正解）・`toast`（乾杯）・`end`（締め）。1つの枠に何本でも入れられ、順に回す（直前の1本は除く）。
- 形式は mp3・m4a・ogg・wav（バイト列で判定）。ボイスがない枠は文字（吹き出し）だけで進む。音量は「声」の音量（設定）に従う。
- リポジトリには入れない（ユーザーデータ、ルール10）。
- **実装（T17-06）**：
  - 置き場所は AS-13 の取り込んだ素材と同じ（art.db `user_assets`、`kind = 'voice'`、`key = '<キャラのキー>_<場面>'`、ファイルは `art/assets/<hash>.<ext>`）。受け渡しの zip にも同じく入る。Rust はバイト列で mp3・m4a・ogg（`OggS`）・wav を判定し、25MB まで。ogg はボイスだけ（BGM・ジングルは今までどおり）。
  - 画面「素材」に「勉強会のボイス」のタブ（ゲームを開いているときだけ。主要キャラの一覧がいるため）：キャラ（ボイスの本数つき）→ 場面の7行（本数、なければ「なし（文字だけ）」）→ シートで「ライブラリから追加」「ファイルから追加」（複数）、試しに鳴らす、外す。
  - 勉強会：その場面のセリフを出すときに、その枠の次の1本（番号順に、前に流した1本の次。端末の localStorage `etoile.studyVoice` に枠ごとの最後の番号）を流す。締めは締めのひと言が出たとき。幕の変わり目（`act2`・`act3`）は枠がないので文字だけ。一度に1本（新しいボイスが前のを止める）、流れている間は BGM を下げる。セッションを離れると止める。
  - 音量：設定の「音量」に「声（勉強会のボイス）」（既定 90）を足した（**判断**：これまで「声」の音量がなかったため。ミュートと全体にも従う）。
  - **判断**：iPhone の WebView で ogg が再生できない版では、その1本は鳴らない（文字は出る）。iPhone では m4a・mp3 をすすめる（ヘルプの文に形式を書いた）。
- **枠を広げた（T21-04、`02` §17.5）**：勉強会の7つに加えて、`home`（ホームの一言）・`cutin`（活躍のカットイン）・`mvp`（MVP）・`win`（勝利）。キーは同じ `<キャラのキー>_<場面>`、順に回すのも同じ（`audio/voice.ts` の `playVoice`、`@etoile/assets` の `STAGE_VOICE_SCENES`・`voiceKey`）。画面「素材」のタブ名は「キャラのボイス」にし、「勉強会」と「ホームと試合」の2つの見出しで並べる。
  - ホーム：イベント・場面・案内のない静かなホームで、舞台に立つ主要キャラのボイスをゲーム内の1日に1回（アプリを開いている間）。
  - カットイン：主要キャラの活躍（T20-04 の `star`）のときに、その人のボイス（効果音といっしょ）。
  - 結果：勝ったときは `win`（言う人は MVP が自チームの主要キャラならその人、ほかは自チームの主要キャラから試合ごとに1人、worker の `voiceKey`）。勝ちのボイスがない・勝っていないときは、主要キャラの MVP の `mvp`。一度に1本。
  - **判断**：設定の音量の名前を「声（キャラのボイス）」にした。
