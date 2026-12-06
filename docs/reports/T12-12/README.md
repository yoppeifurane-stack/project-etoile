# T12-12〜T12-16 の前と後

`pnpm ui-shots --out docs/reports/T12-12` の結果（iPhone 縦：`pro-max`・`se`、横：`desktop`）。
**前**は T12-11 の終わりの `../T12/`（同じスクリプト・同じシード）。**後**は T12-16 の終わり（デザインの決まりと共通部品 T12-12、ホーム・練習 T12-13、チームのカード T12-14、イベント・学習・試合・コラボ T12-15、残りの全画面 T12-16）。
ユーザー画像は使っていない（取り込んだ絵はスクリプトが作るダミーの PNG）。

- 番号はスクリプトの撮る順。T12-14 でチームの画面が増えたので、前と後で番号がずれる。表は画面の名前で並べた。
- 「—」は前にない画面（T12-14 のカード表示・キャラの詳細・ビジュアル、T12-13 の練習の結果）。
- `error-worker`・`styleguide`（部品の見本）・`league-creating`（読み込み中）は表から外した。ファイルはフォルダーにある。

## 決まりから外したところ

- 試合の「このプレー」の詳しい内訳と、アセットの状態の詳しい一覧は、開いたり閉じたりする `details` のまま（中身が長く、ふだんは閉じておくため）。
- 肖像の切り抜きの拡大と、チーム・プレーブックの比重、肌の色は `range`（スライダー）のまま（連続した値で、タップの段階にすると細かく合わせられない）。デザインの色に合わせた。
- 数の入力（契約の年俸・保証、学習の 1日の新しいカード）と名前の入力は、デザインの入力欄（白い角丸）にした。

## iPhone Pro Max

| 画面 | 前（T12） | 後（T12-16） |
|---|---|---|
| title | ![前](../T12/pro-max/01-title.jpg) | ![後](pro-max/02-title.jpg) |
| title-load | ![前](../T12/pro-max/02-title-load.jpg) | ![後](pro-max/03-title-load.jpg) |
| title-transfer | ![前](../T12/pro-max/03-title-transfer.jpg) | ![後](pro-max/04-title-transfer.jpg) |
| newgame | ![前](../T12/pro-max/04-newgame.jpg) | ![後](pro-max/05-newgame.jpg) |
| stage-opening | ![前](../T12/pro-max/06-stage-opening.jpg) | ![後](pro-max/07-stage-opening.jpg) |
| stage-day | ![前](../T12/pro-max/07-stage-day.jpg) | ![後](pro-max/08-stage-day.jpg) |
| DASHBOARD | ![前](../T12/pro-max/08-DASHBOARD.jpg) | ![後](pro-max/09-DASHBOARD.jpg) |
| ROSTER | ![前](../T12/pro-max/09-ROSTER.jpg) | ![後](pro-max/10-ROSTER.jpg) |
| ROSTER-一覧 | — | ![後](pro-max/11-ROSTER-一覧.jpg) |
| ROSTER-デプス | — | ![後](pro-max/12-ROSTER-デプス.jpg) |
| ROSTER-main | — | ![後](pro-max/13-ROSTER-main.jpg) |
| ROSTER-player | ![前](../T12/pro-max/15-ROSTER-player.jpg) | ![後](pro-max/14-ROSTER-player.jpg) |
| ROSTER-player-特殊能力 | ![前](../T12/pro-max/17-ROSTER-player-特殊能力.jpg) | ![後](pro-max/15-ROSTER-player-特殊能力.jpg) |
| ROSTER-player-プロフィール | — | ![後](pro-max/16-ROSTER-player-プロフィール.jpg) |
| ROSTER-player-attrs | — | ![後](pro-max/17-ROSTER-player-attrs.jpg) |
| ROSTER-player-costume | — | ![後](pro-max/18-ROSTER-player-costume.jpg) |
| ROSTER-visual | — | ![後](pro-max/19-ROSTER-visual.jpg) |
| TACTICS | ![前](../T12/pro-max/21-TACTICS.jpg) | ![後](pro-max/20-TACTICS.jpg) |
| TACTICS-プレーブック | ![前](../T12/pro-max/22-TACTICS-プレーブック.jpg) | ![後](pro-max/21-TACTICS-プレーブック.jpg) |
| TACTICS-相手スカウティング | ![前](../T12/pro-max/23-TACTICS-相手スカウティング.jpg) | ![後](pro-max/22-TACTICS-相手スカウティング.jpg) |
| TRAINING | ![前](../T12/pro-max/24-TRAINING.jpg) | ![後](pro-max/23-TRAINING.jpg) |
| MATCHES | ![前](../T12/pro-max/25-MATCHES.jpg) | ![後](pro-max/24-MATCHES.jpg) |
| SCOUTING | ![前](../T12/pro-max/26-SCOUTING.jpg) | ![後](pro-max/25-SCOUTING.jpg) |
| SCOUTING-新人候補 | ![前](../T12/pro-max/27-SCOUTING-新人候補.jpg) | ![後](pro-max/26-SCOUTING-新人候補.jpg) |
| SCOUTING-ドラフト | ![前](../T12/pro-max/28-SCOUTING-ドラフト.jpg) | ![後](pro-max/27-SCOUTING-ドラフト.jpg) |
| CONTRACTS | ![前](../T12/pro-max/29-CONTRACTS.jpg) | ![後](pro-max/28-CONTRACTS.jpg) |
| CONTRACTS-FA | ![前](../T12/pro-max/30-CONTRACTS-FA.jpg) | ![後](pro-max/29-CONTRACTS-FA.jpg) |
| CONTRACTS-トレード | ![前](../T12/pro-max/31-CONTRACTS-トレード.jpg) | ![後](pro-max/30-CONTRACTS-トレード.jpg) |
| FINANCE | ![前](../T12/pro-max/32-FINANCE.jpg) | ![後](pro-max/31-FINANCE.jpg) |
| FINANCE-スタッフ | ![前](../T12/pro-max/33-FINANCE-スタッフ.jpg) | ![後](pro-max/32-FINANCE-スタッフ.jpg) |
| CHARACTERS | ![前](../T12/pro-max/34-CHARACTERS.jpg) | ![後](pro-max/33-CHARACTERS.jpg) |
| CHARACTERS-アルバム・回想 | ![前](../T12/pro-max/35-CHARACTERS-アルバム・回想.jpg) | ![後](pro-max/34-CHARACTERS-アルバム・回想.jpg) |
| CHARACTERS-profile | ![前](../T12/pro-max/36-CHARACTERS-profile.jpg) | ![後](pro-max/35-CHARACTERS-profile.jpg) |
| VOCABULARY | ![前](../T12/pro-max/37-VOCABULARY.jpg) | ![後](pro-max/36-VOCABULARY.jpg) |
| VOCABULARY-ポイントを使う | ![前](../T12/pro-max/38-VOCABULARY-ポイントを使う.jpg) | ![後](pro-max/37-VOCABULARY-ポイントを使う.jpg) |
| VOCABULARY-統計 | ![前](../T12/pro-max/39-VOCABULARY-統計.jpg) | ![後](pro-max/38-VOCABULARY-統計.jpg) |
| VOCABULARY-デッキ | ![前](../T12/pro-max/40-VOCABULARY-デッキ.jpg) | ![後](pro-max/39-VOCABULARY-デッキ.jpg) |
| VOCABULARY-設定 | ![前](../T12/pro-max/41-VOCABULARY-設定.jpg) | ![後](pro-max/40-VOCABULARY-設定.jpg) |
| SETTINGS | ![前](../T12/pro-max/42-SETTINGS.jpg) | ![後](pro-max/41-SETTINGS.jpg) |
| learn-start | ![前](../T12/pro-max/43-learn-start.jpg) | ![後](pro-max/42-learn-start.jpg) |
| learn-card | ![前](../T12/pro-max/44-learn-card.jpg) | ![後](pro-max/43-learn-card.jpg) |
| learn-answer | ![前](../T12/pro-max/45-learn-answer.jpg) | ![後](pro-max/44-learn-answer.jpg) |
| learn-end | ![前](../T12/pro-max/46-learn-end.jpg) | ![後](pro-max/45-learn-end.jpg) |
| collab-cards-back | ![前](../T12/pro-max/47-collab-cards-back.jpg) | ![後](pro-max/46-collab-cards-back.jpg) |
| collab-cards | ![前](../T12/pro-max/48-collab-cards.jpg) | ![後](pro-max/47-collab-cards.jpg) |
| collab-sheet | ![前](../T12/pro-max/49-collab-sheet.jpg) | ![後](pro-max/48-collab-sheet.jpg) |
| collab-prompt | ![前](../T12/pro-max/50-collab-prompt.jpg) | ![後](pro-max/49-collab-prompt.jpg) |
| collab-sheet-art | ![前](../T12/pro-max/51-collab-sheet-art.jpg) | ![後](pro-max/50-collab-sheet-art.jpg) |
| collab-requests | ![前](../T12/pro-max/52-collab-requests.jpg) | ![後](pro-max/51-collab-requests.jpg) |
| collab-today | ![前](../T12/pro-max/53-collab-today.jpg) | ![後](pro-max/52-collab-today.jpg) |
| learn-start-today | ![前](../T12/pro-max/54-learn-start-today.jpg) | ![後](pro-max/53-learn-start-today.jpg) |
| album-collab | ![前](../T12/pro-max/55-album-collab.jpg) | ![後](pro-max/54-album-collab.jpg) |
| help | ![前](../T12/pro-max/56-help.jpg) | ![後](pro-max/55-help.jpg) |
| help-glossary | ![前](../T12/pro-max/57-help-glossary.jpg) | ![後](pro-max/56-help-glossary.jpg) |
| event-lines | ![前](../T12/pro-max/58-event-lines.jpg) | ![後](pro-max/57-event-lines.jpg) |
| event-choices | ![前](../T12/pro-max/59-event-choices.jpg) | ![後](pro-max/58-event-choices.jpg) |
| stage-night | ![前](../T12/pro-max/60-stage-night.jpg) | ![後](pro-max/59-stage-night.jpg) |
| match-before | ![前](../T12/pro-max/61-match-before.jpg) | ![後](pro-max/60-match-before.jpg) |
| match-watch-guide | ![前](../T12/pro-max/62-match-watch-guide.jpg) | ![後](pro-max/61-match-watch-guide.jpg) |
| match-watch | ![前](../T12/pro-max/63-match-watch.jpg) | ![後](pro-max/62-match-watch.jpg) |
| match-watch-log | ![前](../T12/pro-max/64-match-watch-log.jpg) | ![後](pro-max/63-match-watch-log.jpg) |
| match-cutin | ![前](../T12/pro-max/65-match-cutin.jpg) | ![後](pro-max/64-match-cutin.jpg) |
| match-flash | ![前](../T12/pro-max/66-match-flash.jpg) | ![後](pro-max/65-match-flash.jpg) |
| match-halftime | ![前](../T12/pro-max/67-match-halftime.jpg) | ![後](pro-max/66-match-halftime.jpg) |
| match-final | ![前](../T12/pro-max/68-match-final.jpg) | ![後](pro-max/67-match-final.jpg) |
| match-report | ![前](../T12/pro-max/69-match-report.jpg) | ![後](pro-max/68-match-report.jpg) |
| match-report-成績 | ![前](../T12/pro-max/70-match-report-成績.jpg) | ![後](pro-max/69-match-report-成績.jpg) |
| match-report-ドライブ | ![前](../T12/pro-max/71-match-report-ドライブ.jpg) | ![後](pro-max/70-match-report-ドライブ.jpg) |
| match-report-キープレー | ![前](../T12/pro-max/72-match-report-キープレー.jpg) | ![後](pro-max/71-match-report-キープレー.jpg) |
| growth-coming | ![前](../T12/pro-max/73-growth-coming.jpg) | ![後](pro-max/72-growth-coming.jpg) |
| growth | ![前](../T12/pro-max/74-growth.jpg) | ![後](pro-max/73-growth.jpg) |
| practice-result | — | ![後](pro-max/74-practice-result.jpg) |

## iPhone SE

| 画面 | 前（T12） | 後（T12-16） |
|---|---|---|
| title | ![前](../T12/se/01-title.jpg) | ![後](se/02-title.jpg) |
| title-load | ![前](../T12/se/02-title-load.jpg) | ![後](se/03-title-load.jpg) |
| title-transfer | ![前](../T12/se/03-title-transfer.jpg) | ![後](se/04-title-transfer.jpg) |
| newgame | ![前](../T12/se/04-newgame.jpg) | ![後](se/05-newgame.jpg) |
| stage-opening | ![前](../T12/se/06-stage-opening.jpg) | ![後](se/07-stage-opening.jpg) |
| stage-day | ![前](../T12/se/07-stage-day.jpg) | ![後](se/08-stage-day.jpg) |
| DASHBOARD | ![前](../T12/se/08-DASHBOARD.jpg) | ![後](se/09-DASHBOARD.jpg) |
| ROSTER | ![前](../T12/se/09-ROSTER.jpg) | ![後](se/10-ROSTER.jpg) |
| ROSTER-一覧 | — | ![後](se/11-ROSTER-一覧.jpg) |
| ROSTER-デプス | — | ![後](se/12-ROSTER-デプス.jpg) |
| ROSTER-main | — | ![後](se/13-ROSTER-main.jpg) |
| ROSTER-player | ![前](../T12/se/15-ROSTER-player.jpg) | ![後](se/14-ROSTER-player.jpg) |
| ROSTER-player-特殊能力 | ![前](../T12/se/17-ROSTER-player-特殊能力.jpg) | ![後](se/15-ROSTER-player-特殊能力.jpg) |
| ROSTER-player-プロフィール | — | ![後](se/16-ROSTER-player-プロフィール.jpg) |
| ROSTER-player-attrs | — | ![後](se/17-ROSTER-player-attrs.jpg) |
| ROSTER-player-costume | — | ![後](se/18-ROSTER-player-costume.jpg) |
| ROSTER-visual | — | ![後](se/19-ROSTER-visual.jpg) |
| TACTICS | ![前](../T12/se/21-TACTICS.jpg) | ![後](se/20-TACTICS.jpg) |
| TACTICS-プレーブック | ![前](../T12/se/22-TACTICS-プレーブック.jpg) | ![後](se/21-TACTICS-プレーブック.jpg) |
| TACTICS-相手スカウティング | ![前](../T12/se/23-TACTICS-相手スカウティング.jpg) | ![後](se/22-TACTICS-相手スカウティング.jpg) |
| TRAINING | ![前](../T12/se/24-TRAINING.jpg) | ![後](se/23-TRAINING.jpg) |
| MATCHES | ![前](../T12/se/25-MATCHES.jpg) | ![後](se/24-MATCHES.jpg) |
| SCOUTING | ![前](../T12/se/26-SCOUTING.jpg) | ![後](se/25-SCOUTING.jpg) |
| SCOUTING-新人候補 | ![前](../T12/se/27-SCOUTING-新人候補.jpg) | ![後](se/26-SCOUTING-新人候補.jpg) |
| SCOUTING-ドラフト | ![前](../T12/se/28-SCOUTING-ドラフト.jpg) | ![後](se/27-SCOUTING-ドラフト.jpg) |
| CONTRACTS | ![前](../T12/se/29-CONTRACTS.jpg) | ![後](se/28-CONTRACTS.jpg) |
| CONTRACTS-FA | ![前](../T12/se/30-CONTRACTS-FA.jpg) | ![後](se/29-CONTRACTS-FA.jpg) |
| CONTRACTS-トレード | ![前](../T12/se/31-CONTRACTS-トレード.jpg) | ![後](se/30-CONTRACTS-トレード.jpg) |
| FINANCE | ![前](../T12/se/32-FINANCE.jpg) | ![後](se/31-FINANCE.jpg) |
| FINANCE-スタッフ | ![前](../T12/se/33-FINANCE-スタッフ.jpg) | ![後](se/32-FINANCE-スタッフ.jpg) |
| CHARACTERS | ![前](../T12/se/34-CHARACTERS.jpg) | ![後](se/33-CHARACTERS.jpg) |
| CHARACTERS-アルバム・回想 | ![前](../T12/se/35-CHARACTERS-アルバム・回想.jpg) | ![後](se/34-CHARACTERS-アルバム・回想.jpg) |
| CHARACTERS-profile | ![前](../T12/se/36-CHARACTERS-profile.jpg) | ![後](se/35-CHARACTERS-profile.jpg) |
| VOCABULARY | ![前](../T12/se/37-VOCABULARY.jpg) | ![後](se/36-VOCABULARY.jpg) |
| VOCABULARY-ポイントを使う | ![前](../T12/se/38-VOCABULARY-ポイントを使う.jpg) | ![後](se/37-VOCABULARY-ポイントを使う.jpg) |
| VOCABULARY-統計 | ![前](../T12/se/39-VOCABULARY-統計.jpg) | ![後](se/38-VOCABULARY-統計.jpg) |
| VOCABULARY-デッキ | ![前](../T12/se/40-VOCABULARY-デッキ.jpg) | ![後](se/39-VOCABULARY-デッキ.jpg) |
| VOCABULARY-設定 | ![前](../T12/se/41-VOCABULARY-設定.jpg) | ![後](se/40-VOCABULARY-設定.jpg) |
| SETTINGS | ![前](../T12/se/42-SETTINGS.jpg) | ![後](se/41-SETTINGS.jpg) |
| learn-start | ![前](../T12/se/43-learn-start.jpg) | ![後](se/42-learn-start.jpg) |
| learn-card | ![前](../T12/se/44-learn-card.jpg) | ![後](se/43-learn-card.jpg) |
| learn-answer | ![前](../T12/se/45-learn-answer.jpg) | ![後](se/44-learn-answer.jpg) |
| learn-end | ![前](../T12/se/46-learn-end.jpg) | ![後](se/45-learn-end.jpg) |
| collab-cards-back | ![前](../T12/se/47-collab-cards-back.jpg) | ![後](se/46-collab-cards-back.jpg) |
| collab-cards | ![前](../T12/se/48-collab-cards.jpg) | ![後](se/47-collab-cards.jpg) |
| collab-sheet | ![前](../T12/se/49-collab-sheet.jpg) | ![後](se/48-collab-sheet.jpg) |
| collab-prompt | ![前](../T12/se/50-collab-prompt.jpg) | ![後](se/49-collab-prompt.jpg) |
| collab-sheet-art | ![前](../T12/se/51-collab-sheet-art.jpg) | ![後](se/50-collab-sheet-art.jpg) |
| collab-requests | ![前](../T12/se/52-collab-requests.jpg) | ![後](se/51-collab-requests.jpg) |
| collab-today | ![前](../T12/se/53-collab-today.jpg) | ![後](se/52-collab-today.jpg) |
| learn-start-today | ![前](../T12/se/54-learn-start-today.jpg) | ![後](se/53-learn-start-today.jpg) |
| album-collab | ![前](../T12/se/55-album-collab.jpg) | ![後](se/54-album-collab.jpg) |
| help | ![前](../T12/se/56-help.jpg) | ![後](se/55-help.jpg) |
| help-glossary | ![前](../T12/se/57-help-glossary.jpg) | ![後](se/56-help-glossary.jpg) |
| event-lines | ![前](../T12/se/58-event-lines.jpg) | ![後](se/57-event-lines.jpg) |
| event-choices | ![前](../T12/se/59-event-choices.jpg) | ![後](se/58-event-choices.jpg) |
| stage-night | ![前](../T12/se/60-stage-night.jpg) | ![後](se/59-stage-night.jpg) |
| match-before | ![前](../T12/se/61-match-before.jpg) | ![後](se/60-match-before.jpg) |
| match-watch-guide | ![前](../T12/se/62-match-watch-guide.jpg) | ![後](se/61-match-watch-guide.jpg) |
| match-watch | ![前](../T12/se/63-match-watch.jpg) | ![後](se/62-match-watch.jpg) |
| match-watch-log | ![前](../T12/se/64-match-watch-log.jpg) | ![後](se/63-match-watch-log.jpg) |
| match-cutin | ![前](../T12/se/65-match-cutin.jpg) | ![後](se/64-match-cutin.jpg) |
| match-flash | ![前](../T12/se/66-match-flash.jpg) | ![後](se/65-match-flash.jpg) |
| match-halftime | ![前](../T12/se/67-match-halftime.jpg) | ![後](se/66-match-halftime.jpg) |
| match-final | ![前](../T12/se/68-match-final.jpg) | ![後](se/67-match-final.jpg) |
| match-report | ![前](../T12/se/69-match-report.jpg) | ![後](se/68-match-report.jpg) |
| match-report-成績 | ![前](../T12/se/70-match-report-成績.jpg) | ![後](se/69-match-report-成績.jpg) |
| match-report-ドライブ | ![前](../T12/se/71-match-report-ドライブ.jpg) | ![後](se/70-match-report-ドライブ.jpg) |
| match-report-キープレー | ![前](../T12/se/72-match-report-キープレー.jpg) | ![後](se/71-match-report-キープレー.jpg) |
| growth-coming | ![前](../T12/se/73-growth-coming.jpg) | ![後](se/72-growth-coming.jpg) |
| growth | ![前](../T12/se/74-growth.jpg) | ![後](se/73-growth.jpg) |
| practice-result | — | ![後](se/74-practice-result.jpg) |

## 横画面（デスクトップ）

| 画面 | 前（T12） | 後（T12-16） |
|---|---|---|
| title | ![前](../T12/desktop/01-title.jpg) | ![後](desktop/02-title.jpg) |
| title-load | ![前](../T12/desktop/02-title-load.jpg) | ![後](desktop/03-title-load.jpg) |
| title-transfer | ![前](../T12/desktop/03-title-transfer.jpg) | ![後](desktop/04-title-transfer.jpg) |
| newgame | ![前](../T12/desktop/04-newgame.jpg) | ![後](desktop/05-newgame.jpg) |
| stage-opening | ![前](../T12/desktop/06-stage-opening.jpg) | ![後](desktop/07-stage-opening.jpg) |
| stage-day | ![前](../T12/desktop/07-stage-day.jpg) | ![後](desktop/08-stage-day.jpg) |
| DASHBOARD | ![前](../T12/desktop/08-DASHBOARD.jpg) | ![後](desktop/09-DASHBOARD.jpg) |
| ROSTER | ![前](../T12/desktop/09-ROSTER.jpg) | ![後](desktop/10-ROSTER.jpg) |
| ROSTER-一覧 | — | ![後](desktop/11-ROSTER-一覧.jpg) |
| ROSTER-デプス | — | ![後](desktop/12-ROSTER-デプス.jpg) |
| ROSTER-main | — | ![後](desktop/13-ROSTER-main.jpg) |
| ROSTER-player | ![前](../T12/desktop/15-ROSTER-player.jpg) | ![後](desktop/14-ROSTER-player.jpg) |
| ROSTER-player-特殊能力 | ![前](../T12/desktop/17-ROSTER-player-特殊能力.jpg) | ![後](desktop/15-ROSTER-player-特殊能力.jpg) |
| ROSTER-player-プロフィール | — | ![後](desktop/16-ROSTER-player-プロフィール.jpg) |
| ROSTER-player-attrs | — | ![後](desktop/17-ROSTER-player-attrs.jpg) |
| ROSTER-player-costume | — | ![後](desktop/18-ROSTER-player-costume.jpg) |
| ROSTER-visual | — | ![後](desktop/19-ROSTER-visual.jpg) |
| TACTICS | ![前](../T12/desktop/21-TACTICS.jpg) | ![後](desktop/20-TACTICS.jpg) |
| TACTICS-プレーブック | ![前](../T12/desktop/22-TACTICS-プレーブック.jpg) | ![後](desktop/21-TACTICS-プレーブック.jpg) |
| TACTICS-相手スカウティング | ![前](../T12/desktop/23-TACTICS-相手スカウティング.jpg) | ![後](desktop/22-TACTICS-相手スカウティング.jpg) |
| TRAINING | ![前](../T12/desktop/24-TRAINING.jpg) | ![後](desktop/23-TRAINING.jpg) |
| MATCHES | ![前](../T12/desktop/25-MATCHES.jpg) | ![後](desktop/24-MATCHES.jpg) |
| SCOUTING | ![前](../T12/desktop/26-SCOUTING.jpg) | ![後](desktop/25-SCOUTING.jpg) |
| SCOUTING-新人候補 | ![前](../T12/desktop/27-SCOUTING-新人候補.jpg) | ![後](desktop/26-SCOUTING-新人候補.jpg) |
| SCOUTING-ドラフト | ![前](../T12/desktop/28-SCOUTING-ドラフト.jpg) | ![後](desktop/27-SCOUTING-ドラフト.jpg) |
| CONTRACTS | ![前](../T12/desktop/29-CONTRACTS.jpg) | ![後](desktop/28-CONTRACTS.jpg) |
| CONTRACTS-FA | ![前](../T12/desktop/30-CONTRACTS-FA.jpg) | ![後](desktop/29-CONTRACTS-FA.jpg) |
| CONTRACTS-トレード | ![前](../T12/desktop/31-CONTRACTS-トレード.jpg) | ![後](desktop/30-CONTRACTS-トレード.jpg) |
| FINANCE | ![前](../T12/desktop/32-FINANCE.jpg) | ![後](desktop/31-FINANCE.jpg) |
| FINANCE-スタッフ | ![前](../T12/desktop/33-FINANCE-スタッフ.jpg) | ![後](desktop/32-FINANCE-スタッフ.jpg) |
| CHARACTERS | ![前](../T12/desktop/34-CHARACTERS.jpg) | ![後](desktop/33-CHARACTERS.jpg) |
| CHARACTERS-アルバム・回想 | ![前](../T12/desktop/35-CHARACTERS-アルバム・回想.jpg) | ![後](desktop/34-CHARACTERS-アルバム・回想.jpg) |
| CHARACTERS-profile | ![前](../T12/desktop/36-CHARACTERS-profile.jpg) | ![後](desktop/35-CHARACTERS-profile.jpg) |
| VOCABULARY | ![前](../T12/desktop/37-VOCABULARY.jpg) | ![後](desktop/36-VOCABULARY.jpg) |
| VOCABULARY-ポイントを使う | ![前](../T12/desktop/38-VOCABULARY-ポイントを使う.jpg) | ![後](desktop/37-VOCABULARY-ポイントを使う.jpg) |
| VOCABULARY-統計 | ![前](../T12/desktop/39-VOCABULARY-統計.jpg) | ![後](desktop/38-VOCABULARY-統計.jpg) |
| VOCABULARY-デッキ | ![前](../T12/desktop/40-VOCABULARY-デッキ.jpg) | ![後](desktop/39-VOCABULARY-デッキ.jpg) |
| VOCABULARY-設定 | ![前](../T12/desktop/41-VOCABULARY-設定.jpg) | ![後](desktop/40-VOCABULARY-設定.jpg) |
| SETTINGS | ![前](../T12/desktop/42-SETTINGS.jpg) | ![後](desktop/41-SETTINGS.jpg) |
| learn-start | ![前](../T12/desktop/43-learn-start.jpg) | ![後](desktop/42-learn-start.jpg) |
| learn-card | ![前](../T12/desktop/44-learn-card.jpg) | ![後](desktop/43-learn-card.jpg) |
| learn-answer | ![前](../T12/desktop/45-learn-answer.jpg) | ![後](desktop/44-learn-answer.jpg) |
| learn-end | ![前](../T12/desktop/46-learn-end.jpg) | ![後](desktop/45-learn-end.jpg) |
| collab-cards-back | ![前](../T12/desktop/47-collab-cards-back.jpg) | ![後](desktop/46-collab-cards-back.jpg) |
| collab-cards | ![前](../T12/desktop/48-collab-cards.jpg) | ![後](desktop/47-collab-cards.jpg) |
| collab-sheet | ![前](../T12/desktop/49-collab-sheet.jpg) | ![後](desktop/48-collab-sheet.jpg) |
| collab-prompt | ![前](../T12/desktop/50-collab-prompt.jpg) | ![後](desktop/49-collab-prompt.jpg) |
| collab-sheet-art | ![前](../T12/desktop/51-collab-sheet-art.jpg) | ![後](desktop/50-collab-sheet-art.jpg) |
| collab-requests | ![前](../T12/desktop/52-collab-requests.jpg) | ![後](desktop/51-collab-requests.jpg) |
| collab-today | ![前](../T12/desktop/53-collab-today.jpg) | ![後](desktop/52-collab-today.jpg) |
| learn-start-today | ![前](../T12/desktop/54-learn-start-today.jpg) | ![後](desktop/53-learn-start-today.jpg) |
| album-collab | ![前](../T12/desktop/55-album-collab.jpg) | ![後](desktop/54-album-collab.jpg) |
| help | ![前](../T12/desktop/56-help.jpg) | ![後](desktop/55-help.jpg) |
| help-glossary | ![前](../T12/desktop/57-help-glossary.jpg) | ![後](desktop/56-help-glossary.jpg) |
| event-lines | ![前](../T12/desktop/58-event-lines.jpg) | ![後](desktop/57-event-lines.jpg) |
| event-choices | ![前](../T12/desktop/59-event-choices.jpg) | ![後](desktop/58-event-choices.jpg) |
| stage-night | ![前](../T12/desktop/60-stage-night.jpg) | ![後](desktop/59-stage-night.jpg) |
| match-before | ![前](../T12/desktop/61-match-before.jpg) | ![後](desktop/60-match-before.jpg) |
| match-watch-guide | ![前](../T12/desktop/62-match-watch-guide.jpg) | ![後](desktop/61-match-watch-guide.jpg) |
| match-watch | ![前](../T12/desktop/63-match-watch.jpg) | ![後](desktop/62-match-watch.jpg) |
| match-cutin | ![前](../T12/desktop/64-match-cutin.jpg) | ![後](desktop/63-match-cutin.jpg) |
| match-flash | ![前](../T12/desktop/65-match-flash.jpg) | ![後](desktop/64-match-flash.jpg) |
| match-halftime | ![前](../T12/desktop/66-match-halftime.jpg) | ![後](desktop/65-match-halftime.jpg) |
| match-final | ![前](../T12/desktop/67-match-final.jpg) | ![後](desktop/66-match-final.jpg) |
| match-report | ![前](../T12/desktop/68-match-report.jpg) | ![後](desktop/67-match-report.jpg) |
| growth-coming | ![前](../T12/desktop/69-growth-coming.jpg) | ![後](desktop/68-growth-coming.jpg) |
| growth | ![前](../T12/desktop/70-growth.jpg) | ![後](desktop/69-growth.jpg) |
| practice-result | — | ![後](desktop/70-practice-result.jpg) |
