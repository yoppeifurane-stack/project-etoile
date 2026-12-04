# BGM（raw_assets/bgm/）

入力：MP3・WAV・OGG・M4A・FLAC。90〜150秒、ループしやすいもの（終わりが始まりにつながる、フェードなし）、歌なし。変換で MP3 192kbps・−18 LUFS にそろえます。

## 名前の形

`場面[_雰囲気][_番号]`

- 場面：`title`、`home`、`office`、`event`、`date`、`learning`、`match`、`result`、`offseason`、`playoff`、`draft`、`credits`
- 雰囲気：`calm`、`bright`、`warm`、`tense`、`sad`、`triumphant`、`romantic`、`playful`、`night`

## 例

- `home_calm.mp3` … ホーム画面・落ち着いた（夜）
- `home_bright.mp3` … ホーム画面・明るい（昼）
- `match_tense_2.wav` … 試合・緊張の2曲目

その雰囲気が無いときは近い雰囲気 → 同じ場面のほかの曲 → 今の曲を続ける → 無音、の順です。

## 共通のきまり

- 名前は**英小文字・数字・アンダースコア（`_`）だけ**。空白・大文字・ハイフン・日本語は使えません（拡張子だけは大文字でも可）。
- 1ファイル **25MB まで**（GitHub のブラウザからのアップロードの上限）。
- 同じ条件の差し替えは `_2`、`_3` … をつけます（番号なしが1番目）。ゲームは表示のたびに順に使います。
- 同じ名前でもう一度上げると置き換えです。
- アップロードの方法：GitHub のこのフォルダの画面で **Add file → Upload files**、ファイルをドラッグして **Commit changes**（main に直接）。数分で Actions が変換し、このフォルダからは消えます。
- 名前が合わないファイルはここに残り、ラベル `assets` の Issue に理由と近い正しい名前が出ます。
- 足りない素材とそのプロンプトは [`docs/assets-todo.md`](../../docs/assets-todo.md)。仕様は [`docs/12_assets.md`](../../docs/12_assets.md)。
