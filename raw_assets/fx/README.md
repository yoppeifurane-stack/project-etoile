# 演出動画（raw_assets/fx/）

入力：MP4・MOV・WebM・GIF。2〜6秒（8秒を超えると警告）、音なし、文字・ロゴ・人物なし。変換で H.264 MP4（幅1280px）と最初のコマの画像にします。OS の「視差効果を減らす」がオンのときは文字のバナーになります。

## 名前の形

`出来事[_番号]`

- 出来事：`touchdown`、`win`、`loss`、`champion`、`level_up`、`ability`、`memorial`、`playoff_berth`

## 例

- `win.mp4`、`touchdown_2.gif`

## 共通のきまり

- 名前は**英小文字・数字・アンダースコア（`_`）だけ**。空白・大文字・ハイフン・日本語は使えません（拡張子だけは大文字でも可）。
- 1ファイル **25MB まで**（GitHub のブラウザからのアップロードの上限）。
- 同じ条件の差し替えは `_2`、`_3` … をつけます（番号なしが1番目）。ゲームは表示のたびに順に使います。
- 同じ名前でもう一度上げると置き換えです。
- アップロードの方法：GitHub のこのフォルダの画面で **Add file → Upload files**、ファイルをドラッグして **Commit changes**（main に直接）。数分で Actions が変換し、このフォルダからは消えます。
- 名前が合わないファイルはここに残り、ラベル `assets` の Issue に理由と近い正しい名前が出ます。
- 足りない素材とそのプロンプトは [`docs/assets-todo.md`](../../docs/assets-todo.md)。仕様は [`docs/12_assets.md`](../../docs/12_assets.md)。
