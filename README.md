# PROJECT ÉTOILE

**Build Your Team. Train Your Stars. Own the League.**

アメリカンフットボールのプロチームを経営し、個性的な成人女性選手を獲得・育成してリーグの頂点を目指すスポーツ経営シミュレーション。
試合はプレー単位の自動シミュレーション。フランス語の語彙学習が選手育成と球団運営に結びつく。

- 設計書：[`docs/`](docs/README.md)（仕様の正）
- 配布ビルド（Mac の .dmg・Windows のインストーラ）：[`docs/release.md`](docs/release.md)
- iPhone 版（Mac の Xcode で入れる）：[`docs/ios.md`](docs/ios.md)
- 開発ルール（Claude Code向け）：[`CLAUDE.md`](CLAUDE.md)
- 技術：Tauri 2 ＋ React ＋ TypeScript ＋ SQLite（[ADR-001](docs/adr/ADR-001-tech-stack.md)）

## 必要な環境

- Node.js 22.18 以上（`.ts` を直接実行するため）
- pnpm
- （Phase 3〜）Rust、macOS は Xcode Command Line Tools、Windows は Microsoft C++ Build Tools
- （任意）Bun — JavaScriptCore での決定論チェック用

## コマンド

```bash
pnpm install
pnpm check              # 禁止API検査 → 型チェック → コンテンツ検査 → テスト
pnpm test               # node:test
pnpm typecheck
pnpm check:forbidden
pnpm content:lint       # content/ のJSON検査（スキーマ・ファイル名・ID重複・相互参照・未使用）
pnpm sim:demo [seed]    # 1試合をターミナルに表示（実況・チーム集計・個人の成績上位）
pnpm matchup            # パス（スクリーン・PAを含む）とランのプレー × 守備コールのmatchup（EPA／プレー、--situation で状況）→ reports/matchup.html
pnpm calibrate          # 標準ロースター同士で2,000試合 → §14.1 のKPI（レンジ判定）とパス・ラン・キック・反則の分析 → reports/*.md・.csv
pnpm strength-curve     # チーム総合力の差ごとの勝率（§14.2 の目標と比較）→ reports/strength-curve.html
pnpm sensitivity <key>  # balance.json の係数を±10%動かしたときのKPI変化（例：fg.center）
pnpm ep-table           # 期待得点表を1万試合から作り直す → content/ep_table.json
pnpm ability-ab <id>    # 能力の A/B（対象プレーの成功率の差など）→ reports/ability-ab.md
pnpm ovr-vs-ability     # OVR80・能力なし と OVR75・Elite をスキーム別に比較 → reports/ovr-vs-ability.md
pnpm season [--seed 1]  # リーグの1シーズン（週ごとの結果・順位・プレーオフ・リーダー）。--seasons N で N シーズンの集計
pnpm golden:update      # エンジン版数を上げたあと、黄金テスト20試合の checksum を更新
pnpm check:golden-jsc   # V8 と JavaScriptCore で乱数・数学の結果が一致するか
```

## 進捗

| フェーズ | タスク | 状態 |
|---|---|---|
| Phase 0 | T0-01 モノレポ初期化 | ✅ |
| Phase 0 | T0-02 PCG32・ストリーム・シード派生 | ✅ |
| Phase 0 | T0-03 dmath（決定論的な exp / log / 正規乱数 / 指数乱数） | ✅ |
| Phase 0 | T0-04 コンテンツのZodスキーマ | ✅ |
| Phase 0 | T0-05 MVPコンテンツ①（フォーメーション・守備フロント・ルート・カバレッジ・ランコンセプト） | ✅ |
| Phase 0 | T0-06 MVPコンテンツ②（攻撃プレー・守備コール） | ✅ |
| Phase 0 | T0-07 content-lint | ✅ |
| Phase 0 | T0-08 ADR-001（技術スタック） | ✅ |
| Phase 1 | T1-01 試合の状態と状態遷移（ダウン・距離・得点・攻守交代・タッチバック・セーフティ・反則の罰則） | ✅ |
| Phase 1 | T1-02 時計・ピリオド・2ミニッツ・延長 | ✅ |
| Phase 1 | T1-03 仮の確率で1試合を回す骨組み（createMatch / step / simulateMatch、sim:demo） | ✅ |
| Phase 1 | T1-04 実効能力値（eff）・Prob / FactorLog・選手とチームの最小版・標準ロースター | ✅ |
| Phase 1 | T1-05 能力フック点と修正子パイプラインの枠組み | ✅ |
| Phase 1 | T1-06 プロテクション割当・ブリッツピックアップ・ラッシュ勝利時間・フリーラッシャー | ✅ |
| Phase 1 | T1-07 マンの割り当て・リリース・マン分離・時間変化 | ✅ |
| Phase 1 | T1-08 キャッチ地点・ゾーンの責任度・注意配分・ゾーン分離、マンとゾーンのまとめ | ✅ |
| Phase 1 | T1-09 QBの読み・投げる基準・プレッシャー処理（急いで投げる／脱出／投げ捨て／サック／ストリップ） | ✅ |
| Phase 1 | T1-10 投球・捕球判定・YAC・タックル連鎖、パスの解決を試合に組み込み、暫定matchup | ✅ |
| Phase 1 | T1-10b パス解決の見直し（先読み・ポケット内の移動・サックの仕上げ・ゾーンの抑制）→ `docs/calibration/T1-10b.md` | ✅ |
| Phase 1 | T1-10c パスの分離の物差しの点検（NFL Next Gen Stats）と Cover 4 の中央の穴、最小版 `pnpm calibrate` → `docs/calibration/T1-10c.md` | ✅ |
| Phase 1 | T1-11 プレーアクション（食いつき判定）・スクリーン（ブロッカー vs 近くの守備者）→ `docs/calibration/T1-11.md` | ✅ |
| Phase 1 | T1-12 ランのボックス人数・ブロック割当・ブロック戦（試合のランは T1-13 まで仮） | ✅ |
| Phase 1 | T1-13 ランの解決（レーン・RBの選択・コンタクト連鎖・ファンブル・スニーク・スクランブル走）→ `docs/calibration/T1-13.md` | ✅ |
| Phase 1 | T1-14 特殊チーム（キックオフ・パント・FG/PAT・2ポイント・オンサイド・フリーキック）→ `docs/calibration/T1-14.md` | ✅ |
| Phase 1 | T1-15 反則8種（プレスナップ・プレー中）と受諾判断 → `docs/calibration/T1-15.md` | ✅ |
| Phase 1 | T1-16 プレスナップ（偽装・カバレッジとブリッツの識別・ホットルート・オーディブル）→ `docs/calibration/T1-16.md` | ✅ |
| Phase 1 | T1-17 コーチAI：状況分類・攻撃のプレー選択 → `docs/calibration/T1-17.md` | ✅ |
| Phase 1 | T1-18 コーチAI：守備のコール・相手の傾向の学習 → `docs/calibration/T1-18.md` | ✅ |
| Phase 1 | T1-19 コーチAI：4th down・2ポイント・テンポ・タイムアウト・オンサイド → `docs/calibration/T1-19.md` | ✅ |
| Phase 1 | T1-20 試合内の疲労・交代・負傷 → `docs/calibration/T1-20.md` | ✅ |
| Phase 1 | T1-21 プレーの記録（コール・選手・寄与要因）・統計・実況（選手名・状況）・キープレー | ✅ |
| Phase 1 | T1-22 黄金テスト（固定20試合・エンジン版数）・不変条件のプロパティテスト | ✅ |
| Phase 1 | T1-23 検証ツール（calibrate・matchup のレポート、strength-curve、sensitivity）→ `docs/calibration/T1-23.md` | ✅ |
| Phase 1 | T1-24 キャリブレーション（能力差の幅、ゴール前の狭いフィールド、KPI 19/20、戦力差の勝率曲線）→ `docs/calibration/T1-24.md` | ✅ |
| Phase 1 | T1-25 期待得点表（`pnpm ep-table`）と、4th down・反則受諾の判断、matchup を EPA に → `docs/calibration/T1-25.md` | ✅ |
| Phase 1 | T1-26 リーグ（8チーム・2地区）の簡易ロスターと、ヘッドレスのシーズン（日程・順位・プレーオフ、`pnpm season`） | ✅ |
| Phase 2 | T2-01 表示ステータス・OVR・ランク（S〜G）・★ランク | ✅ |
| Phase 2 | T2-02 プレースタイル（アーキタイプ）判定・スキーム適合度 | ✅ |
| Phase 2 | T2-03 ポジション適性（初期値・コンバート練習）とペナルティ | ✅ |
| Phase 2 | T2-04 特殊能力の仕組み（スキーマ・条件・発動確率・回数制限・挙動型オペレーション） | ✅ |
| Phase 2 | T2-05 MVP能力 第1弾（数値型 U/R 31種） | ✅ |
| Phase 2 | T2-06 MVP能力 第2弾（挙動型など16種。正能力47種がそろう） | ✅ |
| Phase 2 | T2-07 レジェンダリー3種（盤上の支配者・独壇場・サック女王）、実況の金色演出。MVP 50種がそろう | ✅ |
| Phase 2 | T2-08 赤能力4種・コンボ3種 | ✅ |
| Phase 2 | T2-09 選手間の連携（QB–受け手・OL・LB・CB–S の効果、シーズン中の成長と減衰） | ✅ |
| Phase 2 | T2-10 能力の A/B テスト（`pnpm ability-ab`）と調整 → `docs/calibration/T2-10.md` | ✅ |
| Phase 2 | T2-10b ライン・守備の能力の価値（本人のプレーで測る）→ `docs/calibration/T2-10b.md` | ✅ |
| Phase 2 | T2-10c 効果量では直らない能力の作り直し → `docs/calibration/T2-10c.md` | ✅ |
| Phase 2 | T2-10d ピックアップの記録と持ち主の組だけの判定、YAC 基準・フリー時の到達の語彙 → `docs/calibration/T2-10d.md` | ✅ |
| Phase 2 | T2-11 選手生成（能力値・OVR合わせ・能力・プロフィール）→ `docs/calibration/T2-11.md` | ✅ |
| Phase 2 | T2-12 「OVR80・能力なし」と「OVR75・Elite」の比較（`pnpm ovr-vs-ability`）→ `docs/calibration/T2-12.md` | ✅ |
| Phase 2 | T2-13 M2 の完了確認（`pnpm m2-check`、生成リーグで KPI を判定＝[ADR-003](docs/adr/ADR-003-kpi-basis.md)）→ `docs/calibration/T2-13.md` | ✅ |
| Phase 2 | T2-14 team で測っていた12種（本人のプレーの記録と A/B の役割、9種をレンジ内に。残り3種は T2-16）→ `docs/calibration/T2-14.md` | ✅ |
| Phase 2 | 32チーム化の設計（2カンファレンス×4地区、17試合・18週、14チームのプレーオフ、性能目標＝[ADR-004](docs/adr/ADR-004-32-team-league.md)）。実装は T2-18〜T2-21、性能は T2-17 | ✅ |
| Phase 2 | T2-18 32チームのコンテンツ（2カンファレンス×4地区、主要8球団＋生成24球団、`pnpm league-gen`、配色と NFL の愛称の検査） | ✅ |
| Phase 2 | T2-19 日程（NFL 方式の17試合・18週・バイ、`nflSchedule`） | ✅ |
| Phase 2 | T2-20 順位・同率解消（NFL 方式）・プレーオフの組み合わせ（各カンファレンス7チーム、`nflStandings`） | ✅ |
| Phase 2 | T2-21 32チームのシーズン（`pnpm season`・`m2-check` の既定6シーズン）、KPI の新しい基準 → `docs/calibration/T2-21.md` | ✅ |
| Phase 2 | T2-17 性能（1試合 約73ms、1週16試合 約1.3秒・1シーズン 約20秒を4ワーカーで、`pnpm bench`）→ `docs/calibration/T2-17.md` | ✅ |
| Phase 2 | T2-15 攻守の釣り合い（連携の効果を中心50からの差に。得点 24.6 → 22.7。残り5つの KPI は T1-24b・T2-22）→ `docs/calibration/T2-15.md` | ✅ |
| Phase 2 | T2-16 プレスナップの読みがスナップ後に効く仕組み、司令塔・守備の司令塔・偽装の名手を U に（M2 ① 達成）→ `docs/calibration/T2-16.md` | ✅ |
| Phase 1 | T1-24b 3rd down のマーカー守備（マーカー付近のゾーン、手前の捕球への囲い込み。3rd down 44.7 → 41.0%）→ `docs/calibration/T1-24b.md` | ✅ |
| Phase 2 | T2-22 能力の攻守の釣り合い（職人ルート・最後の砦を設計書どおりに）、Elite 7つを追加・復帰（Elite 保持者 3.9 → 8.8%）→ `docs/calibration/T2-22.md` | ✅ |
| Phase 2 | T2-23 全能力の実装と設計書の総点検（効果の二重計上を修正、エンジン 0.12.0）→ `docs/calibration/T2-23.md` | ✅ |
| Phase 3 | T3-00 32球団の名前の点検（実在のプロ球団と重なる・紛らわしい愛称を変更）| ✅ |
| Phase 3 | T3-01 デスクトップの骨組み（Tauri 2＋React＋Vite、Web Worker、UI 経由の DB 中継、Rust の SQL 実行器） | ✅ |
| Phase 3 | T3-02 永続化（移行の仕組み、Phase 3 の表、node:sqlite の実行器、新しいゲームの書き込みと球団の読み込み） | ✅ |
| Phase 3 | T3-03 ニューゲーム・セーブ／ロード・自動セーブ（タイトル画面、手動10＋自動3スロット） | ✅ |
| Phase 3 | T3-04 共通レイアウト・ダッシュボード（仮）（ヘッダー・メニュー・次の試合・自地区の順位） | ✅ |
| Phase 3 | T3-05 ロースター・選手カード・選手詳細（列セット・フィルタ・並べ替え・能力48種・特殊能力・連携） | ✅ |
| Phase 3 | T3-06 デプスチャート（ドラッグ＆ドロップ・自動・警告・保存） | ✅ |
| Phase 3 | T3-07 プレーブック（採用・重み・プリセット・プレー図、コーチのコールに反映） | ✅ |
| Phase 3 | T3-08a CBシャドー・QBスパイ（エンジン。マンのカバレッジのときだけ） | ✅ |
| Phase 3 | T3-08b ゲームプラン（想定コール比率・推奨・相手別の保存）・相手スカウティング（簡易） | ✅ |
| Phase 3 | T3-09a ハーフタイムで止めてプランを変える（エンジンの API） | ✅ |
| Phase 3 | T3-09b キープレーと実況の能力の行を絞る（エンジン 0.9.0） | ✅ |
| Phase 3 | T3-09c 試合観戦（フィールド図・実況・なぜ？・速度・ハーフタイム修正） | ✅ |
| Phase 3 | T3-10 試合結果（勝因・敗因、チーム統計、ドライブチャート、個人成績、キープレー、能力の発動） | ✅ |
| Phase 3 | T3-11 自動生成肖像 v0（外見プロフィール、SVG パーツ、チームカラー） | ✅ |
| Phase 3 | T3-12 アートライブラリ（art.db・`etoile-art://`）、1人ずつのインポートと切り抜き、画面への表示 | ✅ |
| Phase 3 | T3-13 まとめてインポート、プロンプト補助、外見プロフィールの編集、ビジュアル設定状況 | ✅ |
| Phase 3 | T3-14 画像をファイル名なしで取り込む（まとめて追加・ロースターの行へのドロップ） | ✅ |
| Phase 4 | T4-01 シーズン構造（31ターン・「次へ進む」・プレーオフ・優勝・表彰・翌年の日程） | ✅ |
| Phase 4 | T4-02 週進行（負傷と欠場・回復、試合後の連携、試合を先にコミットする2段の保存） | ✅ |
| Phase 4 | T4-03 成長（潜在上限・経験値）・衰え・引退・調子・蓄積疲労・士気・人気 | ✅ |
| Phase 4 | T4-04 練習計画（強度・重点・ユニット練習・個別メニュー、「練習」画面、疲労と強度の負傷率） | ✅ |
| Phase 4 | T4-05 契約（市場価値・要求額・再契約の交渉・キャップ・デッドキャップ・O2 の満了、「契約」画面） | ✅ |
| Phase 4 | T4-06 FA（O3・O4 の封印入札、AI の入札、期間外の即時契約、「FA」タブ） | ✅ |
| Phase 4 | T4-07 トレード（AI評価・悪用対策・AIからの提案） | ✅ |
| Phase 4 | T4-08 スカウト・新人クラス・コンバイン・ドラフト（指名権のトレード、「スカウティング」画面） | ✅ |
| Phase 4 | T4-09 AI GM（方針・再契約・FA・整理・育成枠） | ✅ |
| Phase 4 | T4-10 財務・施設・ローン | ✅ |
| Phase 4 | T4-11 スタッフ（HC/OC/DC/スカウト） | ✅ |
| Phase 4 | T4-12 能力の閃き・昇格・覚醒・喪失 | ✅ |
| Phase 4 | T4-13 リーグ・歴史画面 | ✅ |
| Phase 4 | T4-14 リーグ健全性レポートと調整 | ✅ |
| Phase 4 | T4-15 AI の方針の違い（球団の色・サイクル） | ✅ |
| Phase 4 | T4-16 AI 同士のトレードとニュース | ✅ |
| Phase 4 | T4-17 リーグの収益分配とオーナーの増資 | ✅ |
| Phase 4 | T4-18 長期の KPI のずれと Rare・赤の不足 | ✅ |
| Phase 5 | T5-01 learningパッケージ（カード・出題・採点） | ✅ |
| Phase 5 | T5-02 FSRS・評価の自動変換・新規上限 | ✅ |
| Phase 5 | T5-03 報酬・日次上限・休息ボーナス・財布 | ✅ |
| Phase 5 | T5-04 learning.db・2段階の使用処理 | ✅ |
| Phase 5 | T5-06 音声（ビルド時TTSの仕組みと OS 音声） | ✅ |
| Phase 5 | T5-07 学習画面 | ✅ |
| Phase 5 | T5-08 ポイントの使い道と週の上限 | ✅ |
| Phase 5 | T5-05 語彙 Core A1 500語 | ✅ |
| Phase 5 | T5-09 コーチ伝授・克服特訓 | ✅ |
| Phase 6 | T6-00 ADR-008（舞台中心）と設計書の更新 | ✅ |
| Phase 6 | T6-01 拡張球団スタート（撤退・分配ドラフト・拡張ドラフト・主要キャラ9人・初期TSI） | ✅ |
| Phase 6 | T6-02 D-21 フロントの差（育成・契約・キャップ・衰え。TSI の散らばりは目標外、報告で確認） | ✅ |
| Phase 6 | T6-03 日単位カレンダー（日中・夜、次の予定へ、プレシーズン3試合、1年目は2月下旬から） | ✅ |
| Phase 6 | T6-04 時間帯と天気（表示用、気候帯、決定論） | ✅ |
| Phase 6 | T6-05 舞台画面（横） | ✅ |
| Phase 6 | T6-06 縦レイアウトとタッチ操作 | ✅ |
| Phase 6 | T6-07 1枚絵の差分・アルバム・回想 | ✅ |
| Phase 6 | T6-08 固有キャラ16人・一覧とプロフィール | ✅ |
| Phase 6 | T6-09 親密度・会話・イベントエンジン | ✅ |
| Phase 6 | T6-10 デート | ✅ |
| Phase 6 | T6-11 コツ | ✅ |
| Phase 6 | T6-12 設定 | ✅ |
| Phase 6 | T6-13 記念絵 | ✅ |
| Phase 6 | T6-14 学習パートナー | ✅ |
| Phase 6 | T6-15 衣装・着せ替え・エトワール | ✅ |
| Phase 6 | T6-16 個別ストーリー 72件 | ✅ |
| Phase 6 | T6-17 日常 135件 | ✅ |
| Phase 6 | T6-18 デート・ファンサービス 99件 | ✅ |
| Phase 6 | T6-19 汎用・練習 100件 | ✅ |
| Phase 6 | T6-20 試合・季節・グループ・ライバル 96件 | ✅ |
| Phase 7 | T7-00 ADR-009・設計書 | ✅ |
| Phase 7 | AS-01 アセットの仕様 | ✅ |
| Phase 7 | AS-02 packages/assets | ✅ |
| Phase 7 | AS-03 pnpm assets:build | ✅ |
| Phase 7 | AS-04 素材の変換ワークフロー | ✅ |
| Phase 7 | AS-05 raw_assets の README・最初の一覧 | ✅ |
| Phase 7 | AS-06 SceneDirector・useScene | ✅ |
| Phase 7 | AS-07 AudioManager・音量 | ✅ |
| Phase 7 | AS-08 背景のクロスフェード | ✅ |
| Phase 7 | AS-09 FxPlayer | ✅ |
| Phase 7 | AS-10 素材の状況の画面 | ✅ |
| Phase 7 | AS-11 Mac の確認手順（素材） | ✅ |
| Phase 7 | ミオの母語 ja | ✅ |
| Phase 7 | T7-06c 能力カタログ112種 | ✅ |
| Phase 7 | T7-06a 攻撃コンテンツ（13隊形・25ルート・91プレー） | ✅ |
| Phase 7 | T7-06b 守備コンテンツ（7フロント・10カバレッジ・46コール） | ✅ |
| Phase 7 | T7-01 バランスの総仕上げ（KPI・先発 OVR・コツ・Legendary・D-21） | ✅ |
| Phase 7 | T7-01b 財務の物価連動（スタッフ年俸・スカウト予算） | ✅ |
| Phase 7 | T7-02 性能改善 | ✅ |
| Phase 7 | T7-03 UI の仕上げ | ✅ |
| Phase 7 | T7-04 チュートリアル・用語集・ヘルプ | ✅ |
| Phase 7 | T7-05 アクセシビリティ | ✅ |
| Phase 7 | T7-07 配布ビルドの準備 | ✅ |
| Phase 7 | T7-09 最初のチームを全員20歳に（ADR-010） | ✅ |
| Phase 7 | T7-10 語彙を C1 まで（6,000語） | ✅ |
| Phase 7 | T7-11 既存キャラの更新（エヴァを主人公級に） | ✅ |
| Phase 7 | T7-12 主要キャラ6人の追加 | ✅ |
| Phase 7 | T7-13 セラフィナとブリーのイベント | ✅ |
| Phase 7 | T7-14 イサベラとナオミのイベント | ✅ |
| Phase 7 | T7-15 ミラとクララのイベント | ✅ |
| Phase 7 | T7-16 グループイベント・エヴァの12話・event-sim の調整 | ✅ |
| Phase 7 | T7-17 恋愛の仕組み（告白・交際・記念日・イベント絵・FACE SHEET） | ✅ |
| Phase 7 | T7-18 恋愛イベント：アイリス・マヤ・カミーユ | ✅ |
| Phase 7 | T7-19 恋愛イベント：イサベラ・ニコ・ミラ | ✅ |
| Phase 7 | T7-20 恋愛イベント：クララ・クロエ・ソフィー | ✅ |
| Phase 7 | T7-21 恋愛イベント：ベア・ブリー・セラフィナ | ✅ |
| Phase 7 | T7-22 恋愛イベント：ミオ・ナオミ・エヴァ | ✅ |
| Phase 7 | T7-23 エヴァの特別編・季節の恋愛・グループの親密イベント | ✅ |
| Phase 7 | T7-24 イサベラとビーの見た目の変更 | ✅ |
| Phase 7 | T7-25a 主要キャラ16人目：サニー（キャラ・固有能力・ロスター） | ✅ |
| Phase 7 | T7-25b サニーのストーリー12話・日常15 | ✅ |
| Phase 7 | T7-25c サニーのデート・ファンサービス・恋愛・グループイベント | ✅ |
| Phase 7 | T7-26 ミオの見た目の変更 | ✅ |
| Phase 8 | T8-01 iOS ターゲットの設定と保存場所（ADR-012） | ✅ |
| Phase 8 | T8-02 データの受け渡し（画像の zip・セーブ・learning.db） | ✅ |
| Phase 8 | T8-03 iPhone 向けの調整 | ✅ |
| Phase 8 | T8-04 iPhone の手順書（docs/ios.md）と確認項目 | ✅ |
| Phase 9 | T9-01 学習パートナーを大きく（表情差分・フランス語の一言と読み上げ・設定で OFF） | ✅ |
| Phase 9 | T9-02 学習の背景（昼は図書館・夕夜はカフェ）・BGM study・回答と終了のジングル | ✅ |
| Phase 9 | T9-03 学習カードの見た目（同梱のセリフ体・性の色＋記号＋文字・大きい選択肢・回答後の並べ替え） | ✅ |
| Phase 9 | T9-04 学習の流れと操作（今日の学習の大ボタン・キーボード・スワイプ・正解後の自動で次へ・上部の進捗バー） | ✅ |
| Phase 9 | T9-05 学習の終了画面（笑顔と締めの一言・今日の語・正答率と時間・ポイントの使いみち・明日の復習・もう5分） | ✅ |
| Phase 9 | T9-06 学習画面の layout-check（開始・セッション中・回答後・終了、5画面）、`06` §4.15 の書き直し、Mac の確認項目 | ✅ |
| Phase 9 | T9-07 Enter（と Space）で次へ・数字キーと↑↓で選択肢・舞台は設定でだけ | ✅ |
| Phase 9 | T9-09 学習の出題形式を選べるように（初期値は 認識・想起・聴解・文脈、カードは消さない） | ✅ |
| Phase 9 | T9-08 アシスタントGM（エレーヌ）の画像の取り込み（キャラクター画面の「スタッフ」、案内・ヘルプ・舞台で使う、画像の zip に入る） | ✅ |
| Phase 9 | T9-10 ビジュアルタブの画像一覧と全画面ビューア（拡大・移動・前後・閉じる、アルバムも同じビューア、layout-check に追加） | ✅ |
| Phase 10 | T10-00 ADR-015 と設計書（iPhone の UI の作り直し：スクロールなし・ランクの色・学習のパートナー・ポイントを使う） | ✅ |
| Phase 10 | T10-01 worker の読み込み失敗で固まらない（失敗の画面と再読み込み） | ✅ |
| Phase 10 | T10-02 縦画面の1画面の枠と部品（PagedFlow・Pager・Tabs・Sheet・PagedText）、layout-check のスクロールなしの判定 | ✅ |
| Phase 10 | T10-03 一覧の画面を縦画面で1画面に（列を隠して幅に合わせる、行のタップで全部の列） | ✅ |
| Phase 10 | T10-04 詳細と長文の画面をタブとページ送りに（ヘルプ・試合結果・タイトル側） | ✅ |
| Phase 10 | T10-05 視覚言語の共通部品（ランクの色・ステータス6行・調子・ゲージ・▲▼・UP!・自作アイコン） | ✅ |
| Phase 10 | T10-06 iPhone の学習画面（隅の小さなパートナー・「パートナーの大きさ」・ぼかした背景とアイコン） | ✅ |
| Phase 10 | T10-07 「ポイントを使う」の作り直し（大きな財布・●○・カード・特訓の見通し・UP予定!） | ✅ |
| Phase 10 | T10-08 「今週の成長」（1人1行・UP!・ランクの変化・特訓の印・上の10人） | ✅ |
| Phase 10 | T10-09 残りの画面の見直し（主な一手を大きく・試合観戦を縦で1画面・大きな数） | ✅ |
| Phase 10 | T10-10 仕上げ（layout-check のスクロールなし・44px を既定、スクリーンショット、ios.md・mac-checks） | ✅ |
| Phase 11 | T11-00 pnpm ui-shots と round-0 の点検 | ✅ |
| Phase 11 | T11-01 共通の操作部品（会話中はコマンドを隠す・タブは1つだけ選択中・上のバー） | ✅ |
| Phase 11 | T11-02 縦画面の表と短い言葉（見出し・ボタンを折り返さない、デプスチャート） | ✅ |
| Phase 11 | T11-03 見せ場のキャラ（キャラの色の光・名札・イベントの題・アルバム） | ✅ |
| Phase 11 | T11-04 タイトル・ニューゲーム・リーグを作る途中 | ✅ |
| Phase 11 | T11-05 学習の始まりと終わり（準備中の表示・ポイントの数え上げ・ヘルプの文） | ✅ |
| Phase 11 | T11-06 設定と説明の文（音量を1行ずつ・開発用の言葉を除く・失敗の画面） | ✅ |
| Phase 11 | T11-07 舞台の直し（絵を横いっぱい・右端の切れ・状態表示を1行に） | ✅ |
| Phase 11 | T11-08 ロースター（縦：絞り込みを1行・タブごとの列） | ✅ |
| Phase 11 | T11-09 経営の画面（説明を畳む・スタッフの表・行のボタン） | ✅ |
| Phase 11 | T11-10 選手の詳細（連携のゲージ・衣装のカード） | ✅ |
| Phase 11 | T11-11 良いことの手応え（試合終了の結果の帯・イベントの結果の印） | ✅ |
| Phase 11 | T11-12 学習の出題中（縦）の並び・ui-shots の撮影の不具合 | ✅ |
| Phase 11 | round-2 の点検（Phase 11 はここで終了） | ✅ |

タスクの一覧は [`docs/09_roadmap.md`](docs/09_roadmap.md)。
