# T10-02 縦画面のスクロールの違反（ADR-015）

`pnpm layout-check --scroll-report <file>` が出す一覧。判定（iPhone の縦3機種、メニューのすべての節・その中のタブ・選手詳細とそのタブ）：

- 文書が縦にも横にもスクロールしない。
- overflow が auto / scroll の要素で、中身が見えている大きさより大きいものがない（↕ ↔）。
- 画面の中（`.main`・Sheet）に画面より幅の広いものがない（ページに分かれた要素は、ページごとの箱で測る）。
- ページの下で切れているものがない（1ページより高い要素）。

`--strict-scroll` で違反があると失敗にする（T10-10 で既定にする）。

## 1. T10-02 の前（16 Pro Max のみ）

画面の数：35、違反のある画面：25

| 機種 | 画面 | 違反 |
|---|---|---|
| iphone-16-pro-max | DASHBOARD | page scrolls ↕ (972 > 956) |
| iphone-16-pro-max | ROSTER | page scrolls ↕ (2875 > 956)<br>div.table-wrap scrolls ↔ (893 > 424)<br>table.roster-table wider than the screen (893 > 440)<br>thead wider than the screen (893 > 440)<br>tr wider than the screen (893 > 440)<br>tbody wider than the screen (893 > 440)<br>…ほか1 |
| iphone-16-pro-max | ROSTER/デプスチャート | page scrolls ↕ (1324 > 956)<br>div.field.field-offense scrolls ↔ (752 > 424) |
| iphone-16-pro-max | ROSTER/ビジュアル設定 | page scrolls ↕ (4314 > 956) |
| iphone-16-pro-max | ROSTER/カード | page scrolls ↕ (4314 > 956) |
| iphone-16-pro-max | ROSTER/能力値 | page scrolls ↕ (4314 > 956) |
| iphone-16-pro-max | ROSTER/契約 | page scrolls ↕ (4314 > 956) |
| iphone-16-pro-max | ROSTER/状態 | page scrolls ↕ (4314 > 956) |
| iphone-16-pro-max | ROSTER/player | page scrolls ↕ (1085 > 956) |
| iphone-16-pro-max | ROSTER/player/能力 | page scrolls ↕ (2043 > 956) |
| iphone-16-pro-max | ROSTER/player/特殊能力 | page scrolls ↕ (1053 > 956) |
| iphone-16-pro-max | ROSTER/player/ビジュアル | page scrolls ↕ (2610 > 956)<br>textarea.prompt-text「プロンプト」 scrolls ↕ (180 > 116) |
| iphone-16-pro-max | ROSTER/player/衣装 | page scrolls ↕ (1041 > 956) |
| iphone-16-pro-max | TACTICS | page scrolls ↕ (1786 > 956) |
| iphone-16-pro-max | TACTICS/プレーブック | page scrolls ↕ (2164 > 956) |
| iphone-16-pro-max | TACTICS/相手スカウティング | page scrolls ↕ (1421 > 956) |
| iphone-16-pro-max | TRAINING | page scrolls ↕ (2922 > 956) |
| iphone-16-pro-max | SCOUTING/新人候補 | page scrolls ↕ (99087 > 956)<br>div.main.screen-in scrolls ↔ (464 > 440)<br>table.roster.prospects wider than the screen (456 > 440)<br>thead wider than the screen (452 > 440)<br>tr wider than the screen (452 > 440)<br>tbody wider than the screen (452 > 440) |
| iphone-16-pro-max | CONTRACTS | page scrolls ↕ (5613 > 956) |
| iphone-16-pro-max | CONTRACTS/トレード | page scrolls ↕ (5145 > 956) |
| iphone-16-pro-max | FINANCE | page scrolls ↕ (1289 > 956) |
| iphone-16-pro-max | FINANCE/スタッフ | page scrolls ↕ (2193 > 956) |
| iphone-16-pro-max | CHARACTERS | page scrolls ↕ (4271 > 956)<br>div.main.screen-in scrolls ↔ (446 > 440) |
| iphone-16-pro-max | VOCABULARY/ポイントを使う | page scrolls ↕ (1864 > 956)<br>select「新人候補（3人まで）」 scrolls ↕ (10640 > 95) |
| iphone-16-pro-max | SETTINGS | page scrolls ↕ (1773 > 956) |

## 2. T10-02 の後（縦画面の枠と節のページ送り、3機種）

縦画面の節は、残りの高さの段組みでページに分けて1ページずつ見せる（`ui/PagedFlow.tsx`）。残りは、横に広い表（ロースター・練習・新人候補）、デプスチャートの横スクロール、テキストの入力欄、複数選択の select。T10-03・T10-04 で直す。

画面の数：105、違反のある画面：22

| 機種 | 画面 | 違反 |
|---|---|---|
| iphone-se | ROSTER | div.paged-flow-cols cut at the foot (2438 > 468)<br>div.table-wrap scrolls ↔ (1063 > 359)<br>table.roster-table wider than the screen (1063 > 375)<br>thead wider than the screen (1063 > 375)<br>tr wider than the screen (1063 > 375)<br>tbody wider than the screen (1063 > 375)<br>…ほか1 |
| iphone-se | ROSTER/デプスチャート | div.field.field-offense scrolls ↔ (752 > 359) |
| iphone-se | ROSTER/ビジュアル設定 | textarea scrolls ↕ (55 > 52) |
| iphone-se | ROSTER/カード | textarea scrolls ↕ (55 > 52) |
| iphone-se | ROSTER/能力値 | textarea scrolls ↕ (55 > 52) |
| iphone-se | ROSTER/契約 | textarea scrolls ↕ (55 > 52) |
| iphone-se | ROSTER/状態 | textarea scrolls ↕ (55 > 52) |
| iphone-se | ROSTER/player/ビジュアル | textarea.prompt-text「プロンプト」 scrolls ↕ (212 > 116) |
| iphone-se | TRAINING | table.roster wider than the screen (433 > 375)<br>thead wider than the screen (429 > 375)<br>tr wider than the screen (429 > 375)<br>tbody wider than the screen (429 > 375) |
| iphone-se | SCOUTING/新人候補 | table.roster.prospects wider than the screen (459 > 375)<br>thead wider than the screen (455 > 375)<br>tr wider than the screen (455 > 375)<br>tbody wider than the screen (455 > 375) |
| iphone-se | VOCABULARY/ポイントを使う | select「新人候補（3人まで）」 scrolls ↕ (10640 > 95) |
| iphone-16 | ROSTER | div.paged-flow-cols cut at the foot (2438 > 653)<br>div.table-wrap scrolls ↔ (931 > 377)<br>table.roster-table wider than the screen (931 > 393)<br>thead wider than the screen (931 > 393)<br>tr wider than the screen (931 > 393)<br>tbody wider than the screen (931 > 393)<br>…ほか1 |
| iphone-16 | ROSTER/デプスチャート | div.field.field-offense scrolls ↔ (752 > 377) |
| iphone-16 | ROSTER/player/ビジュアル | textarea.prompt-text「プロンプト」 scrolls ↕ (196 > 116) |
| iphone-16 | TRAINING | table.roster wider than the screen (432 > 393)<br>thead wider than the screen (428 > 393)<br>tr wider than the screen (428 > 393)<br>tbody wider than the screen (428 > 393) |
| iphone-16 | SCOUTING/新人候補 | table.roster.prospects wider than the screen (459 > 393)<br>thead wider than the screen (455 > 393)<br>tr wider than the screen (455 > 393)<br>tbody wider than the screen (455 > 393) |
| iphone-16 | VOCABULARY/ポイントを使う | select「新人候補（3人まで）」 scrolls ↕ (10640 > 95) |
| iphone-16-pro-max | ROSTER | div.paged-flow-cols cut at the foot (2438 > 757)<br>div.table-wrap scrolls ↔ (1041 > 424)<br>table.roster-table wider than the screen (1041 > 440)<br>thead wider than the screen (1041 > 440)<br>tr wider than the screen (1041 > 440)<br>tbody wider than the screen (1041 > 440)<br>…ほか1 |
| iphone-16-pro-max | ROSTER/デプスチャート | div.field.field-offense scrolls ↔ (752 > 424) |
| iphone-16-pro-max | ROSTER/player/ビジュアル | textarea.prompt-text「プロンプト」 scrolls ↕ (180 > 116) |
| iphone-16-pro-max | SCOUTING/新人候補 | table.roster.prospects wider than the screen (456 > 440)<br>thead wider than the screen (452 > 440)<br>tr wider than the screen (452 > 440)<br>tbody wider than the screen (452 > 440) |
| iphone-16-pro-max | VOCABULARY/ポイントを使う | select「新人候補（3人まで）」 scrolls ↕ (10640 > 95) |

## 3. T10-03 の後（一覧の幅を合わせる）

横に広い表は、縦画面では見出しの右から列を隠す（名前・POS・OVR・ランク・ボタンのある列は残す）。隠した列がある行をタップすると、全部の列の Sheet。デプスチャートは幅に縮める。テキストの入力欄は中身の高さに伸びる。残りは「ポイントを使う」の複数選択の select（T10-07 で作り直す）。

画面の数：105、違反のある画面：3

| 機種 | 画面 | 違反 |
|---|---|---|
| iphone-se | VOCABULARY/ポイントを使う | select「新人候補（3人まで）」 scrolls ↕ (10640 > 95) |
| iphone-16 | VOCABULARY/ポイントを使う | select「新人候補（3人まで）」 scrolls ↕ (10640 > 95) |
| iphone-16-pro-max | VOCABULARY/ポイントを使う | select「新人候補（3人まで）」 scrolls ↕ (10640 > 95) |

## 4. T10-04 の後（詳細と長文）

見る画面を足した：タイトル・ロード・データの受け渡し・ヘルプ（この画面・用語集）・キャラのプロフィール・試合結果（4つのタブ、SE）、それに舞台・イベント・学習の各場面。縦画面の試合結果はタブにし、ヘルプは全画面のパネルでページ送りにした。残りは「ポイントを使う」の複数選択の select だけ（T10-07）。

（iphone-se と iphone-16-pro-max）画面の数：105、違反のある画面：2

| 機種 | 画面 | 違反 |
|---|---|---|
| iphone-se | VOCABULARY/ポイントを使う | select「新人候補（3人まで）」 scrolls ↕ (10640 > 95) |
| iphone-16-pro-max | VOCABULARY/ポイントを使う | select「新人候補（3人まで）」 scrolls ↕ (10640 > 95) |

## 5. T10-07 の後（ポイントを使う）

「ポイントを使う」をカードと全画面のパネルに作り直し、スカウト集中の複数選択のリストをタップの選択にした。T10-06 で学習のセッションも1画面になった。

（3機種）画面の数：155、違反のある画面：0

## 6. T10-10 の後（仕上げ：スクロールなしと 44px を既定の判定に）

`pnpm layout-check` は違反があると失敗するようにした（`--strict-scroll` が既定、報告だけは `--no-strict-scroll`）。判定に「タップ対象が 44px 未満」を足した（縦の iPhone で、見えているページのボタン・タブ・リンク・チェック・ラジオ・開閉の見出し。チェックはラベルの高さで測る）。

- 足したときの違反（SE）：チェックとラジオのラベル（22〜42px）、試合の「詳細（すべての判定）」（22px）、デプスチャートの枠（38px、図を幅に縮めるため）。縦画面でラベルと見出しを 44px 以上にし、デプスチャートの枠は縮める率（`--fit-zoom`）で割った高さにした。
- 試合観戦（再生中・実況・ハーフタイム・試合終了）と「今週の成長」も確かめる画面に入れた（T10-08・T10-09）。

（3機種）画面の数：160、違反のある画面：0
