# PROJECT ÉTOILE 設計書一式

> Version 1.0（2026-12-01）／ 元資料：統合プロジェクトブリーフ v1.0
> **Build Your Team. Train Your Stars. Own the League.**

## 構成

| # | 文書 | 内容 | ブリーフの成果物 |
|---|---|---|---|
| 01 | [analysis](01_analysis.md) | ブリーフの分析、矛盾・不足、補完の方針、ラベルの定義、NFL最新ルールの確認 | — |
| 02 | [gdd](02_gdd.md) | 完全版ゲームデザインドキュメント | Deliverable 1 |
| 03 | [football_engine](03_football_engine.md) | 試合エンジン詳細仕様（計算式・疑似コード・コーチAI・検証） | Deliverable 2（最重点） |
| 04 | [players_abilities](04_players_abilities.md) | 能力値48種、表示ステータス、OVR、プレースタイル、特殊能力カタログ（正91・赤11・コンボ10） | Deliverable 3（最重点） |
| 05 | [balance](05_balance.md) | ゲームバランスと測定・調整の方法 | Deliverable 4 |
| 06 | [ui_ux](06_ui_ux.md) | 画面構成・表示項目・操作・遷移 | Deliverable 5 |
| 07 | [tech_architecture](07_tech_architecture.md) | 技術比較と推奨構成 | Deliverable 6 |
| 08 | [data_model](08_data_model.md) | SQLiteのテーブル設計・コンテンツJSON・更新の流れ | Deliverable 7 |
| 09 | [roadmap](09_roadmap.md) | Phase 0〜7、タスク約90件、完了条件・リスク | Deliverable 8 |
| 10 | [open_decisions](10_open_decisions.md) | ユーザーが判断すべき論点（D-01〜D-19）と推奨案 | — |
| 11 | [art_pipeline](11_art_pipeline.md) | キャラクタービジュアル：画像のインポート、切り抜き、プロンプト補助、自動生成肖像、保存方式 | — |
| 12 | [assets](12_assets.md) | アセット基盤：背景・BGM・ジングル・演出動画の取り込み（GitHub Actions）、場面と素材の対応、代わりの選び方 | ADR-009 |
| ― | [release](release.md) | 配布ビルド：Mac・Windows の前提と手順、データの置き場所と移行、v1.0 の完了条件（T7-07） | `07` §8 |
| ― | [ios](ios.md) | iPhone 版：Mac（Xcode）での準備・署名（無料の Apple ID）・実機への入れ方・7日ごとの入れ直し・Mac との画像とセーブのやり取り（T8、ADR-012） | `07` §8 |
| ― | [plans/improvement-plan-A](plans/improvement-plan-A.md) | 改善プランA（2026-12-08、保存のみ・未着手）：画面の6つのきまりと、目標・学習・試合の日・絵・任せる・整理・計測・品質・彼女たち同士。Phase 17〜21 の案 | — |
| — | [../CLAUDE.md](../CLAUDE.md) | Claude Code向けの開発ルール（リポジトリ直下に置く） | — |

## ラベル

| ラベル | 意味 |
|---|---|
| 【確定】 | ブリーフでユーザーが決定済み。勝手に変えない |
| 【方針】 | ブリーフの基本方針を引き継いだもの |
| 【仮決定】 | 本設計書が置いた作業上の前提（検証で変更可） |
| 【提案】 | 推奨案。ユーザーの判断が必要（`10` の D-xx） |

## 読む順序

- **全体を把握したい**：01 → 02 → 10
- **実装を始める**：CLAUDE.md → 09（Phase 0〜1）→ 03 → 04 → 07 → 08
- **画像まわり**：11 → 06 §4.4
- **バランスを調整する**：05 → 03 §14 → 04 §7.2

## 使い方

1. 新しいリポジトリを作り、この `docs/` と `CLAUDE.md` を置く。
2. `10_open_decisions.md` の D-07（技術）と D-02（配布形態）を決める。
3. Claude Codeに `09_roadmap.md` のタスクを1つずつ依頼する（付録Aのテンプレートを使用）。
