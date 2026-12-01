# ADR-001 技術スタック

- 日付：2026-12-01
- 状態：決定

## 決定

**Tauri 2 ＋ React ＋ TypeScript ＋ SQLite**（pnpm workspaces のモノレポ）。

## 理由

- 管理画面中心のゲームなので、Web技術のUI生産性が高い。
- 配布物が小さく、将来、学習用のスマホコンパニオンをTauriのモバイル対応で作れる（D-08）。
- ゲームのロジックを純粋なTypeScriptパッケージにするので、ヘッドレスでの大量シミュレーション（キャリブレーション）はNodeで行える。

## 帰結

- macOS（JavaScriptCore）とWindows（V8）でJSエンジンが異なる → エンジンは自前の乱数（PCG32）と数学関数（dmath）だけを使い、黄金テストをV8とJavaScriptCore（Bun）の両方で実行する（`pnpm check:golden-jsc`）。
- Rust側は薄く保つ（SQL実行・ファイル・画像処理・独自プロトコル）。ロジックはTypeScript。
- 純TSパッケージは `node:test` でテストし、Node 22.18以降の型除去で `.ts` を直接実行する（`erasableSyntaxOnly`）。

## 検討した代案

Electron（比較時の推奨。UIとの相性・既存経験）、Godot 4（2D表現）、Unity。詳細は `docs/07_tech_architecture.md` §2。
