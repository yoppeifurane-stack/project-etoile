# Phase 12 の画面（T12-11）

`pnpm ui-shots --out docs/reports/T12` の結果（iPhone 3機種：`pro-max`・`se`、横の `desktop`）。
**前**は Phase 11 の終わりの `../ui-review/round-2/`（同じスクリプト、同じシード）。ユーザー画像は使っていない（取り込んだ絵はスクリプトが作るダミーの PNG）。

下の表は iPhone Pro Max（`pro-max/`）。`se/` も番号は同じ。`desktop/` は試合の段の番号が少し違う（観戦の実況を開く画面がない）。

| 画面 | 前（round-2） | 後（T12） | 変わったところ |
|---|---|---|---|
| ホーム（舞台・昼） | [07](../ui-review/round-2/pro-max/07-stage-day.jpg) | [07](pro-max/07-stage-day.jpg) | ゲームらしい見た目（T12-01）、育成画面のホーム（T12-03） |
| ホーム（夜） | [51](../ui-review/round-2/pro-max/51-stage-night.jpg) | [60](pro-max/60-stage-night.jpg) | 同上 |
| 練習 | [24](../ui-review/round-2/pro-max/24-TRAINING.jpg) | [24](pro-max/24-TRAINING.jpg) | 重点ユニットと練習レベル（T12-04） |
| 今週の成長 | [63](../ui-review/round-2/pro-max/63-growth.jpg) | [74](pro-max/74-growth.jpg) | 練習の日にその日のうちに上がる（T12-05）。週のまとめとして残す |
| 試合の観戦 | [54](../ui-review/round-2/pro-max/54-match-watch.jpg) | [63](pro-max/63-match-watch.jpg) | スコアとフィールドが中心のレース画面（T12-06） |
| 実況 | [55](../ui-review/round-2/pro-max/55-match-watch-log.jpg) | [64](pro-max/64-match-watch-log.jpg) | 要所だけ。全文はトグル |
| 見せ場の帯 | — | [66](pro-max/66-match-flash.jpg) | タッチダウン・サック・インターセプト |
| 能力のカットイン | — | [65](pro-max/65-match-cutin.jpg) | 顔・能力名・レアの色と形 |
| 試合の結果 | [57](../ui-review/round-2/pro-max/57-match-final.jpg) | [68](pro-max/68-match-final.jpg) | MVP（大きな絵・成績・一言） |
| 学習の入口 | [43](../ui-review/round-2/pro-max/43-learn-start.jpg) | [43](pro-max/43-learn-start.jpg) | ポイントと報酬（T12-07） |
| ポイントを使う | [38](../ui-review/round-2/pro-max/38-VOCABULARY-ポイントを使う.jpg) | [38](pro-max/38-VOCABULARY-ポイントを使う.jpg) | 特訓がその場で上がる（T12-05） |
| コラボ依頼券（3枚） | — | [47](pro-max/47-collab-cards-back.jpg)・[48](pro-max/48-collab-cards.jpg) | T12-08 |
| 依頼書・プロンプト | — | [49](pro-max/49-collab-sheet.jpg)・[50](pro-max/50-collab-prompt.jpg)・[51](pro-max/51-collab-sheet-art.jpg) | T12-09。プロンプトは別のシートで全文（T12-11） |
| 依頼書の一覧 | — | [52](pro-max/52-collab-requests.jpg) | T12-09 |
| 今日の1枚 | — | [53](pro-max/53-collab-today.jpg)・[54](pro-max/54-learn-start-today.jpg) | T12-10 |
| アルバムのコラボ | — | [55](pro-max/55-album-collab.jpg) | T12-10 |

## 点検で直したこと（T12-11）

- コラボの画面（依頼券・依頼書・一覧・今日の1枚）は横の画面で外に出ていた（親の containing block の中の fixed）。`document.body` へのポータルにした。
- iPhone で依頼書のプロンプト（`pre`）がスクロールし、SE で8px はみ出していた。プロンプトは別のシートで全文、高さ720px以下では参考絵と取り込んだ絵を小さくした。
- 試合の MVP に、成績のない C（EPA 0）が出ることがあった（攻撃の選手の EPA がマイナスの試合）。成績のある選手から選ぶようにした。
- 試合の見せ場（帯・カットイン）が続けて来ると2つめが見えなかった（同じ要素が残り、アニメーションが終わりの透明のまま）。見せ場ごとに新しい要素にした。
- MVP のカードは球団の色を暗くして重ね、明るい色でも白い字が読めるようにした。
- 帯とカットインは、撮るときだけアニメーションを途中で止めて写す（`ui-shots` の中だけ）。
- `pnpm layout-check` にコラボの7画面と、モーダルが画面の外に出ていないかの判定を足した（181画面すべて通る）。
