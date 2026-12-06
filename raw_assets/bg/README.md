# 背景（raw_assets/bg/）

入力：PNG・JPEG・WebP。**縦2:3が基本**（iPhone の縦画面が基準。ChatGPT なら縦長の 1024×1536）。長辺 2560px 以上なら 1707×2560 に縮め、小さいものは拡大せずそのまま使います（警告が出ます）。

構図：人物・文字・ロゴなし。見どころと奥行きは**上半分**。キャラクターが**中央**に立つので、中央の縦の帯は落ち着かせる。**下の4分の1**は会話とボタンで一部隠れるので床や地面だけ。iPhone の縦長の画面では左右が切れるので、大事なものは**幅の中央3分の2**に。

横長（デスクトップ用、任意）：16:9・長辺 2560px 以上で、名前の**最後**に `_wide`。無くても、デスクトップでは縦の背景を中央に置き、左右をぼかして埋めます。

## 名前の形

`場所_時間帯[_天気][_番号][_wide]`

- 場所（28）：`office`、`locker`、`practice_field`、`stadium`、`gym`、`cafeteria`、`city`、`cafe`、`hotel`、`airport`、`beach`、`camp`、`cinema`、`aquarium`、`night_view`、`shopping`、`amusement_park`、`museum`、`bowling`、`food_stall`、`drive`、`night_drive`、`onsen`、`night_pool`、`cruise`、`festival`、`apartment`、`library`
- 時間帯：`day`、`evening`、`night`
- 天気（晴れは書かない）：`rain`、`snow`、`fog`

## 例

- `stadium_night.png` … スタジアム・夜・晴れ
- `stadium_night_rain.png` … スタジアム・夜・雨
- `practice_field_day.jpg` … 練習場・昼
- `city_evening_2.jpg` … 街・夕方の2枚目
- `office_day_wide.png` … 事務所・昼の横長（任意）
- `city_evening_2_wide.jpg` … 街・夕方の2枚目の横長（`_wide` は番号のあと）

素材が無いときは、天気を外す → ほかの時間帯 → 近い場所 → チームカラーのグラデーション、の順に代わりを使います。

## 共通のきまり

- 名前は**英小文字・数字・アンダースコア（`_`）だけ**。空白・大文字・ハイフン・日本語は使えません（拡張子だけは大文字でも可）。
- 1ファイル **25MB まで**（GitHub のブラウザからのアップロードの上限）。
- 同じ条件の差し替えは `_2`、`_3` … をつけます（番号なしが1番目）。ゲームは表示のたびに順に使います。
- 同じ名前でもう一度上げると置き換えです。
- アップロードの方法：GitHub のこのフォルダの画面で **Add file → Upload files**、ファイルをドラッグして **Commit changes**（main に直接）。数分で Actions が変換し、このフォルダからは消えます。
- 名前が合わないファイルはここに残り、ラベル `assets` の Issue に理由と近い正しい名前が出ます。
- 足りない素材とそのプロンプトは [`docs/assets-todo.md`](../../docs/assets-todo.md)。仕様は [`docs/12_assets.md`](../../docs/12_assets.md)。
