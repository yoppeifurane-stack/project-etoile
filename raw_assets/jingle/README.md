# ジングル（raw_assets/jingle/）

入力：MP3・WAV・OGG・M4A・FLAC。2〜5秒、歌なし。変換で −16 LUFS にそろえます。鳴っている間は BGM を下げます。

## 名前の形

`出来事[_番号]`

- 出来事：`touchdown`、`field_goal`、`safety`、`turnover`、`win`、`loss`、`tie`、`playoff_berth`、`champion`、`level_up`、`knack`、`ability`、`memorial`、`new_season`、`signing`、`notice`

## 例

- `touchdown.mp3`、`win.mp3`、`win_2.wav`

## 共通のきまり

- 名前は**英小文字・数字・アンダースコア（`_`）だけ**。空白・大文字・ハイフン・日本語は使えません（拡張子だけは大文字でも可）。
- 1ファイル **25MB まで**（GitHub のブラウザからのアップロードの上限）。
- 同じ条件の差し替えは `_2`、`_3` … をつけます（番号なしが1番目）。ゲームは表示のたびに順に使います。
- 同じ名前でもう一度上げると置き換えです。
- アップロードの方法：GitHub のこのフォルダの画面で **Add file → Upload files**、ファイルをドラッグして **Commit changes**（main に直接）。数分で Actions が変換し、このフォルダからは消えます。
- 名前が合わないファイルはここに残り、ラベル `assets` の Issue に理由と近い正しい名前が出ます。
- 足りない素材とそのプロンプトは [`docs/assets-todo.md`](../../docs/assets-todo.md)。仕様は [`docs/12_assets.md`](../../docs/12_assets.md)。
