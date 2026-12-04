# 背景（raw_assets/bg/）

入力：PNG・JPEG・WebP。16:9、長辺 2560px 以上を推奨（小さいものはそのまま使い、警告が出ます）。人物・文字・ロゴなし、画面の中央から右はキャラクターが立つので空けておく。

## 名前の形

`場所_時間帯[_天気][_番号]`

- 場所（21）：`office`、`locker`、`practice_field`、`stadium`、`gym`、`cafeteria`、`city`、`cafe`、`hotel`、`airport`、`beach`、`camp`、`cinema`、`aquarium`、`night_view`、`shopping`、`amusement_park`、`museum`、`bowling`、`food_stall`、`drive`
- 時間帯：`day`、`evening`、`night`
- 天気（晴れは書かない）：`rain`、`snow`、`fog`

## 例

- `stadium_night.png` … スタジアム・夜・晴れ
- `stadium_night_rain.png` … スタジアム・夜・雨
- `practice_field_day.jpg` … 練習場・昼
- `city_evening_2.jpg` … 街・夕方の2枚目

素材が無いときは、天気を外す → ほかの時間帯 → 近い場所 → チームカラーのグラデーション、の順に代わりを使います。

## 共通のきまり

- 名前は**英小文字・数字・アンダースコア（`_`）だけ**。空白・大文字・ハイフン・日本語は使えません（拡張子だけは大文字でも可）。
- 1ファイル **25MB まで**（GitHub のブラウザからのアップロードの上限）。
- 同じ条件の差し替えは `_2`、`_3` … をつけます（番号なしが1番目）。ゲームは表示のたびに順に使います。
- 同じ名前でもう一度上げると置き換えです。
- アップロードの方法：GitHub のこのフォルダの画面で **Add file → Upload files**、ファイルをドラッグして **Commit changes**（main に直接）。数分で Actions が変換し、このフォルダからは消えます。
- 名前が合わないファイルはここに残り、ラベル `assets` の Issue に理由と近い正しい名前が出ます。
- 足りない素材とそのプロンプトは [`docs/assets-todo.md`](../../docs/assets-todo.md)。仕様は [`docs/12_assets.md`](../../docs/12_assets.md)。
