# 03 フットボール試合エンジン詳細仕様

> 本作の中核。**最優先で実装・検証する。**
> すべての係数は `balance.json`（§15）に外出しし、コード中に直書きしない。本書の数値は**初期値（要キャリブレーション）**。

---

## 0. 設計目標と非目標

### 0.1 目標

| # | 目標 | 判定方法 |
|---|---|---|
| G1 | 1プレーごとに、攻撃側・守備側の**個々の選手の役割と対決**から結果が決まる | 各プレーのログに関与選手と対決結果が残る |
| G2 | 結果の統計分布が現実のフットボールに近い | §14 のKPIがレンジ内に収まる |
| G3 | 戦術の相性が**仕組みから自然に生じる**（固定の相性表を持たない） | §6.11 の期待相性テストを満たす |
| G4 | 特殊能力が**挙動**を変える | 能力ON/OFFのA/B試行で、対象プレーの挙動分布が変わる |
| G5 | 結果に理由がある（説明可能） | 主要確率の寄与要因がログに残り、UIで表示できる |
| G6 | 同じシードと入力から同じ結果が出る | 黄金テスト（§14.3）が一致 |
| G7 | 高速：1試合 < 80ms、1週の進行（16試合）< 1.5秒、シーズン一気送り < 30秒（ヘッドレス・M4、32チーム。ADR-004、T2-17。週の試合はワーカーで並列。T2-17 の後、4コアで約73ms・約1.3秒・約20秒） | ベンチマーク（`pnpm bench`） |
| G8 | 調整可能：係数を変えればKPIが予測可能な方向に動く | 感度分析レポート |

### 0.2 非目標（意図的にやらないこと）

- 22人の座標・物理シミュレーション（調整パラメータが爆発し、個人開発で納得感ある結果に収束させるのが極めて困難なため）。
- プレイヤーによるリアルタイム操作。
- 実在のNFLルールの完全再現（チャレンジ／リプレー、細かな反則の全種類など）。
- 3D表示。試合表示はテキスト実況＋2Dのフィールド図（§13、`06`）。

---

## 1. エンジンの全体構造

### 1.1 入出力（純粋関数）

```ts
// packages/engine の公開API（概念）
interface MatchSetup {
  seed: bigint;                 // 64bit。セーブのマスターシードから派生（§1.3）
  engineVersion: string;        // 例 "0.4.0"。再現性の鍵
  rules: RuleSet;               // §2
  balance: BalanceConfig;       // §15
  content: ContentPack;         // フォーメーション、プレー、ルート、能力定義（JSON）
  home: TeamSnapshot;           // 選手（実効化前の能力）、デプスチャート、ゲームプラン、コーチ、連携値
  away: TeamSnapshot;
  options: { neutralSite: boolean; playoff: boolean };
}

interface MatchResult {
  finalScore: { home: number; away: number };
  overtime: boolean;
  plays: PlayRecord[];          // 表示・分析用の全プレー記録（§13）
  drives: DriveRecord[];
  box: BoxScore;                // チーム・個人統計
  injuries: InjuryEvent[];
  endFatigue: Record<PlayerId, number>;
  chemistryExposure: PairSnapCount[];   // 連携成長用：一緒に出場したスナップ数
  abilityTriggers: AbilityTriggerRecord[];
  checksum: string;             // 結果のハッシュ（黄金テスト用）
}

function createMatch(setup: MatchSetup): MatchSim;   // ステップ実行用
interface MatchSim {
  step(): PlayRecord | null;
  playFirstHalf(): PlayRecord[];                       // T3-09a：前半の終わりで止まる
  atHalftime(): boolean;
  adjustPlan(side: TeamSide, change: { plan?: OffensePlan; defensePlan?: DefensePlan }): void; // ハーフタイムだけ
  state(): GameState;
  result(): MatchResult;
}
function simulateMatch(setup: MatchSetup): MatchResult; // 一括実行
```

- エンジンは **DOM・Node・DB・時計（Date）・Math.random に一切依存しない**。
- UIの試合観戦は `step()` を呼んで1プレーずつ表示するだけ。表示速度はUI側の責務。
- 他チーム同士の試合も同じエンジンで完全にシミュレートする（簡易計算で代替しない）。
- **ハーフタイム（T3-09a、ADR-005 の D-04）**：
  - `playFirstHalf()` は、第2Q の時間切れ（スナップ前の時計の消化で第3Q へ移る所、またはプレーの中で第2Q が終わった直後。後者は T3-09c で修正：約4割のシードで止まらなかった）で止まる。止めたあと `step()` で続けると、止めずに通した試合とまったく同じになる（乱数を使わずに止まるため。テストで checksum を比べる）。
  - `adjustPlan` は止まっている間だけ使え、その側の `plan`・`defensePlan` を後半に使う。それ以外では例外を投げる（試合中の介入はハーフタイムだけ）。
  - 変更は `MatchResult.halftimeAdjustments` に残る。変更がなければこの項目はなく、結果も黄金テストも変わらない。
  - AI のハーフタイムの再評価（§11.3 の「双方が一度だけ大きく再評価」）はまだしない。
- 実装は `packages/engine/src/match/`（T1-03で最小版）。今の `MatchSetup` は `seed`・`rules`・`balance`・`commentary`（実況辞書）・`content`（フォーメーション・プレー・守備コール・フロント・役割・ルート・ランコンセプト。T1-10）・`home`/`away`（T1-10）・`options`（`playoff`・`neutralSite`）・`abilities`。`engineVersion` は T1-22 で追加（省略可。渡した版数が `ENGINE_VERSION` と違うと `createMatch` が例外を投げる。`MatchResult.engineVersion` に実行した版数が入る）。`TeamSnapshot`・`PlayerSnapshot` の最小版は T1-04 で用意済み（`packages/engine/src/team/`：選手のID・本職ポジション・48種の能力値・調子・ポジション適性・特殊能力ID、チームの選手一覧とスロットごとのデプスチャート）。ゲームプラン・コーチ・連携値は各タスクで足す。テストと開発用に、全能力70の「標準ロースター」（`standardTeam`）がある。今の `MatchResult` は `finalScore`・`winner`・`overtime`・`plays`・`box`（チーム集計の最小版）・`checksum`。`abilityTriggers` は T1-05 で追加（`MatchSetup.abilities` に能力の窓口を渡す。既定は能力なし）。`drives`・`injuries`・`endFatigue`・`chemistryExposure` は各タスクで足す。
- 試合開始のコイントスは `'sim'` ストリームで行い、勝った側は後攻を選ぶ（§2.3）ので最初に蹴る。

### 1.2 実行単位

```
Match
 └ Half (1,2) / Overtime
    └ Drive（攻撃権の連続）
       └ Play（スナップ1回、またはキック1回）
          └ Phase（段階：プレスナップ → スナップ → ブロック/ラッシュ → ルート → 判断 → 実行 → コンタクト → プレー後）
```

### 1.3 乱数と再現性

- 乱数生成器：**PCG32**（または xoshiro128\*\*）を自前実装。シード化・ストリーム分割が容易で、言語間でも同一結果を再現できる。
- 試合シード：`matchSeed = hash64(saveMasterSeed, seasonNo, weekNo, matchIndex)`。他の試合の進行順に影響されない。
- すべての乱数は `rng` を引数で明示的に渡す。乱数の消費順序はコードの実行順で固定。
- 再現には **シード＋エンジン版数＋入力スナップショット（ロースター・プラン）** が必要。エンジン更新後は過去試合を再計算できなくなるため、表示用の `PlayRecord` は別途保存する（`08` §5）。

---

## 2. ルールセット【仮決定】

NFL 2026年規則を参考に、以下を独自リーグ規則として固定する。

### 2.1 採用するルール

| 項目 | 本作の規則 |
|---|---|
| 試合時間 | 15分×4クォーター。ハーフタイムあり |
| 攻撃 | 4ダウンで10ヤード。ゴール前10ヤード以内は「Goal to go」 |
| 得点 | TD 6、PAT（キック）1、2ポイントコンバージョン 2、FG 3、セーフティ 2 |
| PAT | キックはレシーブ側15ヤード地点からのスナップ（33ヤードのキック）。2ポイントは2ヤード地点から |
| キックオフ | 蹴る側35ヤード地点から。ダイナミック・キックオフを抽象化：**エンドゾーンに入ればタッチバックで35ヤード地点**、ランディングゾーン（ゴールライン〜20ヤード）に落ちれば必ずリターン、ランディングゾーン手前に落ちたら40ヤード地点 |
| セーフティ後のフリーキック | 20ヤード地点から。タッチバックはキックオフと同じ35ヤード地点 |
| オンサイドキック | 宣言すれば試合中いつでも可（2026年NFL規則準拠）。成功率は低い（§8.5） |
| パント | タッチバックは20ヤード地点。フェアキャッチあり |
| インターセプト／ファンブルのエンドゾーンでのタッチバック | 20ヤード地点 |
| タイムアウト | 各ハーフ3回。延長は各2回 |
| 2ミニッツ・ウォーニング | 第2Q・第4Qの残り2:00で時計停止 |
| プレークロック | 40秒（タイムアウト・反則等の後は25秒） |
| 時計停止 | パス失敗、アウトオブバウンズ（第2Q残り2:00以降と第4Q残り5:00以降のみ完全停止。それ以外は審判の準備完了で再開）、得点、攻守交代、タイムアウト、反則（簡略化：次のスナップで再開） |
| 延長（レギュラーシーズン） | 10分1ピリオド。**両チームに最低1回の攻撃権を保証**（最初の攻撃権中に守備側が得点した場合を除く）。その後はサドンデス。10分で決着しなければ引き分け |
| 延長（プレーオフ） | 15分ピリオドを決着まで繰り返す。両チームに攻撃権保証。引き分けなし |
| 反則 | 主要8種（§9） |

### 2.2 簡略化するルール

| 項目 | 簡略化の内容 |
|---|---|
| ロングスナッパー | 専任ポジションなし。スナップ精度はチーム定数（失敗率0.3%） |
| キックオフのセットアップ配置 | 個別配置はせず、リターン側・カバー側のユニット能力で解決 |
| 反則の受諾判断 | コーチAIが期待値で自動判断（§9.3） |
| 時計の秒単位処理 | 1プレーの所要時間と次スナップまでの経過をモデル化（§10） |
| ハッシュマーク | 左右の位置は追跡しない（サイドは「強側／弱側」のみ） |
| 反則の罰則地点 | すべて前のプレーの開始地点から（ゴールまでの半分を上限）。DPIだけは反則地点（エンドゾーン内なら1ヤード地点）。攻撃側の反則はダウンのやり直し（ロス・オブ・ダウンなし）。守備側の反則は、ラインに届くか自動ファーストダウンならファーストダウン。エンドゾーン内の攻撃側反則によるセーフティは扱わない。両チームの反則はオフセット（ダウンのやり直し）。罰則のヤードは `rules.json` の `penalties`（T1-15） |
| リターンの終わり | キックオフ・パントのリターンが受ける側の自陣エンドゾーン内で終わったらタッチバック（勢いの規則は扱わない） |
| 時計の単位 | 整数秒。プレーの所要秒数も整数に丸めて渡す |
| 延長の細部 | 試合を決めるTD（後攻のTDで逆転、サドンデスのTD）の後はPATなしで終了（先攻のTDの後はPATあり）。プレーオフで延長が次のピリオドに続くときは攻撃権・ダウンを引き継ぎ、タイムアウトは延長開始時に各2回にするだけで途中で戻さない。延長に2ミニッツ・ウォーニングはない。延長中のアウトオブバウンズは第4Qと同じく残り5:00以下で完全停止 |

### 2.3 省略するルール

チャレンジ・ビデオ判定、ファーストダウンでの時計停止（大学ルール）、フェアキャッチ・キック、コイントス後の選択の細部（AIが「後攻を選ぶ」を基本とする）、個人ファウルの退場。

### 2.4 `rules.json` の構造

§2.1 の数値を `content/rules.json` に置く（`packages/content` の `RuleSetSchema` で検証）。位置はすべて「ゴールラインからのヤード」。

```jsonc
{
  "version": "0.1.0",
  "game":     { "periods": 4, "periodSeconds": 900 },
  "downs":    { "count": 4, "toGain": 10 },
  "scoring":  { "touchdown": 6, "patKick": 1, "twoPoint": 2, "fieldGoal": 3, "safety": 2 },
  "pat":      { "kickSpot": 15, "twoPointSpot": 2 },                   // 守備側ゴールから
  "kickoff":  { "spot": 35, "touchbackSpot": 35, "landingZoneDepth": 20, "shortSpot": 40, "onsideAnytime": true },
  "fieldGoal": { "snapDepth": 7, "missMinSpot": 20 },                // ホルダー位置（LOS後方）、FG失敗時の最低位置
  "safetyFreeKickSpot": 20,
  "punt":     { "touchbackSpot": 20, "fairCatch": true },
  "turnoverTouchbackSpot": 20,
  "timeouts": { "perHalf": 3, "perOvertime": 2 },
  "twoMinuteWarning": { "seconds": 120, "periods": [2, 4] },
  "playClock": { "normal": 40, "afterStoppage": 25 },
  "outOfBoundsFullStop": [ { "period": 2, "underSeconds": 120 }, { "period": 4, "underSeconds": 300 } ],
  "overtime": {
    "regular": { "periodSeconds": 600, "maxPeriods": 1, "guaranteePossession": true, "tiesAllowed": true },
    "playoff": { "periodSeconds": 900, "guaranteePossession": true, "tiesAllowed": false }   // 決着まで繰り返す
  }
}
```

---

## 3. 試合状態とポジション・人員

### 3.1 GameState

```ts
interface GameState {
  period: 1 | 2 | 3 | 4 | 5 | 6;       // 5以降は延長
  clock: number;                      // そのピリオドの残り秒
  possession: TeamSide;               // 'HOME' | 'AWAY'
  ballOn10: number;                   // 攻撃側自陣ゴールからの距離。0.1ヤード単位の整数 0〜1000（500=中央）
  down: 1 | 2 | 3 | 4;
  distance10: number;                 // 1st downまでの残り。0.1ヤード単位（Goal to goなら 1000-ballOn10）
  score: { HOME: number; AWAY: number };
  timeouts: { HOME: number; AWAY: number };
  phase: 'KICKOFF' | 'SCRIMMAGE' | 'PAT' | 'FREE_KICK' | 'END';
  clockStatus: 'STOPPED' | 'RUNNING' | 'RESTART_ON_READY';  // 次のスナップまでの時計（§10.3）
  openingKicker: TeamSide;            // 最初のキックオフを蹴った側（後半は相手が蹴る）
  untimedDown: boolean;               // 時間切れのプレーで守備反則 → 時間なしの1プレーが残っている
  otState?: { firstPossession: TeamSide; possessionsDone: Record<TeamSide, number>; suddenDeath: boolean };
  result?: TeamSide | 'TIE';          // phase = END のとき
  twoMinuteWarningDone: { 2: boolean; 4: boolean };
  driveNo: number; playNo: number;
  fatigue: Record<PlayerId, number>;  // 0〜100（試合内エネルギー）。T1-20で追加
  memory: { HOME: CoachMemory; AWAY: CoachMemory };  // 試合中の傾向学習（§11.4）。T1-18で追加
}
```

- 実装は `packages/engine/src/state/`。状態は書き換えず、`advanceState` が新しい状態を返す。
- キックオフ・フリーキック中の `possession` は蹴る側、`ballOn10` は蹴る地点。PAT中は得点した側の攻撃。
- `driveNo` は攻撃権が相手に移って新しい攻撃が始まるたびに+1（マフを蹴った側が確保した場合は同じドライブが続く）。

### 3.2 ポジション

| 区分 | ポジション（コード） |
|---|---|
| 攻撃 | QB、RB、FB（RBが兼任可）、WR、TE、OL（LT/LG/C/RG/RT はスロット。選手のポジションは OT / OG / C） |
| 守備 | DE（エッジ）、DT、OLB（OLB_L/R スロット）、ILB（ILB_L/R・MLB スロット）、CB、S（FS/SS スロット）。LBはポジション適性（`04` §5.2）に合わせて OLB と ILB に分ける |
| 特殊 | K、P、リターナー（WR/RB/CBから指名） |

### 3.3 人員グループ（Personnel）

NFL表記：1桁目＝RB数、2桁目＝TE数。WRは残り。

| コード | RB | TE | WR | 用途 |
|---|---|---|---|---|
| 11 | 1 | 1 | 3 | 標準（最頻） |
| 12 | 1 | 2 | 2 | ラン・PA重視 |
| 21 | 2 | 1 | 2 | Iフォーム（FBあり） |
| 10 | 1 | 0 | 4 | パス特化 |
| 22 | 2 | 2 | 1 | ショートヤーデージ |
| 13 | 1 | 3 | 1 | ゴールライン |
| 00 | 0 | 0 | 5 | エンプティ |

### 3.4 攻撃フォーメーション（MVP 7種＋T7-06 の6種）

| コード | 名称 | 人員 | QB位置 | ラン | パス | 特徴・弱点 |
|---|---|---|---|---|---|---|
| `I_FORM` | I-Formation | 21 | センター下 | ◎ | △ | FBのリードブロック。PAの効果大。パスの出口が少なく、ブリッツ時のホットが乏しい |
| `SINGLEBACK` | Singleback | 12 / 11 | センター下 | ○ | ○ | バランス型。相手に読まれにくい |
| `SHOTGUN` | Shotgun Doubles | 11 | ショットガン | △ | ◎ | ドロップ時間が短く視野が広い。ランはボックスが軽い時に限り有効 |
| `PISTOL` | Pistol | 11 | 4yd後方 | ○ | ○ | ランとパスの中間。オプション系の拡張余地 |
| `TRIPS` | Shotgun Trips | 11 | ショットガン | △ | ◎ | 片側に3人で守備のゾーンを過負荷にする。逆サイドのXが孤立（1対1） |
| `EMPTY` | Empty | 10 / 00 | ショットガン | × | ◎ | 守備を横に広げ、ブリッツを読みやすい。保護が5人だけで、読み違えると即サック |
| `GOAL_LINE` | Goal Line | 22 / 13 | センター下 | ◎（短） | PA | 1〜2ヤード専用 |
| `DOUBLES` | Shotgun 2x2 | 11 | ショットガン | △ | ◎ | TE をスロットに出した2×2。マッチアップを作る（T7-06） |
| `SPREAD` | Spread | 10 | ショットガン | ○（軽いボックス） | ◎ | 4WR で守備をダイムに。ボックスが軽くランも通る（T7-06） |
| `BUNCH` | Bunch | 11 | ショットガン | △ | ◎ | 片側に固めてラブ・フラッドを作る。逆の X は孤立（T7-06） |
| `HEAVY` | Heavy | 13 | センター下 | ◎ | PA | TE 3人。ゴール前以外のショートヤーデージ用（T7-06） |
| `PISTOL_ACE` | Pistol Ace | 12 | 4yd後方 | ◎ | ○ | TE 2人のピストル。ゾーンとデュオ、PA（T7-06） |
| `I_TIGHT` | I Tight | 22 | センター下 | ◎ | PA | FB と TE 2人。力で押す（T7-06） |

選手配置スロット：`QB, RB, FB, X(左ワイド), Z(右ワイド), SL(左スロット), SR(右スロット), S3(5人目のレシーバー：人員00のみ。左右どちらの列にも置ける), Y(TE1), Y2(TE2), Y3(TE3：人員13のみ), LT, LG, C, RG, RT`。

### 3.5 守備フロント（MVP 5種＋T7-06 の2種）

| コード | 名称 | 構成 | 基本ボックス人数 | 想定する相手人員 |
|---|---|---|---|---|
| `BASE_43` | 4-3 | DE2 DT2 LB3 CB2 S2 | 7 | 21 / 12 |
| `BASE_34` | 3-4 | DE2(=DT寄り) NT1 OLB2 ILB2 CB2 S2 | 7 | 21 / 12 |
| `NICKEL` | Nickel 4-2-5 | DL4 LB2 CB3 S2 | 6 | 11 |
| `DIME` | Dime 4-1-6 | DL4 LB1 CB4 S2 | 5 | 10 / 00 |
| `GOAL_LINE_D` | Goal Line 6-2 | DL6 LB2 CB2 S1 | 8〜9 | 22 / 13 |
| `NICKEL_335` | Nickel 3-3-5（T7-06） | DE2 NT1 LB3 CB3 S2 | 6 | 11（Nickel の代わり） |
| `BEAR` | Bear 46（T7-06） | DE2 DT2 NT1 LB2 SS（ボックス）CB2 FS | 8 | 21 / 12（基本フロントの代わり） |

- **代わりのフロント（T7-06）**：`content/fronts.json` の `alternateOf` に、置き換えるフロントを書く。人員から決まったフロントが `NICKEL` なら 3-3-5、`BASE_43`・`BASE_34` なら Bear に、`balance.ai.altFrontShare`（3-3-5 0.3、Bear 0.2）の確率で替える（§11.3）。
- **シングルハイ**（Cover 1 / Cover 3 / Cover 0）ではSSがボックスに下がり **+1人**。

**ランフィット（ボックス内の守備者が守る穴）【仮決定】**（`content/fronts.json`。強側＝インラインTE側、§4.3）

| フロント | 弱側EDGE | 弱側C | 弱側B | 弱側A | 強側A | 強側B | 強側C | 強側EDGE |
|---|---|---|---|---|---|---|---|---|
| `BASE_43` | — | DE_L | OLB_L | DT_L | MLB | DT_R | DE_R | OLB_R |
| `BASE_34` | OLB_L | — | DE_L | NT | ILB_L | DE_R | ILB_R | OLB_R |
| `NICKEL` | — | DE_L | ILB_L | DT_L | ILB_R | DT_R | DE_R | — |
| `DIME` | — | DE_L | — | DT_L | MLB | DT_R | DE_R | — |
| `GOAL_LINE_D` | DE_L | ILB_L | DL_L | DT_L | DT_R | DL_R | ILB_R | DE_R |
| `NICKEL_335` | OLB_L | DE_L | — | NT | MLB | OLB_R | DE_R | — |
| `BEAR` | DE_L | OLB_L | DT_L | NT | MLB | DT_R | SS | DE_R |

- 「—」の穴は、シングルハイで下がるSSや、CB／Sのフォースが受け持つ（エンジン側で割り当て。T1-12 で、ボックスに入ったランフィットのない守備者が強い側の外側から順に埋める形にした。§7.3 の実装メモ）。
- 3-4のDE（DE_L/DE_R）はDT寄りなので、ポジションはDTとして扱う。
- **Cover 4** のセーフティは「遅れて入るランフィッター」として第2レベルで参加（ボックスには数えないが、アレー（Cゾーン外側）のタックル判定に参加）。

---

## 4. 抽象空間モデル

### 4.1 縦方向

`ballOn10`（0.1ヤード単位の**整数** 0〜1000）で管理。各解決の計算は小数で行い、`PlayOutcome` に入れるときに0.1ヤード単位へ丸める。記録・統計は整数ヤード。整数にするのは、ファーストダウン・ゴールラインの判定（`>=`）が誤差なく決まり、ドライブを重ねても誤差がたまらないため。以降の節の式（`gs.ballOn` など）と `PlayRecord` の `ballOn` は、読みやすさのため整数ヤードで書く（`ballOn = ballOn10 / 10`）。

### 4.2 パス・ゾーングリッド（5列×3深度＋バックフィールド）

```
          WL        SL        MD        SR        WR
       (外側)   (スロット)  (中央)   (スロット)   (外側)
 D 20+  WL-D      SL-D      MD-D      SR-D      WR-D
 I10-19 WL-I      SL-I      MD-I      SR-I      WR-I
 S 0-9  WL-S      SL-S      MD-S      SR-S      WR-S
 ────────────────── LOS（スクリメージライン）──────────────────
 BF     バックフィールド（スクリーン、スイング）
```

- 各ルートは「キャッチ地点のセル」を持つ（`アライメント列 ＋ ルートの横移動量`、深さ帯はルートの**分類**から決定：SHORT → S、INTER → I、DEEP → D、SCREEN → BF。深さ18ydのシーム・コーナーも D とし、§6.11 のとおり深い守備の範囲に入る）。
  - 立ち位置の列：`WL`・`SL`・`MD`・`SR`・`WR` はそのまま、インラインTE は左なら `SL`・右なら `SR`、バックフィールドは `MD`。
  - 横移動：「内へ」「外へ」は列数だけ（範囲があれば少ない方、指定がなければ1列）、「反対側へ」（CROSS）は左右反転、「中央」は `MD`。中央の列から「外へ」は右側へ。端の列で止まる。
  - 実装は `packages/engine/src/resolve/pass/zone.ts` の `catchCell`。
- 各ゾーン守備者は、カバレッジ・テンプレート（§6.5.1）により**セルごとの責任度（0〜1）**を持つ。
- 「同じ守備者の責任範囲に複数のレシーバーが入る」＝フラッド／ハイロー。これが相性の源泉になる。

### 4.3 ラン・ギャップ（8穴）

```
 [L-EDGE] [L-C] [L-B] [L-A] | [R-A] [R-B] [R-C] [R-EDGE]
           LT    LG    C   C    RG    RT   (TE)
```
- 強側（Strong side）＝インラインTEがいる側。TEがいなければ右を強側とする。
- 守備者はフロント・テンプレートでギャップ担当（Run fit）を割り当てられる（§7.2）。

---

## 5. 1プレーの処理

### 5.1 全体フロー（疑似コード）

```ts
function simulatePlay(gs: GameState, ctx: MatchContext, rng: Rng): PlayRecord {
  const flog = new FactorLog();              // 寄与要因の記録（乱数は消費しない）
  const sit  = classifySituation(gs);        // ダウン距離バケット、フィールドゾーン、時間帯（§11.1）
  fireHooks('PLAY_START', ctx, gs);

  // 1) 特殊局面
  if (gs.phase === 'KICKOFF' || gs.phase === 'FREE_KICK') return resolveKickoff(gs, ctx, rng, flog);
  if (gs.phase === 'PAT') return resolvePat(gs, ctx, rng, flog);

  // 2) プレーコール（コーチAI）
  const offCall = ctx.coach[gs.possession].callOffense(gs, sit, rng);          // §11.2 / hook PLAY_CALL
  const defCall = ctx.coach[opp(gs.possession)].callDefense(gs, sit, offCall.visible, rng); // §11.3

  // 3) 出場選手の決定（デプスチャート＋疲労交代＋負傷）
  const off = ctx.lineup(gs.possession, offCall, gs.fatigue);
  const def = ctx.lineup(opp(gs.possession), defCall, gs.fatigue);

  // 4) プレスナップ（偽装・読み・オーディブル・ホットルート・プレスナップ反則）
  const pre = resolvePreSnap(gs, offCall, defCall, off, def, rng, flog);        // hook PRE_SNAP_READ
  if (pre.deadBall) return finalize(gs, pre.record, ctx);

  // 5) 本体の解決
  let out: PlayOutcome;
  switch (pre.offCall.kind) {
    case 'PASS':  out = resolvePass(gs, pre, off, def, ctx, rng, flog); break; // §6
    case 'RUN':   out = resolveRun(gs, pre, off, def, ctx, rng, flog);  break; // §7
    case 'PUNT':  out = resolvePunt(gs, off, def, ctx, rng, flog);      break; // §8.2
    case 'FG':    out = resolveFieldGoal(gs, off, def, ctx, rng, flog); break; // §8.3
    case 'KNEEL': out = kneel(gs); break;
    case 'SPIKE': out = spike(gs); break;
  }

  // 6) ライブボール反則 → 受諾判断
  out = resolveLiveBallPenalties(gs, out, off, def, ctx, rng, flog);           // §9

  // 7) 負傷・疲労
  out.injuries = rollInjuries(out.contacts, gs, ctx, rng);                     // §12.3
  applyFatigue(gs, off, def, out, ctx);                                        // §12.1

  // 8) 時計
  const clockUse = computeClock(gs, out, ctx.tempo, rng);                       // §10

  // 9) 状態更新（ダウン・距離・得点・攻守交代・タッチバック・セーフティ）
  const next = advanceState(gs, out, clockUse);

  // 10) 記録（統計・実況テキスト・寄与要因・能力発動）
  return finalize(next, buildRecord(gs, pre, out, flog), ctx);
}
```

**T1-03 時点**：`step()` は「テンポとプレーの選択 → `beforeSnap` → 解決 → `afterPlay` → 記録・実況」の順に1回のスナップ（またはキック）を進める。プレーの選択と解決は仮の実装（`packages/engine/src/match/placeholder.ts`）で、T1-06〜T1-19 で上の流れの各関数に置き換える。**T1-10 からパスの解決は本物**（`resolvePass`：§6.2〜6.9）。**T1-13 からランの解決も本物**（`resolveRun`：§7。仮のコーチがランプレーと守備コールを均等に選ぶ。QBスニークは残り1yd以下のときだけ）。**T1-14 からキックと2ポイントも本物**（§8。何を蹴るか・深く蹴るかの判断は T1-19 まで仮）。**T1-15 から反則も本物**（§9）。**T1-16 からプレスナップの読み・ホットルート・オーディブルも入る**（§5.5）。**T1-17 から攻撃のプレー選択はコーチAI**（§11.2、`callOffense`）。仮のコーチのラン/パスの割合は廃止した。**T1-18 から守備のコールもコーチAI**（§11.3、`callDefense`）。**T1-19 からテンポ・4th down・キックの判断・タイムアウトもコーチAI**（§11.5）で、仮の実装はなくなった。パスを選んだときは、仮のコーチがパスプレー（T1-11 からスクリーンも含む）と守備コールを全部の中から均等に選ぶ（T1-17・T1-18 で置き換え）。ランとキックはまだ仮。仮の数字は差し替えで消すため `balance.json` に入れない（この仮実装に限った例外）。

### 5.2 実効能力値（Effective Attribute）

試合内のあらゆる判定は、内部能力値（1〜99）をこのパイプラインで変換した**実効値**を使う。

```ts
function eff(p: Player, attr: Attr, ctx: CheckContext): number {
  // 選手の部分
  let t = p.attrs[attr];
  t += CONDITION_MOD[p.condition];                 // 絶好調+4 / 好調+2 / 普通0 / 不調-2 / 絶不調-4
  t += schemeFamiliarityMod(p.team, attr);         // 戦術理解度 -3〜+3（`02` §9.5）
  t += positionFitMod(p, ctx.slot);                // 本職外スロットは -3〜-12（`04` §5）
  let v = 70 + SPREAD * (t - 70);
  v += chemistryMod(p, ctx.partner, attr);         // ペア判定のみ（`04` §11）。T2-10 から縮めずに足す
  v += abilityMods(p, attr, ctx);                  // 能力の ADD_ATTR 修正子。T2-10 から縮めずに足す                  // 能力差の幅（T1-24。SPREAD = 0.13）
  // 場面の部分（縮めない）
  v -= fatiguePenalty(p, attr, ctx.energy);        // §12.1
  v += ctx.homeField && isMental(attr) ? 1 : 0;    // ホームの利（精神系+1）
  v += ctx.clutch && isMental(attr) ? 0.06 * (p.attrs.CMP - 70) : 0;  // clutch＝第4Q残り5:00以内かつ8点差以内、または延長（CMP99→+1.7）
  return clamp(v, 1, 110);                         // 能力込みで99超えを許す（上限110）
}
```

- 実装は `packages/engine/src/effective/eff.ts`。係数は `balance.json` の `eff`（調子の補正、ホーム、clutch、適性、能力差の幅、下限・上限）と `fatigue`（疲労の係数としきい値）。
- **能力差の幅（`eff.spread`、T1-24）**：選手の部分（素の能力値・調子・適性・戦術理解度）を `eff.ratingCenter`（70）に向けて `spread` 倍に縮め、その後に場面の部分（疲労・ホーム・clutch）をそのままの大きさで足す。各判定の係数（`k × (eff − 70)`）は1人対1人の差を表すが、試合では22人×約130プレーの差が積み重なるため、そのままでは全能力 +3 のチームが94%勝っていた（`docs/calibration/T1-23.md`）。§14.2 の勝率曲線に合わせて 0.13 にした（`docs/calibration/T1-24.md`）。全能力70・普通の選手は spread に関係なく変わらない。**T2-10 から、特殊能力の ADD_ATTR と連携の能力値の点は縮めずに足す**（`04` §7.2 の効果量は縮めない実効値の尺度で書かれているため。`docs/calibration/T2-10.md`）。各判定の式をテストするときは spread 1 の balance を使う（`test/support/content.ts` の `formulaContent`・`noSpread`）。
- clutch の場面は `isClutch(gs)`：第4Q残り `eff.clutch.secondsLeft`（300秒）以内かつ点差 `eff.clutch.maxMargin`（8）以内、または延長。
- ポジション適性の補正は技術系・精神系だけにかけ、身体系（`04` §2.0）にはかけない（`04` §5.1）。適性の表にないポジションは適性0。
- 戦術理解度・連携・特殊能力は差し込み口（`EffHooks`）だけ用意し、今は0。連携は相手（`partner`）がいる判定だけ。

### 5.3 確率の組み立て方（ロジット加算＋寄与記録）

すべての主要確率は「基準ロジット＋寄与項の和」で作り、各項を記録する。

```ts
const p = Prob.logit('CATCH', B.catch.base)          // 基準
  .add('受け手の捕球', B.catch.k_cth * (eff(wr,'CTH') - 70))
  .add('投球の質',     B.catch.k_q   * (q - 0.35))
  .add('競り合い',     contested ? -B.catch.contestPen + B.catch.k_cit*(eff(wr,'CIT')-70) : 0)
  .add('能力:Sure Hands', abilityLogit)               // 能力は必ず名前付きで加算
  .record(flog);                                      // 寄与要因をログへ
const caught = rng.next() < p.value;                  // p.value = 1/(1+exp(-Σ))
```

- 係数は `balance.json` のキー（例：`catch.k_cth`）で参照。
- 実装は `packages/engine/src/prob/prob.ts`。寄与の名前は表示用の文ではなく**キー**（`判定.要因`、例：`catch.receiver`。能力は `ability:<ID>`）にし、日本語は `content/factors.ja.json`（`FactorLabelsSchema`）で引く。上の例の日本語の名前は、実装ではキーになる。
- `FactorLog.top(n)` は寄与の絶対値の大きい順（同じならキー順）、寄与0は除く。`Prob` も `FactorLog` も乱数を使わない（記録の有無で乱数の消費は変わらない）。
- `FactorLog` は「そのプレーの決定的な判定」で寄与の大きい順に3〜5項をUIへ渡す（§13.2）。

### 5.4 能力フック点と修正子

特殊能力（`04` §7）はエンジンの以下のフック点に登録され、条件を満たすと修正子を適用する。

| フックID | タイミング | 主な用途 |
|---|---|---|
| `GAME_START` / `HALF_START` / `DRIVE_START` | 区切り | 一定時間有効な効果の開始 |
| `PLAY_START` | 毎プレーの開始（プレー選択の前） | 状況で切り替わる効果の判定 |
| `PLAY_CALL` | コーチがプレーを選ぶ時 | 選択重みの変更（例：主力への配球増） |
| `PRE_SNAP_READ` | プレスナップ | カバレッジ識別、偽装、オーディブル |
| `PASS_RUSH` | ラッシュ勝利時間の算出 | 勝利時間の短縮・延長、追加ブロッカーの強制 |
| `RELEASE` | プレス対決 | リリース勝敗 |
| `ROUTE_SEP` | 分離の算出 | 分離ヤードの加減、注意配分の移動、PAの食いつき（`playActionBite`、T1-11） |
| `QB_READ` | QBの読み | 知覚ノイズ・読み時間・閾値の変更 |
| `PRESSURE` | プレッシャー到達時 | 脱出、投げ捨て、強行パス |
| `THROW` | 投球 | 精度・射程・球速 |
| `CATCH` | 捕球・競り合い | PD、INT、捕球 |
| `YAC` / `CONTACT` | タックル連鎖 | タックル成功率、ブレイクアウェイ |
| `RUN_BLOCK` / `RUN_LANE` | ラン | ブロック勝率（`runBlock`）、クライム（`climb`、T1-12）、穴の質、穴選択。スクリーンのブロック（`screenBlock`、T1-11）も `RUN_BLOCK` |
| `FUMBLE` | ボール保持 | ファンブル率、リカバー |
| `KICK` / `RETURN` | 特殊チーム | 成功率、飛距離、リターン |
| `PENALTY` | 反則判定 | 反則率 |
| `FATIGUE` / `INJURY` | プレー後 | 消耗・回復・負傷率。FATIGUE の `ADD_ATTR STA` は消耗の計算だけに使う STA（上限 ±15 の外。選手ごとに最初のプレーで1回集める。T7-06、無尽蔵・不屈のモーター） |

修正子の種類（能力定義のJSONで使う語彙）：

| オペレーション | 意味 | 例 |
|---|---|---|
| `ADD_ATTR(attr, v)` | 実効能力値に加算 | `DAC +8` |
| `ADD_LOGIT(check, v)` | 特定判定のロジットに加算 | `CATCH +0.4` |
| `ADD_SEP(v)` | 分離ヤードに加算 | `+0.6yd` |
| `ADD_TIME(target, s)` | 時間の加減 | ラッシュ勝利 `-0.3s`、ポケット `+0.5s`、フリー時の到達 `FREE_ARRIVAL -0.15s`（T2-10d） |
| `ADD_YARDS(target, yd)` | ヤードの基準に加算（T2-10d） | 捕球後の走りの基準 `YAC_BASE +1`（ルートの `yacBase` と同じく `yac.baseScale` を掛ける。持ち主がボールを持つときだけ）。ブレイクアウェイの平均 `BREAKAWAY +8`（ラン・捕球後とも。T2-22、一発屋）。インターセプトのリターン `INT_RETURN +12`（奪った選手の RETURN フック。T7-06、一撃必殺） |
| `SET_POLICY(policy)` | 判断方針の変更 | QBが投げ捨てを優先、RBがカットバックを優先 |
| `REROLL(check, mode)` | 判定の振り直し（有利／不利） | 捕球判定を有利で振り直し |
| `SHIFT_ATTENTION(target, v)` | 守備の注意配分を移動 | セーフティを深いレシーバーへ引き寄せる |
| `FORCE_ASSIGNMENT(rule)` | 割り当ての強制 | エッジラッシャーに TE/RB のチップを強制 |
| `GRANT_OPTION(option)` | 選択肢の追加 | プレスナップのオーディブル権 |
| `TRIGGER_EVENT(event)` | 特殊イベント | ブレイクアウェイ確定、ストリップ試行 |

**実装（T1-05：枠組み）**：`packages/engine/src/abilities/`
- `ModifierProvider.collect(フックの場面, rng)` が「そのフックで有効な修正子」を返す。既定は能力なし（`NO_ABILITIES`）で、乱数を使わない。能力JSONの読み込み・発動条件・発動確率・回数制限・「エネルギー50未満では身体系の能力は発動しない」は T2-04 で窓口の中に実装する。
- 修正子は常に「選手ID → 能力ID」の順に並べてから適用する（窓口が返す順番に結果が左右されない）。
- `ADD_LOGIT` は能力ごとに `ability:<能力ID>` という寄与として `Prob` に足す（`FactorLog` に能力名が残る）。同じ判定への合計は ±`balance.abilities.maxLogitPerCheck`（1.0）で止める。
- `ADD_ATTR` は `eff()` の差し込み口（`effHooksFrom`）から、その選手の能力だけを足す。選手・能力値ごとの合計は ±`balance.abilities.maxAttrBonus`（15）で止める。
- `ADD_SEP`・`ADD_TIME`・`ADD_YARDS` は対象ごとの合計、`SET_POLICY`・`GRANT_OPTION` は一覧（重複なし・並び順固定）を返す。`REROLL`・`SHIFT_ATTENTION`・`FORCE_ASSIGNMENT`・`TRIGGER_EVENT` の中身は T2-04（`04` §7.3.1）。
- **T2-04**：能力の窓口 `createAbilityProvider`（`abilities/provider.ts`）。フックの場面（`HookContext`）に、判定に加わる選手（`involved`）・出場中の選手（`lineup`）・エネルギー・プレーの事実（ルートのクラス、マン／ゾーン、急がされた投球、走りながら、投げた相手）を渡す。条件・回数・発動確率・身体系の規則は `04` §7.3.1。
- 試合の流れからは、区切り（`GAME_START`、後半と延長の開始の `HALF_START`、ドライブ最初のスナップの `DRIVE_START`）と毎プレーの `PLAY_START` を呼ぶ。プレーの中のフック（`THROW` など）は T1-06 以降、各解決を作るときにその場所から呼ぶ。
- 発動した能力は `PlayRecord.abilities`（選手ID・能力ID・フック）と `MatchResult.abilityTriggers`（＋プレー番号）に記録する。

**1回の解決で複数のフックを読むとき（T2-23）**：パス（QB_READ＋PRESSURE、YAC＋CONTACT）・ラン（CONTACT＋FUMBLE）・キック（KICK＋RETURN）は、フックを並べて修正子を集める（`collectHooks`）。効果に自分の `hook` がないと、能力の持つフックのそれぞれで同じ効果が集まり、2回足されていた。T2-23 からは、同じ選手・能力・効果は最初のフックの1回だけ数える（ENGINE_VERSION 0.12.0）。

### 5.5 プレスナップ（偽装・読み・オーディブル）

```ts
function resolvePreSnap(gs, offCall, defCall, off, def, rng, flog): PreSnapResult {
  // 1) プレスナップ反則（False Start / Offside / Delay of Game）→ 発生したらデッドボール
  // 2) 守備の見た目：偽装していれば shownCoverage ≠ actualCoverage（シングルハイ⇔ツーハイの入れ替え）
  // 3) QBのカバレッジ識別
  const idLogit = -0.2 + 0.06*(eff(qb,'AWR') - 70) + 0.03*(eff(qb,'RDP') - 70)
                - (defCall.disguise ? 1.0 + 0.01*(defCoach.defPlaycalling - 50) : 0);
  const readCorrect = rng.next() < sigmoid(idLogit);
  const perceived = readCorrect ? defCall.actual : defCall.shown;
  // 4) ブリッツ識別 → ホットルート設定（進行順の先頭に最速ルートを差し込み、プロテクションをブリッツ側へスライド）
  if (defCall.blitz && rng.next() < sigmoid(0.05*(eff(qb,'AWR') - 70))) setHotRoute(); // ピックアップ+0.5ロジット
  // 5) オーディブル：QBのAWR≥65（または能力で権限付与）かつ、プランの「QB裁量」が許す場合
  //    コーチ知識表（play.aiTags の badVs）で「認識した守備」に対して悪いプレーなら、同フォーメーションのチェック候補へ変更
  //    例：ランなのに8人ボックスで数的不利 → クイックパスへ、ディープショットなのに2-Man → ドラッグへ
  return { offCall: maybeAudibled, defCall, perceived, hotRoute, deadBall: false };
}
```

- 識別を誤ると、QBは「見えたカバレッジ」に合わせたホットルートやオーディブルをしてしまう（偽装が報われる）。
- オーディブルの判断材料（`aiTags`）はコーチの知識であり、**プレー結果の計算には使わない**。結果はあくまで §6〜7 の仕組みで決まる。

**実装（T1-16）**：`packages/engine/src/resolve/presnap/presnap.ts`（`readDefense`・`hotRouteFor`・`audibleFor`）。1) のプレスナップ反則は T1-15（`penalty.ts`）で、その後に 2)〜5) を行う。経緯は `docs/calibration/T1-16.md`。係数は `balance.presnap`。
- **偽装**：カバレッジごとの「見せる形」を `content/coverages.json` の `disguiseAs` に持つ（シングルハイ ⇔ ツーハイ：C3 → C4、C4 → C3、C2 → C3、C1・C0 → C2M、C2M → C1、FZ3 → C2）。偽装するかは守備のコーチ（T1-18）。それまでは仮のコーチが20%の確率で偽装する。DC の `defPlaycalling` は T1-17 まで50。
- **カバレッジの識別**：判定 `coverageRead`（寄与 `awareness`・`reading`・`disguise`）。読み違えると「見せた形」を信じる（偽装していなければ見せた形＝実際なので影響はない）。識別の結果は、オーディブルと、**スナップ後の読み**（T2-16）に使う：正しく読めた QB は各受け手の読み時間 `presnap.knownReadTime`（−0.12s）・分離の見え方のノイズ ×`presnap.knownNoise`（0.5）、読めなかった QB は `unknownReadTime`（+0.08s）・×`unknownNoise`（1.333）。リーグの読み率（約40%）を中心にしてあるので、平均は変わらず「読めたか」で差がつく（偽装が報われる）。読みの結果を渡さない計算（matchup の分析・テスト）では効果なし。
- **ブリッツの識別**：`blitz` ラベルのある守備コールのときだけ判定 `blitzRead`（`presnap.blitzIdBase` ＋ `blitzIdK` ×（AWR − 70））。読めたら、**ホットルート**（ルートを走る選手のうち、スクリーンとブロックに残るチェックを除いて準備時間が最も短い人。同じならスロット順）を進行順の先頭に入れ、ピックアップの判定に `presnap.hotPickupBonus`（+0.5）。プロテクションの実際のスライド（担当の付け替え）はしない。
- **オーディブル**：QB の AWR が `presnap.audibleMinAwr`（65）以上か、能力の `GRANT_OPTION('AUDIBLE')` があるとき。悪いプレー＝「`badVs<カバレッジ>` のタグが、認識したカバレッジに当たる」か「ランで、見えているボックス（フロントの人数＋シングルハイ・Cover 0 の見た目なら1。SS がもともとフロントのボックスにいる Bear では足さない。T7-06 で §7.2 の `runBox` と数え方をそろえた）がブロッカーより `presnap.audibleBoxMargin`（2）人以上多い」。変更先は同じフォーメーション・人員のプレーで、`vs<カバレッジ>`（ボックスなら `vsLoadedBox`）のタグがあるもの、なければ系統 `QUICK` のパス。なければ変えない。ランからパスに変わったら、記録のプレーの種類も変わる。
- 能力：`PRE_SNAP_READ` フック（`ADD_LOGIT` の `coverageRead`・`blitzRead`、`GRANT_OPTION('AUDIBLE')`）。
- **サイトアジャスト（T20-05）**：ルートに `sightAdjust`（`routes.json`：そのルートより準備の早い、短いルートの ID）があれば、ブリッツを読んだときのホットの受け手はそのルートに変えて走る（例：GO → HITCH、DIG → SLANT、CORNER → QUICK_OUT）。ホットルートを選ぶ準備時間も、変えた後のルートで比べる。変えるのはホットの1人だけで、ほかの受け手と進行順はそのまま。Cover 0 で、遅いルートしかないプレー（4バーティカル・セイル・フラッドなど）がドロップの前後でほぼ必ずサックになる偏り（`pnpm matchup` の C0B の列で −0.4〜−1.2）を、相性の表ではなく「ブリッツにはホットで早く投げる」仕組みで減らす。スキーマの検査：変え先は存在し、スクリーンでなく、自分は `sightAdjust` を持たず、準備が元のルートより早いこと。
- 記録：`PlayRecord.result.presnap`（偽装したか、正しく読んだか、ブリッツを読んだか、ホットルート、オーディブルの元と先）。

### 5.6 状態更新のルール（advanceState）

1プレーの結果（反則適用後）から次の状態を作る。ここはNFL規則に沿って曖昧さなく実装し、ルールテスト（§14.3）で全項目を検証する。

| # | 状況 | 処理 |
|---|---|---|
| 1 | 前進 | `newBallOn10 = ballOn10 + yards10`（内部は0.1yd単位の整数、記録は整数ヤード）。結果の型は `PlayOutcome`（`packages/engine/src/state/outcome.ts`） |
| 2 | タッチダウン | `newBallOn ≥ 100` → 攻撃側+6 → `phase = PAT` |
| 3 | ファーストダウン | `newBallOn ≥ ballOn + distance` → `down = 1`、`distance = min(10, 100 - newBallOn)`（ゴール前10yd以内は Goal to go） |
| 4 | ダウン消化 | 到達しなければ `down + 1`、`distance -= yards`。4thダウンで未到達 → ターンオーバー・オン・ダウンズ（相手ボール、位置 `100 - newBallOn`） |
| 5 | セーフティ | 攻撃側が自陣エンドゾーン内でダウン（サック・タックル・エンドゾーンからのアウトオブバウンズ）→ 守備側+2 → 失点側が自陣20ydからフリーキック |
| 6 | インターセプト／ファンブルロスト | リターン後の地点で攻守交代（新攻撃側から見て `100 - spot`）。リターンTDなら守備側の得点→ `PAT`。自陣エンドゾーン内で確保して出られなければタッチバック（20yd） |
| 7 | パント | 着地・リターン後の地点で攻守交代。エンドゾーン到達はタッチバック（20yd）。リターン側のマフを蹴る側が確保したら蹴る側のファーストダウン |
| 8 | FG | 成功 → +3 → 得点側がキックオフ。失敗 → 相手ボール：キック地点（LOS+7yd、`rules.fieldGoal.snapDepth`）と自陣20yd（`rules.fieldGoal.missMinSpot`）のうち相手に有利な方 |
| 9 | PAT | キック成功 +1、2ポイント成功 +2。PAT中に守備側がボールを奪ってエンドゾーンまで返したら守備側 +2。終了後キックオフ |
| 10 | キックオフ | §8.1の地点から受ける側が1st & 10 |
| 11 | 反則 | プレスナップ反則はダウンをやり直す（距離のみ変化）。罰則はゴールまでの距離の半分を超えない（ハーフ・ディスタンス）。守備反則の一部は自動ファーストダウン。ピリオド終了時のプレーで守備反則があれば時間なしで1プレー追加 |
| 12 | ピリオド終了 | `clock ≤ 0` でピリオド終了。第2Q終了 → ハーフタイム（後半のキックオフは前半に受けた側が蹴る）。第4Q終了時に同点 → 延長 |
| 13 | 2ミニッツ・ウォーニング | スナップ前の経過で2:00を跨ぐなら2:00で停止。プレー中に跨いだらプレーの後に停止（各ハーフ1回） |
| 14 | 延長 | コイントス（試合シードの乱数）→ 受ける側が先攻。両チームが1回ずつ攻撃権を終えるまで続行（最初の攻撃権中に守備側が得点したら即終了）。以降は先に得点した側の勝ち。レギュラーシーズンは10分経過で引き分け、プレーオフは15分ピリオドを繰り返す |

---

## 6. パスプレーの解決

### 6.1 ルート・ライブラリ（MVP 19種＋T7-06 の6種）

| コード | 名称 | 深さ(yd) | 準備時間(s) | 横移動 | 分類 | 対マン基準分離(yd) | 対ゾーン補正 | YAC基準(yd) | サイドライン |
|---|---|---|---|---|---|---|---|---|---|
| `FLAT` | フラット | 2 | 0.9 | 外へ2列 | SHORT | 2.0 | 0 | 3.5 | ○ |
| `BUBBLE` | バブルスクリーン | -1 | 0.6 | 外へ | SCREEN | — | — | 5.0 | ○ |
| `SLANT` | スラント | 5 | 1.0 | 内へ1列 | SHORT | 1.3 | 0 | 4.5 | |
| `QUICK_OUT` | クイックアウト | 5 | 1.1 | 外へ1列 | SHORT | 1.1 | 0 | 1.5 | ○ |
| `HITCH` | ヒッチ | 6 | 1.2 | なし | SHORT | 1.2 | +0.2 | 2.0 | |
| `STICK` | スティック | 6 | 1.3 | なし | SHORT | 1.2 | +0.3 | 2.5 | |
| `DRAG` | ドラッグ | 4 | 1.6 | 内へ2〜3列 | SHORT | 1.4 | 0 | 4.5 | |
| `CHECK` | チェックダウン(RB) | 3 | 1.8 | 中央 | SHORT | 1.8 | +0.2 | 4.0 | |
| `CURL` | カール | 11 | 1.9 | なし | INTER | 1.1 | +0.3 | 2.0 | |
| `OUT` | アウト | 12 | 1.9 | 外へ1列 | INTER | 1.0 | 0 | 1.5 | ○ |
| `DIG` | ディグ | 14 | 2.3 | 内へ2列 | INTER | 1.1 | +0.1 | 3.0 | |
| `CROSS` | クロス | 15 | 2.6 | 反対側へ | INTER | 1.3 | 0 | 4.0 | |
| `COMEBACK` | カムバック | 15 | 2.4 | 外へ | INTER | 1.3 | 0 | 1.0 | ○ |
| `SEAM` | シーム | 18 | 2.0 | なし | DEEP | 0.8 | 0 | 4.0 | |
| `CORNER` | コーナー | 18 | 2.5 | 外へ1列 | DEEP | 1.1 | 0 | 2.5 | ○ |
| `POST` | ポスト | 20 | 2.5 | 内へ1列 | DEEP | 1.0 | 0 | 4.0 | |
| `WHEEL` | ホイール(RB/TE) | 20 | 2.5 | 外へ | DEEP | 1.5 | -0.2 | 4.0 | ○ |
| `GO` | ゴー／フェード | 30 | 2.4 | なし | DEEP | 0.6 | -0.3 | 3.0 | |
| `SCREEN` | RBスクリーン | -2 | 1.9 | BF | SCREEN | — | — | 6.0 | |
| `WHIP` | ウィップ | 5 | 1.4 | 外へ1列 | SHORT | 1.2 | 0 | 2.0 | ○ |
| `ARROW` | アロー | 3 | 0.9 | 外へ2列 | SHORT | 1.3 | 0 | 3.0 | ○ |
| `SHALLOW` | シャロークロス | 3 | 1.7 | 反対側へ | SHORT | 1.2 | 0 | 3.5 | |
| `SAIL` | セイル | 16 | 2.4 | 外へ2列 | INTER | 1.0 | 0 | 1.5 | ○ |
| `POST_CORNER` | ポストコーナー | 22 | 2.9 | 外へ1列 | DEEP | 1.0 | 0 | 2.0 | ○ |
| `TUNNEL` | トンネルスクリーン | -1 | 0.8 | 内へ | SCREEN | — | — | 4.5 | |

- 準備時間（readyTime）：スナップからそのルートが「投げられる状態」になるまで。
- `GO` のキャッチ地点は 25〜40yd（QBの射程と分離で決まる）。
- スクリーン系は分離ではなく「ブロッカー数 vs 近くの守備者数」で解決（§6.10.2）。スクリーンのルートは、ブロックに出る OL の人数 `screenOl` を持つ（BUBBLE 0、SCREEN 3、TUNNEL 2。T1-11、T7-06）。T7-06 の6種の値は、リーグの KPI を変えないように控えめにした（最初の案ではパスの1試投が +0.2 上がった）。

### 6.2 プロテクションとパスラッシュ

#### 6.2.1 割り当て

1. 守備コールからラッシャー集合 `R`（3〜7人）を決める。ブリッツャーはスナップ時に判明する。**ラッシャーが5人以上のコールをブリッツとし、守備コールに `blitz`（記録用の名前、§13.1）を付ける**（4人以下には付けない。3-4のOLBが4人目として出るのは通常のラッシュ）。
2. プロテクション方式（プレー定義）：`FIVE`（OLのみ）、`SLIDE_6`（RBが残る。ブリッツがなければRBはチェックリリース）、`MAX_7`（TE＋RB）。QBとOL以外の5人のうち、最初からルートに出る人数は `FIVE` 5人／`SLIDE_6` 4人／`MAX_7` 3人。残りはブロックに残る（`blitzCheck` のルートはブリッツがなければ出る）。
3. OLはDLを優先して担当。RB/TEは「ブリッツピックアップ判定」で追加ラッシャーを担当：
   `pickupLogit = 0.8 + 0.05*(eff(rb,'AWR')-70) + 0.04*(passBlock(rb)-70)`。失敗するとそのブリッツャーはフリー。
4. `|R| > ブロッカー数` なら、**フリーラッシャー**が発生。

**割り当ての手順**（T1-06、`packages/engine/src/resolve/pass/rush.ts` の `assignProtection`。乱数なし）
1. ラッシャーはフロントの並び（ラインは左から右）で扱う。DLのラッシャー（フロントで DE/DT のスロット）をOLに割り当てる：DL 5人以上 → LT・LG・C・RG・RT が左から順に1人ずつ（6人目以降のDLは次の手順へ）、4人 → LT・LG・RG・RT、3人 → LT・C・RT、2人 → LG・RG、1人 → C。
2. DL以外のラッシャー（と余ったDL）は、スロット名の左右（`_L` は左端から、`_R` は右端から、どちらでもなければ C・LG・RG・LT・RT の順）で空いているOLが担当する。
3. それでも空いたOLは、隣のOLの相手（まだ2人がかりでない方）を2人がかりにする。手ごわい方（能力値からの有利さ。同じなら左）を選ぶ。
4. 余ったラッシャーは、ブロックに残った選手（ルートなし、またはブリッツ時の `blitzCheck`）が左から順にピックアップ判定で担当する。失敗するか担当がいなければフリー。ブリッツでないときの `blitzCheck` はルートに出る。
5. ブロックに残った選手は余ったラッシャーを拾うだけで、2人がかりには加わらない（`MAX_7` が4人ラッシュに対して `SLIDE_6` より有利にならない点は、キャリブレーションで見直す）。

- `passBlock(rb)` は PBP と PBF の平均。ピックアップの係数は `balance.json` の `pickup`（`base`・`k_awr`・`k_block`）。判定は `Prob`（`pickup`、寄与 `pickup.awareness`・`pickup.blocking`）で記録する。能力の `ADD_LOGIT(pickup)` は、そのピックアップのバックとラッシャー本人の分だけを足す（T2-10d。それまではプレーのすべてのピックアップに足していた）。ラッシャーの結果に `pickup`（バック・成功したか）を残す。
- 出場選手は `lineup()`（`packages/engine/src/team/lineup.ts`）：スロットごとにデプスチャートの先頭から、まだ出ていない選手を置く（疲労・負傷の交代は T1-20）。

#### 6.2.2 1対1のラッシュ勝利時間

ラッシャーはパワー系とフィネス系のうち、相手ブロッカーに対して有利な方を選ぶ。

```ts
const powerEdge   = (0.7*eff(r,'PMV') + 0.3*eff(r,'STR')) - (0.7*eff(b,'PBP') + 0.3*eff(b,'STR'));
const finesseEdge = (0.6*eff(r,'FMV') + 0.2*eff(r,'ACC') + 0.2*eff(r,'AGI'))
                  - (0.7*eff(b,'PBF') + 0.3*eff(b,'AGI'));
const edge = Math.max(powerEdge, finesseEdge);           // 選んだ方の差
const mu = B.rush.base - B.rush.k * edge;                // 初期値 base=2.9s, k=0.045 s/pt
let winTime = clamp(rng.normal(mu, B.rush.sigma /*0.55*/), 0.9, 7.0);
if (doubleTeamed) winTime += B.rush.doubleTeamBonus;     // +1.0s
const arrival = winTime + travelTime(r);                 // 0.4〜0.7s（ACC・SPDが高いほど短い）
```

- 勝利時間は `rush.minWin`〜`rush.maxWin`（0.9〜7.0秒）に収め、能力 `ADD_TIME(RUSH_WIN)` はそのラッシャーの勝利時間に足す。
- `travelTime(r) = clamp(0.55 - 0.003*((eff(r,'ACC')+eff(r,'SPD'))/2 - 70), 0.4, 0.7)`（`rush.travelBase`・`travelK`・`travelMin`・`travelMax`）。
- **フリーラッシャー**：`arrival = 1.6 + rng.uniform(0, 0.4) - 0.005*(eff(r,'SPD')-70)`（`rush.freeRusherBase`・`freeRusherSpread`・`freeRusherSpdK`）。能力 `ADD_TIME(FREE_ARRIVAL)` はそのラッシャーがフリーのときの到達時刻に足す（T2-10d、LB_BLITZER）。
- **ポケット・プレゼンス**：QBのプレッシャー到達時刻に `+0.008*(eff(qb,'PKT')-70)` 秒（ステップアップ・スライド。`rush.pocketK`）。能力 `ADD_TIME(POCKET)` もここに足す。
- 乱数はラッシャーをフロントの並びで1人ずつ、ピックアップ判定 → 勝利時間（フリーならフリーの到達時間）の順に使う。
- プレッシャー到達時刻 `tPressure = min(arrival)`。到達したラッシャーを `pressurer` とする。

#### 6.2.3 ドロップバック時間

| ドロップ | 時間(s) | 備考 |
|---|---|---|
| `SG_QUICK`（ショットガン・クイック） | 0.9 | スラント・バブル等 |
| `SG_3` | 1.4 | |
| `SG_5` | 1.9 | |
| `UC_3`（センター下3歩） | 1.3 | |
| `UC_5` | 1.9 | |
| `UC_7` | 2.5 | 深いパス用 |
| `PA_UC`（PAフェイク込み） | 2.4 | 守備のバイト判定（§6.10.1）あり |
| `PA_SG` | 2.0 | |
| `BOOT`（ブーツレッグ） | 2.2 | 移動しながら投げる（TOR使用）。逆サイドのラッシュは遅れる（+0.6s） |

ドロップの時間は `balance.json` の `drop`、ブーツレッグの遅れは `rush.bootBacksideDelay`。ブーツレッグは右へ動くものとし、`_L` のラッシャーを逆サイドとする。

### 6.3 リリース（プレス対決）

プレスマン時のみ：

```ts
const pWin = sigmoid(B.release.base /*0.3*/ + B.release.k /*0.06*/ * (eff(wr,'RLS') - eff(cb,'PRS')));
if (rng.next() < pWin) { sep += 0.5; }                     // リリース勝ち
else { sep -= 0.9; route.readyTime += 0.3; }               // 押し出されてタイミングが遅れる
```
オフマン（クッションあり）：SHORT分類のルートに `+0.3yd`（`release.offCushionShort`）。

- プレスかどうかは守備コールのマンの割り当ての `press`（省略はオフ）。今のデータでは Cover 0・Cover 1 ブリッツ・2-Man の外側のCBがプレス。ゲームプランの「Press Man」でプレスを増やすのは T1-18。
- 判定は `Prob`（`release`、寄与 `release.matchup`）で記録し、能力フック `RELEASE` の `ADD_LOGIT(release)` が効く。

### 6.4 マンカバレッジでの分離

```ts
function manSeparation(wr, db, route, ctx): number {
  const rr = routeRunning(wr, route.class);                // SHORT:SRR, INTER:MRR, DEEP:DRR
  let s = route.baseMan;
  s += B.man.k_rr * (rr - eff(db,'MCV'));                  // 0.07 yd/pt
  if (route.class === 'DEEP') s += B.man.k_spd * (eff(wr,'SPD') - eff(db,'SPD'));   // 0.05
  else s += B.man.k_quick * (quick(wr) - quick(db));       // 0.02, quick=(ACC+AGI)/2
  s += releaseResult;                                      // §6.3
  if (route.isRub && ctx.concept.hasRub) s += B.man.rubBonus;   // メッシュ等：+0.8
  s -= deepHelp(route, ctx);                               // 下記
  s += rng.normal(0, B.sep.sigma /*0.55*/);
  return s;
}
// 深いヘルプ：Cover 1 のFS、2-Man の2人のセーフティなど
deepHelp = route.class==='DEEP' ? 0.8 * resp(helper, cell) * zoneQuality(helper)
         : (route.class==='INTER' && robber) ? 0.5 * resp(robber, cell) * zoneQuality(robber) : 0;
```

**実装（T1-07）**：`packages/engine/src/resolve/pass/man.ts`
- ルートを走るのはプレーの `routes` の選手。ただしブリッツ時の `blitzCheck` はブロックに残る（`routeRunners`）。
- **マンの割り当て**（`matchMan`）：`manTarget` をフォーメーションの並び（列）で受け手に当てる。外側の左 → `WL`、外側の右 → `WR`、スロット → `SL`／`SR`（次に `MD`）、TE → `INLINE_L`／`INLINE_R`、バック → `BF`。左右の指定がなければどちらでも、同じ列に複数いればスロット順。左右の指定がある守備者から先に当て、当たらなかった守備者は残った受け手に順に付く。それでも余った受け手は「マンで誰も付いていない」（分離は `man.uncovered` = 6.0yd、時間変化なし。ゾーンの守備者が近くにいる場合は T1-08 で扱う）。受け手がいない守備者は何もしない。
- ラブのあるコンセプト（`ctx.concept.hasRub`）は「`isRub` のルートが2本以上あるプレー」（メッシュ）。
- 深いヘルプの責任度 `resp` と `zoneQuality` は、ゾーンのマスの計算（§6.5、T1-08）から受け取る。ロバーの係数は `man.robberHelp`（0.5）。
- 能力フック `ROUTE_SEP` の `ADD_SEP` は、受け手と、付いている守備者の両方の分を足す。
- 乱数は受け手ごとに、リリース（プレスのみ）→ 分離のばらつきの順に使う。SCREEN 分類のルートは分離を使わない（§6.10.2）。

時間経過：`sep(t) = sep_ready + drift*(t - readyTime)`。
- SHORT/INTER：`drift = -0.4 yd/s`（守備が追いつく）
- DEEP：`drift = 0.05*(SPD差)` yd/s、±1.5yd で頭打ち（速い方が離していく）。頭打ちは時間変化の合計に対してかける（`sep.driftDeepK`・`sep.driftDeepCap`）
- 準備時間より前の分離は、準備時間の値のまま（`separationAt`）

### 6.5 ゾーンカバレッジでの分離

#### 6.5.1 ゾーン役割テンプレート（セル責任度）

| 役割 | 主なセル（責任度） |
|---|---|
| `D3`（外側ディープ1/3） | 同側W-D 1.0、同側S-D 0.5、同側W-I 0.4 |
| `D3M`（中央ディープ1/3） | MD-D 1.0、SL-D 0.5、SR-D 0.5 |
| `D2`（ディープ1/2） | 同側S-D 1.0、同側W-D 0.8、MD-D 0.5、同側W-I 0.3 |
| `D4`（外側クォーター） | 同側W-D 1.0、同側W-I 0.6、同側S-D 0.3 |
| `D4i`（内側クォーター） | 同側S-D 1.0、同側S-I 0.6、MD-D 0.6、MD-I 0.4（T1-10c で追加：Cover 4 の中央の中距離の穴をふさぐ） |
| `CS`（Cover 2 のスクワットCB） | 同側W-S 1.0、同側W-I 0.5 |
| `CF`（カール・フラット） | 同側W-S 1.0、同側S-S 0.6、同側S-I 0.5 |
| `HK`（フック・カール） | MD-S 1.0、同側S-S 0.5、MD-I 0.6、同側S-I 0.4 |
| `MH`（ミドル・ホール：Tampa 2のMike） | MD-I 1.0、MD-S 0.6、MD-D 0.4 |
| `ROB`（ロバー） | MD-I 1.0、SL-I 0.4、SR-I 0.4 |
| `MAN(target)` | 対象レシーバーに追従（セル責任なし） |
| `RUSH` / `SPY` | ラッシュ／QBスパイ（スクランブル抑止） |

- 「同側」は役割を置いた側（L／R）。中央（M）に置いた役割では同側と反対側を区別せず、両側に同じ責任度を持つ（例：Cover 2 の3人目の `HK`）。
- ラブルート（§6.4 の `route.isRub`）はMVPでは `DRAG` のみ。

#### 6.5.2 カバレッジ一覧（MVP）

| コード | 名称 | 深い守備 | 下の守備 | 典型ラッシュ | 強い相手 | 弱い相手（仕組みから） |
|---|---|---|---|---|---|---|
| `C0` | Cover 0 | なし | 全員マン | 6〜7 | ショートパス、ラン | スクリーン、深いパス、ホットルート |
| `C1` | Cover 1 | FS `D3M` | マン＋（ロバーまたは追加ラッシュ） | 4〜5（ロバーありは4） | ラン、ショート | ラブ（メッシュ）、ダブルムーブ |
| `C2` | Cover 2 | `D2`×2 | `CS`×2 `HK`×2〜3 | 4 | ショート外側、深い外側 | シーム中央、スマッシュ（コーナー）、ラン |
| `C3` | Cover 3 | `D3`×2 `D3M` | `CF`×2 `HK`×2 | 4 | ラン、深い外側 | フラッド、4本縦、カール・フラット |
| `C4` | Cover 4 | `D4`×2 `D4i`×2 | `CF`×2 `HK` | 4 | 深いパス、ラン（セーフティが速く入る） | 下のハイロー、フラット、外へのラン |
| `C2M` | 2-Man | `D2`×2 | 全員マン | 4 | 深いパス、3rd&long | QBスクランブル、ドラッグ、ラン |
| `FZ3` | Fire Zone | `D3`×2 `D3M` | `CF`×2 `HK`（3人） | 5 | 3rd&medium、ショート | ホットが通ればビッグゲイン |
| `C2T` | Tampa 2（T7-06） | `D2`×2 | `CS`×2 `HK`×2 `MH` | 4 | シーム中央、深い外側 | フラット、カール、ラン |
| `C6` | Cover 6（T7-06） | 左 `D4` `D4i`、右 `D2` | `CF` `CS` `HK`×2 | 4 | 深いパス、片側のフラッド | 2の側のハイロー |
| `C3D` | Drop 8（T7-06） | `D3`×2 `D3M` | `CF`×2 `HK`×2 `MH`（8人） | 3 | 3rd&long、深いパス | ラン、時間がかかるパス（ラッシュが3人） |

- **T7-06 の判断**：完成版目標の例にあった Cover 2 Robber は、Cover 2 の `HK` を `ROB` に替えるだけで差が小さいので入れず、3人ラッシュの Drop 8 を入れた（ラッシュ人数の幅が広がる）。偽装の見せる形は C2T・C6 → C3、C3D → C4。

- ロバー（`ROB`）やスパイ（`SPY`）を足せるのは、下がマンのカバレッジ（C0・C1・C2M）だけ。使うかどうかは守備コールごとに決める（`content/plays/defense`）。スパイは守備のゲームプランの QB スパイ（T3-08a、`qbSpy`）がスナップの時点で付けるので、スパイの入った守備コールが無くても使われる（`content:lint` は `SPY` を未使用として数えない）。

#### 6.5.3 注意配分（フラッドの表現）

ある守備者 `d` の責任範囲（責任度0.5以上のセル）に、**同じ時間帯（readyTimeの差が0.8s以内）にk人のレシーバー**が入るとき：

```ts
attention(d, r) = 1 / k;                                        // 分散（範囲外なら1）
attention'(d, r) = attention + (1 - attention) * patternMatch(d); // 優れた守備者は分散を緩和
patternMatch(d) = clamp(((eff(d,'ZCV') + eff(d,'PRC'))/2 - 50) / 100, 0, 0.49);
zoneQuality(d) = 0.6 + 0.004 * eff(d,'ZCV');                    // ZCV50→0.8、99→約1.0
```
- 責任度は §6.5.4 の重さの式で1回だけ掛ける（`attention` には含めない）。
- 責任範囲のしきい値（0.5）と式の数字は `balance.json` の `zone`（`areaThreshold`・`qualityBase`・`qualityK`・`patternCenter`・`patternScale`・`patternMax`、時間帯は `flowWindow`）。
- 中央（M）に置いた役割は、`S`／`S_FAR`、`W`／`W_FAR` を左右両方の列に当てる（§6.5.1）。

#### 6.5.4 ゾーン分離の式

```ts
function zoneSeparation(wr, route, ctx): number {
  const cell = route.catchCell;
  let load = 0;
  for (const d of ctx.zoneDefenders) load += resp(d, cell) * attention'(d, wr) * zoneQuality(d);
  load = Math.min(load, 1.6);
  let s = B.zone.Z0 /*2.3*/ - B.zone.Z1 /*1.4*/ * load;  // load 0（穴）→2.3yd、1.0→0.9yd、1.6→0.06yd（T1-10b で 3.0／2.0 から変更。Z1 は初期値1.6から調整）
  s += B.zone.k_rr  * (routeRunning(wr, route.class) - 70);          // 0.04
  s += B.zone.k_awr * (eff(wr,'AWR') - avgPRC(ctx.nearDefenders));   // 0.03（空きスペースを見つける）
  s += route.zoneBonus;
  s += rng.normal(0, B.sep.sigma);
  return s;
}
```
時間経過：`drift = -0.6 yd/s`（ゾーンが寄ってくる）。ただしQBがポケット外でプレーを延長した場合は `+0.4 yd/s`（カバレッジの崩壊＝スクランブル・ドリル。T1-09 で扱う）。

- `nearDefenders` は、そのマスの責任度が0より大きいゾーンの守備者。いなければ PRC 70 を基準にする。能力 `ADD_SEP` は受け手と `nearDefenders` の分を足す。

#### 6.5.5 マンとゾーンをまとめる（T1-08、`packages/engine/src/resolve/pass/coverage.ts`）

`resolveCoverage` が、ルートを走る全員の分離を出す（スロット順、乱数も同じ順）。
- ゾーンのカバレッジ：全員ゾーンの分離（§6.5.4）。
- マンのカバレッジ：マンの分離（§6.4）。深いルートには深いゾーンの守備者のうち「責任度×ゾーンの質」が最大の1人が深いヘルプ、中距離のルートには下のゾーンの守備者（ロバー）の最大の1人がロバーのヘルプ。
- マンで誰も付いていない受け手：そのマスに責任度のあるゾーンの守備者がいればゾーンの分離、いなければ `man.uncovered`（6.0yd）。
- スクリーン分類のルートは分離を出さず、別に返す（§6.10.2、T1-11）。
- プレーアクションで食いついた守備者（`bitten`）は、ゾーンなら背後のマスの責任度が減り、マンなら担当の分離が増える（§6.10.1、T1-11）。
- 中立地（`neutral`）ではどちらにもホームの利をつけない。

#### 6.5.6 3rd・4th down のマーカー守備（T1-24b）

3rd down の更新率が高すぎた（T1-24 で 43〜45%、目標 37〜42%）。NFL の守備は 3rd down の中〜長距離で「マーカー（ファーストダウンの線）に座る」：ゾーンの守備者はマーカーの深さで待ち、手前で捕られたら前に詰めてマーカーの手前で倒す。これを相性表ではなく仕組みとして入れる。

- **適用**：`down ≥ stick.minDown`（3）かつ残り `≥ stick.minDistance`（3ヤード）。それ未満の短い距離（3rd & 1〜2）は対象外（ラン・スニークの判断はそのまま）。
- **マーカー付近の分離**：ゾーンで守られたルートのうち、捕球の深さ（`route.depth`）がマーカーから `stick.markerWindow`（3ヤード）以内のものは、ゾーン分離から `stick.sepPenalty`（0.9）を引く。マンは対象外（守備者は受け手について行くため）。
- **手前の囲い込み**：エアヤードがマーカーに届かない捕球（スクリーンを含む）は、YAC のタックル判定ごとにロジット `+stick.tackleShort`（1.5）。寄与は `tackle.stick` として FactorLog に記録する。
- 完了率が下がった分は `sep.catchOffset` を 1.6 → 1.7 に上げて戻した（全パス共通の較正値。§6.8.2）。
- 結果は `docs/calibration/T1-24b.md`。

### 6.6 QBの読み（プログレッション）

```ts
function qbRead(qb, play, recvs, tPressure, ctx, rng): ReadResult {
  let t = play.dropTime;
  const readTime = 0.62 - 0.004 * (eff(qb,'RDP') - 50);          // RDP50→0.62s、99→0.42s
  const sigmaP   = 0.2 + 0.012 * (100 - (0.6*eff(qb,'RDP') + 0.4*eff(qb,'AWR'))); // 知覚ノイズ
  const order = ctx.hotRoute ? [ctx.hotRoute, ...play.progression] : play.progression;
  for (let i = 0; i < order.length; i++) {
    const r = order[i];
    t = Math.max(t, r.route.readyTime - anticipation(qb, r));     // 先読み（T1-10b）
    if (t >= tPressure - B.qb.hurryWindow /*0.4*/) return { kind: 'PRESSURED', t };  // → まずポケット内の移動（§6.7）
    const trueSep = r.sepAt(Math.max(t, r.route.readyTime));      // 分離はボールが届く（受け手が曲がった）時点の値
    const seen    = trueSep + rng.normal(0, sigmaP);
    const thr     = throwThreshold(qb, r, ctx);                    // 下記
    if (seen >= thr) return { kind: 'THROW', target: r, t, trueSep };
    t += readTime;
  }
  return { kind: 'NO_ONE_OPEN', t };
}

function throwThreshold(qb, r, ctx): number {
  let thr = B.qb.thrBase;                                         // 1.2yd
  thr -= 0.4 * ctx.aggression;                                    // ゲームプランの攻撃性 -1〜+1
  thr -= archetype(qb) === 'GUNSLINGER' ? 0.2 : 0;
  if (ctx.sit.isThirdDown && r.route.depth < ctx.gs.distance && !r.isLastRead) thr += 0.6; // 1st down線を越えない相手は後回し
  if (r.isCheckdown) thr -= 0.3;                                  // チェックダウンは妥協して投げる
  return thr;
}
```

- **誤判断が自然にINTを生む**：知覚ノイズが大きい（RDP・AWRが低い）QBは、実際には閉じている窓に投げる。
- 3rd downでは「線を越えるルート」を優先する（4th down も同じ）。

**実装（T1-09）**：`packages/engine/src/resolve/pass/qb.ts`
- 読む順番：ホットルート（T1-16 で実装、§5.5）→ `play.progression`。ルートを走っていない選手（ブロックに残った選手・スクリーン）は飛ばす。
- 「最後の読み」＝読む順番の最後。「チェックダウン」＝バック（RB・FB）の SHORT ルート、または `CHECK`。
- 攻撃性（ゲームプラン、T1-17）とガンスリンガー（アーキタイプ、T2-02）は引数で受け取り、既定は 0・いいえ。
- 係数は `balance.json` の `qb`（`readTimeCenter` 50、`noiseBase`・`noiseK`、`aggressionK`、`gunslingerBonus`、`thirdDownPenalty`、`checkdownBonus`）。重み（0.6 RDP＋0.4 AWR）は式の定義としてコードに書く。
- 全員を読み終えて誰も空いていなければ（`NO_ONE_OPEN`）、QBはボールを持ったままプレッシャーを待ち、来た時点で §6.7 に入る（カバレッジ・サック）。
- 能力：`QB_READ` の `ADD_TIME(READ_TIME)` は読み時間、`ADD_TIME(HURRY_WINDOW)` はプレッシャー判定の猶予（−なら長く粘れる）。

**先読み（T1-10b）**：QBは受け手のルートが曲がり終わる少し前から読み始められる。
```ts
anticipation(qb, r) = clamp(0.10 + 0.004 * (eff(qb,'AWR') - 70) + chemistryAnticipation(qb, r), 0, 0.35);  // 秒
```
- 係数は `qb.anticipationBase`（0.10）・`qb.anticipationK`（0.004）・`qb.anticipationMax`（0.35）。下限は0。
- 読み始め（＝その読みの時刻 `t`）は `readyTime − anticipation` まで早まる。分離は `readyTime` の値（ボールが届くのは受け手が曲がったとき）を使い、投げる時刻は読みの時刻 `t`。空中時間はそこから数える。
- QBがすでに `readyTime` より後にいる読み（前の読みで時間を使った場合）では、先読みは効かない。
- `chemistryAnticipation` は連携（T2-09）の差し込み口：受け手ごとに先読みに足す秒数を返す関数。今は0。足した後も 0〜0.35秒に収める。

### 6.7 プレッシャー時の処理

```ts
// 0) ポケット内の移動（T1-10b、1プレーに1回、最初にプレッシャーが来たとき）
//    最初に届いたラッシャーが外側（エッジ）なら一歩前へ、内側なら横へ。
const edge = isEdge(pressurer.slot);                 // DE_L/R・OLB_L/R・CB → 外側、それ以外 → 内側
const pMove = sigmoid((edge ? B.pocket.edgeBase /*0.0*/ : B.pocket.insideBase /*-1.0*/) + B.pocket.k_pkt /*0.04*/ * (eff(qb,'PKT') - 70));
if (rng.next() < pMove) {
  tPressure = Math.min(tPressure + (edge ? B.pocket.edgeGain /*0.4*/ : B.pocket.insideGain /*0.25*/), secondArrival);
  // 読みを続ける（§6.6 の続きから）。次にプレッシャーが来たら onPressure へ
}

function onPressure(qb, read, pressurer, ctx, rng) {
  // a) 開いている相手がいれば、プレッシャー下で投げる（余裕 0.8、T1-10b で 0.5 から変更）
  if (read.bestSeen >= throwThreshold(qb, read.best, ctx) - B.qb.pressureThrowSlack /*0.8*/) return throwBall(read.best, { hurried: true });
  // b) 脱出判定
  const escLogit = B.esc.base /*-0.9*/ + 0.05*(mobility(qb) - pursuit(pressurer)) + 0.02*(eff(qb,'PKT')-70);
  if (rng.next() < sigmoid(escLogit)) {
    // ポケット外へ：0.8〜1.5秒延長。スクランブル走か、移動しながらのパス（TOR）
    return extendPlay(qb, { onRun: true, extraTime: rng.uniform(0.8, 1.5) });
  }
  // c) 投げ捨て（判断力が高いほど選ぶ）
  const pThrowAway = clamp((eff(qb,'DEC') - 40) / 100 * 0.6, 0, 0.45);
  if (rng.next() < pThrowAway) return incompleteThrowAway();
  // d) サックの仕上げ（T1-10b）：ラッシャーがQBを倒しきれるか
  const pFinish = sigmoid(B.sack.finishBase /*1.0（T1-24 で 0.4 から）*/ + B.sack.finishK /*0.04*/ * (eff(pressurer,'TAK') - (0.5*eff(qb,'STR') + 0.5*eff(qb,'ELU'))));
  if (rng.next() >= pFinish) return hitThrow();       // つぶされながらの投げ：パス失敗、QBヒットとして記録
  return sack({ yards: clamp(rng.normal(-7, 2), -15, -1), stripCheck: true });
}
// mobility = 0.35*SPD + 0.25*AGI + 0.2*ACC + 0.2*ELU ／ pursuit = 0.5*PUR + 0.3*SPD + 0.2*TAK
```

- **ストリップサック**：`logit = -2.6 + 0.04*(eff(r,'HIT')-70) - 0.04*(eff(qb,'CAR')-70)` → 約7%。ボールは守備側55%でリカバー。倒しきったサックだけで判定する。

**T1-10b の補足**
- 外側（エッジ）のラッシャー：スロットが `DE_L`・`DE_R`・`OLB_L`・`OLB_R`・`CB1〜4`。内側：`DT_L`・`DT_R`・`NT`・`DL_L`・`DL_R`・`ILB_L`・`ILB_R`・`MLB`・`FS`・`SS`。
- ポケット内の移動に成功したときの新しいプレッシャー到着は「最初の到着＋稼げる秒数」と「2人目のラッシャーの到着（＋ポケット感覚の補正）」の早い方。2人目がいなければ、そのまま足す。
- つぶされながらの投げ：パス失敗（INTにはならない）、所要4〜6秒。プレーの記録 `result.qbHit` とチームの集計 `qbHitsTaken` に残す（個人の統計は T1-21）。
- 判定は `Prob` で記録：`pocketMove`（寄与 `pocketMove.pocket`）、`sackFinish`（寄与 `sackFinish.matchup`）。
- 乱数の順番：読みごとの知覚ノイズ →（最初のプレッシャーで）ポケット内の移動 → … → 脱出 → 延長時間 → 投げ捨て → サックの仕上げ → サックのヤード → ストリップ → リカバー。

**実装（T1-09）**：`packages/engine/src/resolve/pass/qb.ts` の `resolveDropback`
- a) の `read.bestSeen` は、プレッシャーまでに読んだ受け手の「見えた分離」の最大。まだ誰も読んでいなければ a) はない。急いで投げる基準の緩み 0.5 は `qb.pressureThrowSlack`。
- b) 脱出の後：脱出した時点から受け手の分離は `sep.driftScramble`（+0.4yd/秒）で広がる（スクランブル・ドリル）。延長が終わった時点で、投げる基準を超えて空いている受け手がいれば、いちばん空いている相手に移動しながら投げる（`onRun`。投球は TOR を使う：T1-10）。いなければスクランブルで走る（ヤードは T1-13）。
- c) 投げ捨ての確率は、`Prob` で記録するためロジットに直して使う（0%はロジットにできないので下限0.1%）。
- 係数は `balance.json` の `escape`（`base`・`k_mob`・`k_pkt`・`extraMin`・`extraMax`）、`throwAway`（`center`・`k`・`min`・`max`）、`sack`（`mean`・`sd`・`min`・`max`）、`strip`（`base`・`k_hit`・`k_car`・`defenseRecovery`）。`mobility`・`pursuit` の重みは式の定義としてコードに書く。
- 判定は `Prob` で記録（`escape`・`throwAway`・`strip`）。能力 `PRESSURE` の `ADD_LOGIT(escape)`・`ADD_LOGIT(strip)` が効く。
- 乱数の順番：読みごとの知覚ノイズ → 脱出 → 延長時間 → 投げ捨て → サックのヤード → ストリップ → リカバー。
- **待っている間に見回す（T20-05、ENGINE_VERSION 0.19.0）**：読みの順番で次の受け手の準備（`readyTime` − 先読み）を待っている間にプレッシャー（急ぐ点）が来たら、QB はその受け手と、進行順でまだ先の受け手のうち**準備ができている人**（その時点で `readyTime` − 先読み ≤ 急ぐ点）を見回す。見えた分離（知覚ノイズ × `qb.scanNoise` 1.5）から投げる基準を引いた余りがいちばん大きい人が、基準 − `qb.scanSlack`（−0.9：基準より 0.9yd 以上空いて見えること）を超えていれば、急ぐ点で**急いで投げる**（ダンプオフ。精度は TUP の急ぎの減点）。いなければ従来どおり a)〜d)。これまでは、最初の受け手が深いルート（準備2.4〜2.5秒）だと、4人ラッシュの急ぐ点（約2.5秒）までに誰も読めず、準備のできているチェックダウンを見ずにサック・投げ捨てになっていた（深いパスの EPA が −0.3〜−0.5 になる偏りの主な原因。`docs/calibration/T20-05.md`）。乱数：準備のできている受け手ごとに知覚ノイズを1回。
- **キャリブレーション（T1-24）への申し送り**：標準ロースター同士で、スマッシュ vs Cover 3 のサック率が約32%、Four Verticals vs Cover 4 が約25%（NFLの平均は約6.5%）。進行順の最初が深いルート（準備2.5秒）だと、4人ラッシュの到達（約3.0秒）の0.4秒前までに1人しか読めないため。進行順・読み時間・猶予・プレッシャー時の分岐の見直しが必要。
- **スクランブル走**：前方レーン（ラッシュの封じ込め＝`contain`の守備者数とSPYの有無）でヤードを決め、§7.6のコンタクト連鎖へ。QBは自動でスライディングする（追加ヤード0、負傷率低）。
  - **実装（T1-13）**：ヤード ~ N(`scramble.base` − SPYがいれば `spyPen` − `containK` ×（エッジのラッシャー数 − `edgeCount`、0以上）＋ `spdK` ×（QBのSPD − 70）, `scramble.sd`)、0未満は0。QBは最初のコンタクトでスライディングするので、タックル連鎖とファンブルはない。`scramble.oob` でアウトオブバウンズ。所要時間はランと同じ（§10.1）。

### 6.8 投球と捕球

#### 6.8.1 射程・球速・空中時間

```ts
const maxAir   = 35 + 0.33 * eff(qb,'THP');                 // THP70→58yd、90→64.7yd
const airYards = route.depth + rng.normal(0, 1);            // GOは 25〜40 の範囲で分離に応じて
const speed    = 17 + 0.12 * eff(qb,'THP');                 // yd/s（THP70→25.4）
const airTime  = 0.25 + airYards / speed;
```
- コーチAIは `airYards > maxAir` となるプレーを選ばない（ロングパス不能なQBのプレーブックは自然に短くなる）。
- 空中距離が `air.longThrowStart`（10yd）を超える投球は、超えた分だけ精度に `-air.longThrowPen/yd × (1 - THP/120)`（8.0/yd。T1-10c で「40yd超から 0.5/yd」を、深いパスが少しずつ難しくなる形に変更し、T1-24 で 6.0 → 8.0。経緯は `docs/calibration/T1-10c.md`・`T1-24.md`）。
- GO のように捕球の深さに範囲があるルートは、投げる時点の分離が大きいほど遠くへ投げる：分離0で範囲の最小、`air.goSepFull`（3yd）以上で最大、その間は比例。ばらつきは他のルートと同じ。空中距離は射程（`maxAir`）を超えない。

#### 6.8.2 着弾時の分離

- マン：`sepCatch = sep(tThrow + airTime)`（深いルートは速い方が離す）。
- ゾーン：`sepCatch = sepThrow - airTime * (0.9 + 0.006*(eff(d,'PRC')-50))`（ボールを見て寄る）。
- 強肩補正：INTER/DEEPで `sepCatch += 0.1 * (eff(qb,'THP') - 70) / 10`（窓が閉じる前に届く）。
- **物差しの補正（T1-10c）**：上の式で出した分離に、マン・ゾーン・`OPEN` の区別なく `sep.catchOffset`（1.7yd。T1-24b で 1.6 から変更）を足し、さらに `rng.normal(0, sep.catchSpread)`（1.4yd）のばらつきを足す（`catchSpread` が0なら乱数を使わない）。NFL Next Gen Stats の「ボールが届いた瞬間の分離」（平均およそ2〜3yd、1yd未満は約15%）に合わせるため。QBの判断（§6.6）は補正前の値で行うので、誰にいつ投げるかは変わらない。
- ゾーンで寄ってくる守備者は、そのルートの主な守備者（§6.5.5 の `defenderId`）。マンで誰も付いていない受け手（`OPEN`）には寄る人がいない。移動しながらの投球（§6.7 b）は、空中の間もスクランブル・ドリル（`sep.driftScramble`）が続く。

#### 6.8.3 ボールの質（プレースメント）

```ts
let A = eff(qb, accAttr(airYards));               // <10: SAC、10〜19: MAC、20+: DAC
if (hurried) A -= 14 * (1 - eff(qb,'TUP') / 120);
if (onRun)   A -= 10 * (1 - eff(qb,'TOR') / 120);
if (airYards > 10) A -= 8.0 * (airYards - 10) * (1 - eff(qb,'THP') / 120);  // air.longThrowStart・longThrowPen（T1-10c）
A += 0.06 * chemistry(qb, wr);                    // 連携0〜100 → 最大+6
A += abilityMods;
const q = rng.normal(0.35 + 0.012 * (A - 70), 0.30);
// q < -0.25: 捕球不能 / -0.25〜0.15: 難しい / 0.15〜0.55: 捕球可能 / 0.55以上: 完璧（YAC+）
```

#### 6.8.4 結果の判定木

```ts
function resolveCatch(q, sepCatch, wr, d, rng, flog): CatchOutcome {
  if (q < -0.25) {                                   // 大きく外れた
    const pInt = 0.06 + 0.10 * Math.max(0, 1.5 - sepCatch);
    return rng.next() < pInt ? 'INT' : 'INCOMPLETE';
  }
  if (sepCatch < 1.5) {                              // 守備者がボールに絡める距離
    const pdLogit = -0.6 + 1.1*(1.5 - sepCatch) + 0.03*(eff(d,'BSK') - eff(wr,'CTH')) - 1.2*(q - 0.35);
    if (rng.next() < sigmoid(pdLogit)) {
      const pInt = 0.14 + 0.004*(eff(d,'BSK') - 60) + 0.25*Math.max(0, 0.15 - q);
      return rng.next() < pInt ? 'INT' : 'PASS_DEFENSED';
    }
  }
  let cLogit = 1.7 + 0.035*(eff(wr,'CTH') - 70) + 2.0*(q - 0.35);
  if (sepCatch < 1.0) cLogit += -0.5 + 0.03*(eff(wr,'CIT') - 70);   // 競り合い捕球
  if (rng.next() < sigmoid(cLogit)) return 'COMPLETE';
  return q >= 0.15 ? 'DROP' : 'INCOMPLETE';
}
```
`d` は、マンなら担当守備者、ゾーンなら `resp × attention` が最大の守備者。誰もいなければ（`OPEN`）INT とパスカットはない。

**実装（T1-10）**：`packages/engine/src/resolve/pass/`（`throw.ts`・`catch.ts`・`yac.ts`、全体は `pass.ts` の `resolvePass`）
- 判定は `Prob` で記録：`passDefense`（寄与 `passDefense.separation`・`ballSkills`・`ballQuality`）、`interception`（`interception.chance`。割合の式はロジットに直す）、`catch`（`catch.receiver`・`ballQuality`・`contested`）、`tackle`（`tackle.matchup`）。能力は `THROW`（ADD_ATTR がボールの質に）、`CATCH`（`ADD_LOGIT` の `catch`・`passDefense`・`interception`）、`YAC`・`CONTACT`（`tackle`）。
- インターセプトのリターンは平均 `pass.intReturnMean`（7yd）の指数分布。地点は捕球地点（LOS＋空中距離）。
- 係数は `balance.json` の `air`・`throw`・`catch`・`pd`・`yac`・`tackle`・`pass`・`playTime`。式の重み（0.6×BTK＋0.4×STR など）はコードに書く。

### 6.9 YACとタックル連鎖

```ts
function yacChain(carrier, catchCtx, defenders, rng): YacResult {
  let yards = Math.max(0, rng.normal(0.6 * (route.yacBase + 0.6*Math.max(0, sepCatch - 2.1) + (q >= 0.55 ? 1.0 : 0)), 1.5));
  // 先頭の 0.6 は yac.baseScale（T1-10c）、sepK 0.6 は T1-10b で 0.9 から変更、基準 2.1 は yac.sepFloor（T1-10c で 0.5 から。§6.8.2 の物差しの補正に合わせる）
  const levels = buildTacklers(catchCtx, defenders);  // 第1：担当/最寄り、第2：追走LB/S、第3：最後尾
  for (const tk of levels) {
    const move = eff(carrier,'BTK') >= eff(carrier,'ELU') ? 'TRUCK' : 'JUKE';
    const offR = move === 'TRUCK' ? 0.6*eff(carrier,'BTK') + 0.4*eff(carrier,'STR')
                                  : 0.6*eff(carrier,'ELU') + 0.4*eff(carrier,'AGI');
    const defR = 0.7*eff(tk,'TAK') + 0.3*(move === 'TRUCK' ? eff(tk,'STR') : eff(tk,'AGI'));
    const tLogit = B.tackle.base /*1.1*/ + B.tackle.k /*0.045*/ * (defR - offR) + tk.rallyBonus;
    if (rng.next() < sigmoid(tLogit)) {
      yards += Math.max(0, rng.normal(0.6 + 0.03*(eff(carrier,'STR') - eff(tk,'STR')), 0.8)); // 倒れ込み（tackle.fallBase。T1-24 で 1.2 → 0.6）
      return { yards, tackler: tk, missed: count };
    }
    yards += rng.normal(4, 2);  // かわして前進
    count++;
  }
  // 全レベル突破：ブレイクアウェイ
  yards += rng.exponential(12 + 0.2*(eff(carrier,'SPD') - 70));
  return { yards, breakaway: true, missed: count };   // 残り距離を超えればTD
}
```
- サイドライン系ルートは捕球後に `P(OOB)=0.45`（2ミニッツ時は0.75）で時計停止を狙う。
- タックルの各試行は `contacts` に記録され、負傷判定（§12.3）とファンブル判定（§7.7）に使われる。
- **タックラーの3段階**（T1-10）：第1＝担当の守備者（マン）／主な守備者（ゾーン）、第2＝ラッシュしていないLB・Sのうちそのマスの責任度が最大の1人、第3＝深いゾーンの守備者（いなければ残りのDB）。同じ選手は2回出ない。「2人目が届けば +0.4」（rally）と、捕球後のコンタクトでのファンブルは、ランと共通の T1-13 で入れる。
- サイドラインに出る確率は、2ミニッツ（第2Q・第4Q以降の残り2:00以内）なら `yac.sidelineOobTwoMin`、それ以外は `yac.sidelineOob`。TD になったプレーは出ない。
- 所要秒数（§10.1）：成功は `3.5 ＋ 空中時間 ＋ 0.15×YAC`、失敗・投げ捨て・INT は4〜6秒、サックは4〜6秒（`playTime`）。スクランブルの走るヤードは §6.7（T1-13）。
- 最初の測定結果は `docs/calibration/T1-10-provisional.md`。

### 6.10 プレーアクションとスクリーン

#### 6.10.1 プレーアクション（PA）

```ts
// 守備LB・Sごとに「ランフェイクに食いつく」判定
const runSetup = ctx.memory.ownRunSuccessRate;   // この試合の自チームのラン成功率（0〜1）
const biteLogit = 0.2 + 0.04*(eff(qb,'PAC') - eff(d,'PRC')) + 2.0*(runSetup - 0.45)
                + (ctx.sit.downDist === 'SECOND_SHORT' || ctx.sit.downDist === 'FIRST_10' ? 0.3 : -0.4);
```
食いついた守備者は0.6秒前進し、その間ゾーン責任が無効（＝背後の窓が開く）。マンなら担当に対する分離 `+1.0yd`。
**「ランが出ているほどPAが効く」が仕組みから生まれる。**

**実装（T1-11）**：`packages/engine/src/resolve/pass/play-action.ts`。系統 `PLAY_ACTION` のプレーだけ、カバレッジの計算の前に判定する。
- 判定するのは、ラッシュしない LB（OLB・ILB）と S。スロット順に1人1回の乱数。
- `runSetup`：この試合の攻撃側のランの成功率。成功は「1st down で距離の40%以上、2nd で60%以上、3rd・4th は更新」。反則のプレーは除く。序盤に1〜2回のランで大きく揺れないよう、`pa.runSetupPrior`（8）回分の `pa.runSetupCenter`（0.45）を足して平均する：`(成功数 ＋ 8 × 0.45) ÷ (回数 ＋ 8)`。
- ダウン距離は §11.1 の分類（`packages/engine/src/situation/down-distance.ts`）で、`1_10`・`2_SHORT` なら `pa.goodSituation`（+0.3）、それ以外は `pa.badSituation`（−0.4）。式の `SECOND_SHORT`・`FIRST_10` は §11.1 の表記に合わせた。
- 判定 `playActionBite`（寄与 `fake`・`runSetup`・`situation`）。能力は `ROUTE_SEP` フックの `ADD_LOGIT`（`playActionBite`）。
- 「0.6秒前進し、その間ゾーン責任が無効」は、今のゾーンの計算（時間を追わない）に合わせて次のように置き換えた：食いついたゾーンの守備者は、背後のマス（中距離 I・深い D）の責任度が `pa.zoneRespLoss`（0.5）の割合だけ減る。短いマス（S）はそのまま。マンなら担当の受け手の分離に `pa.manSepBonus`（+1.0yd）。
- 測定（`docs/calibration/T1-11.md`）：matchup の PA のプレーは、食いつきを入れる前より1プレーあたり平均 +0.5yd（中立のランの出来）。ランの成功率 0.2 → 0.7 で、PA の前進はさらに +0.1〜0.6yd（食いつく人数が約2.0 → 2.9人）。

#### 6.10.2 スクリーン

- 指定レシーバー（RB/WR）にボールが渡った時点で、「ブロッカー数（OL2〜3人＋WR）vs 近傍守備者数」を比較。
- ブリッツで突っ込んだ守備者・深いゾーンの守備者は近傍から除外 → **ブリッツにはスクリーンが効く**。
- 近傍守備者がブロッカーより多いと、ほぼ獲得0〜2yd。

**実装（T1-11）**：`packages/engine/src/resolve/pass/screen.ts`（`screenBlocks`）と `pass.ts`。経緯と測定は `docs/calibration/T1-11.md`。
- **投げる時点**：進行順の最初がスクリーン分類のルートなら、QBは準備ができた時点（`max(ドロップ, readyTime)`）で必ずスクリーンへ投げる。準備の前にプレッシャー（§6.7 の「急ぐ点」）が来たら、ドロップの後であればその時点で**急いで投げる**（スクリーンを最初から組み込まれたホットルートとして扱う。精度は TUP の急ぎの減点）。ドロップの途中で来たら通常のプレッシャー処理（§6.7）。進行順の最初でないスクリーンは読まない。
- **側**：受け手の並び（`WL`・`SL`・`INLINE_L` は左、`SR`・`WR`・`INLINE_R` は右、`MD`・`BF` は中央）。
- **ブロッカー**：同じ側の他のルートランナー（中央のスクリーンにはいない）、続いてルートの `screenOl` 人の OL（`routes.json`。BUBBLE 0、SCREEN 3。左なら LT から、右なら RT から、中央は C・LG・RG の順）。
- **近くの守備者**：ラッシュしない、深いゾーンでもない守備者のうち、①その側の短いマス（左 `WL-S`・`SL-S`、右 `SR-S`・`WR-S`、中央 `SL-S`・`MD-S`・`SR-S`）に責任のある下のゾーン、②受け手か同じ側のルートランナーをマンで見ている守備者、③中央のスクリーンではスパイ。危険な順（受け手のマンが先、次にその側の責任度の合計の大きい順、同じならスロット順）に並べる。
- **ブロック**：ブロッカーを順に近くの守備者へ1対1で当てる。`screenBlock` = `screen.blockBase` ＋ `screen.blockK` ×（IMB − BSH）＋ 能力（`RUN_BLOCK` フックの `ADD_LOGIT`）。外された守備者と、ブロッカーより多い分の守備者が「フリー」。
- **捕球**：空中距離はルートの深さ（後ろ）。ボールの質は §6.8.3。誰もボールに絡めないので、パスカットとINTはない（分離は `screen.catchSep` として捕球判定に使う）。後ろへのパスを落としたときも「パス失敗」とする（実際のルールではバブルの落球はファンブルになりうるが、今は単純化）。
- **捕球後**：§6.9 のタックル連鎖。最初のタックラーはフリーの守備者（危険な順）、続いてラッシュしなかった他の守備者（下の守備者、最後に深いゾーン）。合わせて最大 `screen.maxTacklers` 人。最初の前進の平均は、フリーがいれば `screen.contactYards`、いなければ `yac.baseScale × ルートのYAC基準 ＋ screen.openGain`。

### 6.11 相性が仕組みから生まれる例（検証用の期待値）

| 攻撃コンセプト | 苦手にする守備 | 生まれる理由（エンジン内の仕組み） |
|---|---|---|
| Four Verticals | Cover 3 | 深い4本 vs 深い守備3人。D3Mの責任範囲（SL-D/SR-D）に2人入り、注意が分散 |
| Smash（Hitch＋Corner） | Cover 2 | CSのCBが同時にW-S（ヒッチ）とW-I〜D（コーナー）を見る位置になり分散。D2はコーナーまで遠い |
| Flood（Flat/Out/Go 3段） | Cover 3 | 同じ側の3深度に3人。CFとD3が分散 |
| Mesh（交差ドラッグ） | Cover 1 / Cover 0 | マン時のみ `rubBonus` が加算 |
| Slant/Hitch のクイック | Cover 0 / ブリッツ | 準備時間が短く、フリーラッシャー到達（約1.8s）より先に投げられる |
| Screen | ブリッツ全般 | 近傍守備者の減少（T1-11 の測定ではまだ出ていない。`docs/calibration/T1-11.md` §5） |
| Inside Zone / Power | Nickel・Dime（軽いボックス） | ボックス人数 < ブロッカー数で、未ブロック守備者が発生しない |
| Outside Zone | 遅いLB・Cover 2（CBがフォース） | 横の追走判定（PUR・SPD）とエッジの封じ込め |
| Draw | パスラッシュ中心の守備（3rd&long、Nickel/Dime） | DLが上方へ流れる状態でブロック勝率が上がる |
| PA Deep Shot | 単純なCover 3／ボックスを厚くした守備 | バイト判定（ランが出ているほど高い） |

> これらは**コード中に相性表として書かない**。§14.4の「相性テスト」で、各組み合わせのEPA/プレーが期待方向に出ることを検証する。

### 6.12 ゴール前の狭いフィールド（T1-14b、T1-24 で実装）

ゴールラインに近づくと、エンドラインまでの奥行きが短くなり、守備は狭い範囲を守ればよくなる。これを1つの量で表す。

```
room        = (100 − ボール位置) + 10        // スクリメージラインからエンドラインまで（yd）
compression = max(0, 1 − room / goalLine.roomFull)   // roomFull 30：レッドゾーンの奥（20yd線より内側）から効く。1yd線で 0.63
```

- **投球の上限**：空中距離は `room − goalLine.endLineMargin`（1）まで（エンドラインを越えては投げられない）。
- **パスの分離**：着弾時の分離から `goalLine.sepPen`（3.5yd）× compression を引く（守る範囲が狭い）。1yd線で約 −2.2yd、10yd線で約 −1.2yd。
- **ランのレーン**：すべてのレーンの質から `goalLine.lanePen`（2.0）× compression を引く（ボックスが詰まる）。レーンの選択は変わらず、獲得距離が減る。
- 実装は `packages/engine/src/situation/field.ts`（`fieldCompression`・`endLineAir`）、`resolve/pass/pass.ts`、`resolve/run/run.ts`。開けたフィールド（compression 0）では何も変わらない。
- 調整の目標はレッドゾーンTD率（§14.1、52〜62%）と2ポイント成功率（約45〜50%）。

---

## 7. ランプレーの解決

### 7.1 ランコンセプト（MVP 7種＋T7-06 の4種）

| コード | 名称 | 狙い穴 | スキーム | 特徴 |
|---|---|---|---|---|
| `IZ` | Inside Zone | A/B | ZONE | カットバックあり。万能 |
| `OZ` | Outside Zone | C/EDGE | ZONE | 横に流してから縦。バウンス・カットバックあり。速いLBに弱い |
| `POWER` | Power | 強側B | GAP | 逆サイドのガードがプル、FB/TEがリード。ボックスを力で押す |
| `COUNTER` | Counter | 弱側B/C | GAP | ガード＋タックルがプル。流れの速いLB（PRC低）に効く |
| `DRAW` | Draw | A | DELAY | パスに見せる。パスラッシュ中心の守備に効く |
| `TOSS` | Toss / Sweep | EDGE | REACH | スピード勝負。CB/Sのフォースとエッジ封じ込めが鍵 |
| `SNEAK` | QB Sneak | A | PUSH | 1ヤード専用 |
| `TRAP` | Trap | 強側A | GAP | 逆のガードがプルして DT をトラップ（T7-06） |
| `DUO` | Duo | 強側A/B | GAP | プルなしのダブルチームで押す（T7-06） |
| `STRETCH` | Stretch | EDGE | ZONE | 外へ大きく流すワイドゾーン（T7-06） |
| `ZONE_READ` | Zone Read（キープ） | 弱側C/EDGE | ZONE | QB が持って逆へ走る。オプションの「読み」は省略し、キープの形だけ（T7-06、運び手 QB） |

### 7.2 ボックス人数と数的優位

```ts
const blockers = 5 + inlineTEs + (fb ? 1 : 0);                       // QBはオプション時のみ
const box = frontBox(defCall.front) + (singleHigh(defCall.coverage) ? 1 : 0) + boxBlitzers;
const numbers = blockers - box;    // +なら攻撃有利、-なら未ブロック守備者が存在
```
- 割り当て：ブロッカーはDLを優先し、次にポイント・オブ・アタック（POA）に近いLBから担当。余った守備者は**未ブロック（U）**。
- ゾーンスキームでは、DLへのダブルチームから1人がLBへ「クライム」できる（OLの RBF と AWR で判定）。

### 7.3 ブロック戦

```ts
// 各ブロック対決の勝敗
const blk  = scheme === 'ZONE' ? 0.6*eff(b,'RBF') + 0.4*eff(b,'RBP')
           : scheme === 'GAP'  ? 0.7*eff(b,'RBP') + 0.3*eff(b,'RBF')
           : /*REACH*/           0.5*eff(b,'RBF') + 0.3*eff(b,'AGI') + 0.2*eff(b,'RBP');
const shed = 0.5*eff(d,'BSH') + 0.3*eff(d,'STR') + 0.2*eff(d,'PRC');
const pWin = sigmoid(B.runBlock.base /*0.35*/ + B.runBlock.k /*0.05*/ * (blk - shed) + (doubled ? 0.9 : 0));
// プル・リードブロックは IMB を使う： blk = 0.6*IMB + 0.4*RBP
```
DRAWは「守備がパスを予想している度合い（§11.4のDC推定）× DLの上方向への勢い」で、ブロック勝率に最大 `+0.6` ロジット。

**実装（T1-12）**：`packages/engine/src/resolve/run/blocking.ts`（`runBlocking`）。ヤード（レーン・RB・コンタクト）は T1-13 なので、試合のランはまだ仮の実装。
- **強い側**：インラインTEの多い側。同じ数（またはTEなし）なら右（§4.3）。
- **位置**：穴を左から −4〜+4（L-EDGE −4 … L-A −1 ｜ R-A +1 … R-EDGE +4）。OL は穴の間（LT −2.5、LG −1.5、C 0、RG +1.5、RT +2.5）、インラインTEは ±3.5（同じ側の2人目は ±4.5）。狙う地点（POA）はコンセプトの `targetGaps` の平均。
- **ブロッカー**：OL5人＋インラインTE＋ボールを持たないFB。WR はボックスのブロックに数えない（外側は第3レベル、T1-13）。
- **ボックス**：フロントの `inBox`＋シングルハイ（`SINGLE_HIGH`）か Cover 0（`ZERO`）なら SS（役割にかかわらず）＋ボックスの外からのラッシャー。ランフィットのない守備者（SS・外からのラッシャー）は、フロントで「—」の穴を強い側の外側から順に埋める（空きがなければ強い側の EDGE）。DL（DE・DT）が第1レベル、他は第2レベル。
- **割り当て**：
  1. DL を左から順に、いちばん近い空いている OL・TE に1人ずつ（同じ距離なら中央に近いブロッカー）。
  2. GAP スキーム：`pullers`（POA と反対側の G・T）がもとの担当を離れてリードブロッカーになる。もとの担当の DL は、いちばん近い空いているラインのブロッカーへ。いなければ未ブロック。
  3. ZONE スキーム：空いているラインのブロッカーが、POA に近い順に、隣（1.5以内）の DL へダブルチーム。そのあと `climb` 判定でクライム：`runBlock.climbBase` ＋ `runBlock.climbK` ×（0.5 RBF ＋ 0.5 AWR − 70）。目標は、まだ誰も向かっていない第2レベルのうち POA に最も近い守備者。成功なら1対1のブロック、失敗ならその守備者は次の手順へ残る。
  4. 残りの守備者を POA に近い順に：リードブロッカー（プルした選手、次に FB）、いなければいちばん近い空いているラインのブロッカー。それでも残れば未ブロック（U）。
- **ブロック戦**：割り当ての順に1回ずつ判定（`runBlock`：寄与 `matchup`・`doubleTeam`・`draw`）。DELAY（ドロー）は ZONE の式、リードとクライムは `0.6 IMB + 0.4 RBP`、ダブルチームは先のブロッカーの値に `runBlock.doubleTeam`。ドローの加点は `runBlock.drawMax` × `passExpectation`（0〜1、DL へのブロックだけ。値は守備コーチAIのパス予想 §11.4。試合からの受け渡しは T1-24 で接続）。**守備の読み**（T1-24）：すべてのブロックに `runBlock.expectK`（1.0）×（`passExpectation` − `runBlock.expectCenter`（0.5））を足す（寄与 `runBlock.read`）。ランを予想した守備は下がらずに詰め、パスを予想した守備は上へ流れる。予想が渡されないとき（matchup など）は足さない。PUSH（QBスニーク）はブロック戦をせず §7.8（T1-13）。
- 能力：`RUN_BLOCK` フックの `ADD_LOGIT`（`runBlock`・`climb`）。乱数はクライムの判定（ダブルチームの順）、続いてブロック戦（割り当ての順）。

### 7.4 レーンの質

各ランに3本の候補レーン：**主レーン（狙い穴）／バウンス（外へ1つ）／カットバック（逆側へ2つ）**。

```ts
L(lane) = conceptBase[concept][lane]                        // 下表（content/run_concepts.json の laneBase）
        + Σ_{lane近傍のブロック} (won ? +0.6 : -0.9) * w     // 近さで重み
        - (U が lane にフィット ? 1.2 * fitQuality(U) : 0)   // fitQuality = (PRC+PUR)/2 を0〜1に
        + (cutback && 逆側守備者の追走過多 ? 0.5 : 0)          // PURが高くPRCが低い守備は流れすぎる
```

`conceptBase`（レーンの基準値）【仮決定】：IZは設計時の値、他はPhase 1のキャリブレーションで調整する仮の値。

| コンセプト | 主 | バウンス | カットバック |
|---|---|---|---|
| IZ | 0.3 | -0.2 | 0.0 |
| OZ | 0.2 | 0.1 | 0.0 |
| POWER | 0.35 | -0.3 | -0.4 |
| COUNTER | 0.3 | -0.2 | -0.4 |
| DRAW | 0.25 | -0.3 | 0.0 |
| TOSS | 0.2 | 0.0 | -0.5 |
| SNEAK | 0.4 | -1.0 | -1.0 |
| TRAP | 0.3 | -0.3 | -0.4 |
| DUO | 0.25 | -0.3 | -0.1 |
| STRETCH | 0.1 | 0.1 | -0.1 |
| ZONE_READ | 0.15 | 0.0 | -0.3 |

**実装（T1-13）**：`packages/engine/src/resolve/run/run.ts`（`laneScores`・`resolveRun`）。
- レーンの位置：主 = POA（§7.3 の実装メモ）、バウンス = POA から外へ1、カットバック = POA から逆側へ2。
- 近さの重み：`w = max(0, 1 − 距離 / run.laneRadius（2）)`。ブロックの勝ち `run.blockWin`（+0.6）、負け `run.blockLoss`（0.9 を引く）。ダブルチームは1回と数える。
- 未ブロックの守備者は、レーンから `run.fitRadius`（1）以内なら「フィット」：`run.unblockedPen`（1.2）× `fitQuality`、`fitQuality = clamp(((PRC+PUR)/2 − run.fitCenter（40）) / run.fitScale（50）, 0, 1)`。
- カットバックの加点（`run.cutbackBonus` 0.5）：POA と逆側の第2レベルに、PUR − PRC ≥ `run.overflowGap`（10）の守備者がいるとき。
- 能力：`RUN_LANE` フックは場所だけ用意（今は使う修正子なし）。

### 7.5 RBのレーン選択とファーストコンタクトまで

```ts
const sigmaV = (100 - eff(rb,'BCV')) / 40;                  // ビジョンが高いほど正確
const chosen = argmax(lanes, l => L(l) + rng.normal(0, sigmaV));
let ybc = 1.2 + 2.0 * L(chosen) + 0.03*(eff(rb,'ACC') - 70) + rng.normal(0, 1.0);
if (penetration && ybc < -0.5) ybc = Math.max(ybc, -5);     // TFL（ロス）
```
- **ペネトレーション**：POAのブロックが敗北し、その守備者のACCが高いとき、RBがLOSに着く前に接触。

**実装（T1-13）**：
- 式の 1.2・2.0・0.03・1.0 は `run.ybcBase`・`ybcK`・`accK`・`ybcSd`。**`ybcBase` は −0.4**（下の「空いているレベル」を足した分とキャリブレーションで 1.2 から変更。`docs/calibration/T1-13.md`）。
- ペネトレーション：選んだレーンから `run.fitRadius` 以内で、ブロックに勝った DL（いちばん近い1人）について判定 `penetration` = `run.penBase` ＋ `run.penK` ×（ACC − 70）。成功ならその守備者が最初のタックラーで、ybc は `run.penMinYbc`（−5）〜0。なければ ybc の最低は `run.minYbc`（−1）。
- **空いているレベル（T1-13 で追加、設計者の確認済み）**：最初のコンタクトの前に、レーンの第1レベルに誰もいなければ `run.level2Gain`（2.5yd）、第2レベルにもいなければさらに `run.level3Gain`（6yd。T1-24 で 4 から）を足す。§7.4 のブロックの寄与は平均するとほぼ0（勝率約59%で +0.6／−0.9）なので、これがないとボックスの人数がヤードにほとんど効かないため。

### 7.6 コンタクト連鎖

§6.9と同じタックル連鎖を、第1レベル（DL/未ブロック守備者）→第2（LB/SS）→第3（S/CB）で適用。
- 同じレベルに2人目の守備者が届けば `rallyBonus = +0.4`（PURが高い守備ほど届く）。
- 第3レベル突破でブレイクアウェイ（指数分布、平均12＋SPD補正）。

**実装（T1-13）**：
- 「フリー」の守備者 = 未ブロック＋ブロックに勝った守備者。
- 第1レベル：ペネトレーションした守備者、またはレーンから `run.fitRadius` 以内のフリーの守備者（近い順）。第2レベル：フリーの第2レベルの守備者（近い順）と、Cover 4 のボックス外のセーフティ（§3.5 の「遅れて入るランフィッター」）。第3レベル：深いゾーンのセーフティ、いなければボックス外の S、次に CB。誰もいないレベルは飛ばす。
- rally：同じレベルにもう1人、レーンから `run.rallyRadius`（1.5）以内のフリーの守備者がいれば判定 `rally` = `run.rallyBase` ＋ `run.rallyK` ×（PUR − 70）。届けばタックルに `tackle.rally`（+0.4）、ファンブルに `fumble.gang`（+0.3）。
- タックル・倒れ込み・かわした後の前進・ブレイクアウェイの式は §6.9 と同じ（`tackle.*`）。
- アウトオブバウンズ（設計書にないので追加）：|レーンの位置| ≥ `run.outsideLane`（3）なら `run.oobOutside`（25%）、それ以外は `run.oobInside`（3%）。
- 能力：`CONTACT` フック（`tackle`・`rally`・`penetration` の `ADD_LOGIT`）。

### 7.7 ファンブル

各キャリー・各捕球後のコンタクトごとに：
```ts
const fLogit = -4.8 - 0.05*(eff(carrier,'CAR') - 70) + 0.03*(eff(tackler,'HIT') - 70) + (gangTackle ? 0.3 : 0);
// 平均約0.8%。リカバー：守備50%（サック時55%）。リターンは小さく、5%で守備TD
```

**実装（T1-13）**：`packages/engine/src/resolve/run/fumble.ts`（`fumbleCheck`）。ランのコンタクトごと、と**パスの捕球後（§6.9 の YAC）のコンタクトごと**に判定（`fumble`：寄与 `carry`・`hit`・`gang`）。`fumble.base` はキャリブレーションで −4.8 → **−5.0**（1キャリーあたり約0.8%）。リカバーは守備 `fumble.defenseRecovery`（50%）、守備のリターンは平均 `fumble.returnMean`（2yd）の指数分布、`fumble.returnTd`（5%）で守備TD。攻撃側がリカバーしたら、その地点でプレー終了（記録はラン／パス成功のまま）。能力：`FUMBLE` フックの `ADD_LOGIT(fumble)`。

### 7.8 QBスニーク

`push = (OLの平均RBP＋QBのSTR)` vs `(DLの平均STR＋BSH)`。1ヤード成功率の目標は約80%。

**実装（T1-13）**：`sneak` = `sneak.base`（1.39 = 約80%）＋ `sneak.k`（0.04）×（OLのRBPの平均＋QBのSTR −（DLのSTRの平均＋BSHの平均））。成功なら 1 ＋ Exp(`sneak.extraMean` 0.7) yd、失敗は0yd。ブロック戦・コンタクト・ファンブルはない。

---

## 8. 特殊チーム

### 8.1 キックオフ

```ts
// コーチAIが選ぶ：DEEP（タッチバック狙い→相手35）／LANDING（リターンさせる）
const kick = coach.kickoffStrategy(gs);                    // 通常 LANDING 75% / DEEP 25%（K能力で変動）
if (kick === 'LANDING') {
  if (rng.next() < shortChance(K)) return spot(40);        // ランディングゾーン手前 → 40yd地点。KAC低いほど高い（約1〜4%）
  const catchSpot = clamp(rng.normal(5, 4), 0, 20);        // 自陣0〜20で捕球
  const ret = returnYards(returner, coverUnit, rng);       // μ = 22 + 0.12*(RET - COV)、σ=7
  return spot(catchSpot + ret);                            // 平均スタートは約28〜30yd
}
// DEEP：KPWで到達判定。エンドゾーン到達ならタッチバック35、届かなければLANDINGと同様
```
- `RET = 0.4*SPD + 0.3*ELU + 0.3*BCV`（リターナー）、`COV` = カバーユニット（控えのLB/S/CB/WR上位10人）の `0.5*TAK + 0.3*SPD + 0.2*PUR` 平均。
- ブレイクアウェイ 3%（追加 Exp(25)）、リターンTD 約0.4%。

**実装（T1-14）**：`packages/engine/src/resolve/kick/kick.ts`（`resolveKickoff`）。「深く蹴るか」は T1-19 まで仮のコーチが 25% で選ぶ（K の能力による変動は T1-19）。
- リターナーはデプスチャートの `KR`（パントは `PR`）の1番手。COV は LB・S・CB・WR のうち、控え（どのスロットでも1番手でない選手）を先に、カバー能力の高い順に10人の平均（`coverRating`）。
- ランディングゾーン手前：`clamp(kickoff.shortBase − shortK × (KAC − 70), shortMin, shortMax)`（2.5%、1〜4%）→ `rules.kickoff.shortSpot`。判定 `kickoffShort`。
- 深いキック：届く確率のロジット `kickoff.deepBase` ＋ `deepK` ×（KPW − 70）（約80%）→ タッチバック（`rules.kickoff.touchbackSpot`）。判定 `kickoffDeep`。届かなければランディングと同じ。
- 式の 22・0.12・7・5・4・3%・Exp(25) は `kickoff.returnMean`・`returnK`・`returnSd`・`catchMean`・`catchSd`・`breakaway`・`breakawayMean`。所要時間は `playTime.kickReturn`（6〜10秒、§10.1）。
- **セーフティの後のフリーキック**（§8 に記述がないので追加）：自陣 `rules.safetyFreeKickSpot`（20）からのパントとして解決（ブロック・ピンなし、フェアキャッチ・ダウン・リターンあり）。

### 8.2 パント

```ts
const gross = rng.normal(47 + 0.15*(eff(P,'KPW') - 70), 4.5);   // 47 は T1-14 で 45 から変更
const hang  = 4.3 + 0.012*(eff(P,'KPW') - 70) + rng.normal(0, 0.3);
if (gs.ballOn >= 55) {                                       // 相手陣：ピン（コフィンコーナー）狙い
  const target = (100 - gs.ballOn) - 8;
  const landing = target + rng.normal(0, 5 - 0.03*(eff(P,'KAC') - 70));
  // エンドゾーン到達 → タッチバック20
}
const pFair = 0.35 + 0.08*(hang - 4.3) + (pinned ? 0.3 : 0);
// リターン：μ = 9 + 0.1*(RET - COV) - 2*(hang - 4.3)、σ=5、ブレイクアウェイ2%、マフ1%、ブロック0.3%
```
目標：ネット平均 約41〜43yd。

**実装（T1-14）**：`resolvePunt`。係数は `balance.json` の `punt.*`（上の式の数字すべて）。
- ブロック（`punt.block` 0.3%）：受ける側が、蹴った地点から `punt.blockBack`（8yd）手前で攻撃権。結果の種類 `PUNT_BLOCKED`。
- ピン：ボールが自陣から数えて `punt.pinFrom`（55）以上のとき。通常のパントでもエンドゾーンに届けばタッチバック。
- 落下の後：マフ（1%、蹴った側が落下地点で確保）→ フェアキャッチ（判定 `puntFairCatch`）→ **ダウン・アウトオブバウンズ**（`punt.noReturn` 40%。T1-14 で追加）→ リターン。所要時間は `playTime.punt`（8〜11秒）。
- **T1-14 の変更**（`docs/calibration/T1-14.md`）：飛距離の基準 `punt.grossBase` 45 → 47（今の NFL の平均グロス約47yd）。リターンされないパント（ダウン・アウトオブバウンズ）の割合 `punt.noReturn` を追加。これがないとネットが約37yd にとどまった。

### 8.3 フィールドゴール／PAT

```ts
const D = (100 - gs.ballOn) + 17;                            // キック距離
const range = 40 + 0.25 * eff(K,'KPW');                      // KPW70→57.5yd、99→64.75yd
const slope = 0.123 * (1 - 0.006*(eff(K,'KPW') - 70));        // 基準 70（T1-14 で 75 から変更、fg.center）
let logit = 3.9 - slope*(D - 25) + 0.05*(eff(K,'KAC') - 70);
if (D > range) logit -= 0.5 * (D - range);                   // 射程外は急減
if (clutchSituation(gs)) logit -= 0.4 * (1 - eff(K,'CMP')/100);   // 重圧の場面は §5.2 の定義（isClutch）
// ブロック 1%
```
平均的なキッカー（KAC70・KPW70）：25yd 98%、35yd 93%、45yd 81%、52yd 64%、PAT（32yd）約95%（ブロック前の値）。

**実装（T1-14）**：`resolveFieldGoal`・`resolvePatKick`。係数は `fg.*`（`base`・`slope`・`rangeBase`・`rangeK`・`slopeKpwK`・`center`・`kacK`・`outOfRangeK`・`clutchPen`・`block`）。判定 `fieldGoal`（寄与 `distance`・`accuracy`・`range`・`clutch`）。距離は `(100 − ボールの位置) + rules.fieldGoal.snapDepth（7） + 10`。PAT は `rules.pat.kickSpot`（15）から32yd。ブロックは失敗として扱う。所要時間は `playTime.fieldGoal`（4〜5秒）。
- **T1-14 の変更**：能力の基準 `fg.center` を 75 → 70 にした。標準ロースター（全能力70）を「平均的なキッカー」にそろえ、他の式と同じ基準にするため。これで FG 成功率 80.0% → 83.4%（目標 82〜88%）。表の値も式に合わせて直した（52yd は、もとの表の68%と式の64%がずれていた）。


### 8.4 2ポイントコンバージョン

2ヤード地点からの通常プレー（ゴールライン用のプレー群）。目標成功率 約45〜50%。
選択はコーチAIの2ポイント表（§11.5）に従う。

**実装（T1-14）**：2yd 地点の「4th & 2」として、本物のラン・パスの解決（§6・§7）で決める。タッチダウンなら成功、ターンオーバーは失敗（守備のリターンによる2点はまだない）。プレーは仮のコーチが、`aiTags` に `goalLine`・`shortYardage` の付いたプレー（スニークを除く）と系統 `QUICK` のパスから、ランとパスを半々で選ぶ。
- **申し送り**：成功率は約66%で目標より高い。エンジンに「ゴール前ではフィールドが狭い」扱い（空中距離の上限、守備の密度、深いルートの扱い）がないため。別のタスク（`09` の T1-14b）で扱う。

### 8.5 オンサイドキック

宣言時、成功率は 通常約10%（不意打ちは不可能な設定：宣言すると相手も備える）。コーチAIは「第4Q、2ポゼッション以内で負けている、残り時間が少ない」場合のみ選択。

**実装（T1-14）**：`resolveOnside`。ロジット `onside.base`（−2.2、約10%）＋ `onside.k` ×（KAC − 70）。判定 `onside`。成功ならキックオフ地点の10yd 先で蹴った側が確保、失敗なら受ける側がそこから攻撃。能力は `KICK`（K・P、`ADD_LOGIT` の `fieldGoal`・`kickoffShort`・`kickoffDeep`・`onside`・`puntFairCatch`）と `RETURN`（リターナー、`ADD_ATTR`）のフック。

---

## 9. 反則

### 9.1 対象（MVP 8種）

| 反則 | 種別 | 罰則 | 主な発生要因 |
|---|---|---|---|
| False Start | 攻撃・プレスナップ | 5yd | OL/TEのDSC、アウェイの観客 |
| Offside / Encroachment | 守備・プレスナップ | 5yd | DLのDSC、相手のハードカウント |
| Delay of Game | 攻撃・プレスナップ | 5yd | テンポ、HCの試合管理能力 |
| Offensive Holding | 攻撃・ライブ | 10yd | **ブロックで大きく負けた時**に急増 |
| Defensive Holding | 守備・ライブ | 5yd＋自動1st | マンで大きく負けたDB |
| Defensive Pass Interference | 守備・ライブ | 反則地点＋自動1st | 深いパスで後ろから追う守備者 |
| Offensive Pass Interference | 攻撃・ライブ | 10yd | 競り合い時の受け手 |
| Roughing the Passer | 守備・ライブ | 15yd＋自動1st | 投球直後のヒット |

### 9.2 発生確率

```ts
// 例：オフェンシブ・ホールディング
const lostBadly = (rushWinTime < 1.5) || (runBlockLost && atPOA);
const base = lostBadly ? 0.18 : 0.004;
const p = base * Math.exp(-0.03 * (eff(ol,'DSC') - 70)) * settings.penaltyRate;
```
目標：受諾された反則 チームあたり1試合 約5〜6回。

**実装（T1-15）**：`packages/engine/src/resolve/penalty/penalty.ts`。経緯は `docs/calibration/T1-15.md`。
- **目標の考え方（設計者の確認済み）**：MVP の8種だけだと NFL ではチームあたり約4回。8種の発生率をそろって約1.4倍にして5〜6回に合わせ、種類ごとの比率は NFL に合わせる。
- **式の形**：上の「基準 × exp(−0.03 ×（DSC − 70））× 設定」を、ロジットの足し算（`Prob`）に置き換えた：`logit(基準) − penalty.disciplineK ×（DSC − 70）＋ 追加の寄与 ＋ ln(設定の倍率)`。確率が小さいのでほぼ同じ値。判定は選手ごと（誰の反則か記録する）。設定の倍率は試合の設定 `options.penaltyRate`（既定1、0で反則なし）。
- **プレスナップ**（ラン・パスの前。起きたらプレーなし、0秒）：フォルススタート（OL・インラインTE、スロット順。アウェイの攻撃なら `penalty.crowd`、中立地は除く）→ オフサイド（DL。ハードカウント `penalty.hardCountK` ×（QBのAWR − 70））→ ディレイ・オブ・ゲーム（チーム）。最初の1つで終わる。
- **プレー中**（プレーの後に判定。プレーの所要時間を使う）：
  - オフェンシブ・ホールディング：パスはブロックされたラッシャーごとに、勝利時間 < `penalty.lostBadlyTime`（1.5秒）なら `holdingLostBadly`、それ以外は `holdingBase`。ランはブロックごとに、POA から1以内で負けたブロックなら `holdingLostBadly`。
  - ディフェンシブ・ホールディング：マンの守備者のうち、リリースに負けたか、準備時点の分離が `penalty.holdSep`（2.5yd）以上の人。
  - DPI：深いルート（DEEP）への投球で、着弾時の分離が 0〜`penalty.dpiSepMax`（1.5yd）、担当の守備者がいるとき。反則地点（投げた地点＋空中距離、エンドゾーン内なら1yd 地点）＋自動ファーストダウン。
  - OPI：競り合いの捕球（分離が `catch.contestSep` 未満）の受け手。
  - ラフィング・ザ・パサー：QB がつぶされながら投げた（HIT_THROW）か、急いで投げたとき。最初に届いたラッシャー。
  - キック・スクリーンのブロック・2ポイントでは判定しない。
- 罰則のヤードは `rules.json` の `penalties`（フォルススタート・オフサイド・ディレイ 5、ホールディング（攻撃）10、ホールディング（守備）5＋自動1st、OPI 10、ラフィング 15＋自動1st）。
- **T1-15 の変更**：`penalty.holdingLostBadly` 0.18 → **0.04**、`holdingBase` 0.004 → **0.0025**。ランでは POA 付近のブロックの約4割が負けるので、0.18 だとホールディングがチームあたり約4.7回になった。
- 能力：`PENALTY` フックの `ADD_LOGIT`（判定名 `falseStart`・`offside`・`delayOfGame`・`offensiveHolding`・`defensiveHolding`・`passInterference`・`offensivePassInterference`・`roughingThePasser`）。

### 9.3 受諾判断

コーチAIは「反則を受諾した場合の状態」と「プレー結果を採用した場合の状態」を簡易期待得点（§11.6）で比較し、有利な方を選ぶ。ゴール前の罰則は「ゴールまでの半分」ルール。

**実装（T1-15）**：`enforce`。両方の候補を `advanceState` で進め、「点差＋期待得点」（`stateValue`、`packages/engine/src/situation/ep.ts`）を、反則されたチームの視点で比べる。攻撃権を持つチームは +EP、持たないチームは −EP、PAT 前は `ep.patValue`（0.95）、キックオフ前は受ける側の自陣 `ep.kickoffStart`（25）の EP の逆。両チームが反則したら**オフセット**（ダウンのやり直し、結果の種類 `PENALTY_OFFSETTING`）。同じチームが2つ以上なら、相手にとって最も有利な1つ。コーチの `discipline`（§11.7）と HC の試合管理（ディレイ）は T1-17〜19。
- **申し送り（T1-25 で解決）**：近似式の EP は「4th down ＝ パントになる」を評価しないので、3rd down でロスした後の攻撃のホールディングでも、守備は受諾を選ぶことがあった。実測の表（§11.6）は 4th down の価値を含むので、辞退してパントさせる判断ができる。

---

## 10. 時計管理

### 10.1 プレー所要時間（スナップ〜笛）

| 結果 | 秒 |
|---|---|
| ラン | 4〜6 ＋ 0.1×獲得ヤード（`playTime.run`・`runK`。T1-13） |
| パス成功 | 3.5 ＋ 空中時間 ＋ 0.15×YAC |
| パス失敗 | 4〜6 |
| サック | 4〜6 |
| パント | 8〜11（`playTime.punt`） |
| キックオフ（リターン） | 6〜10（タッチバック 0）（`playTime.kickReturn`、オンサイドは `playTime.onside` 2秒） |
| FG/PAT | 4〜5（`playTime.fieldGoal`。PATは時計を使わない） |

### 10.2 次のスナップまで（時計が動いている場合）

| テンポ | 経過秒 |
|---|---|
| `HURRY`（2ミニッツ） | 12〜16 |
| `NORMAL` | 28〜36 |
| `MILK`（逃げ切り） | 37〜40 |

アウトオブバウンズ（第2Q残り2:00以前・第4Q残り5:00以前）：時計は準備完了で再開 → `経過 = テンポ値 - 8秒`。

### 10.3 実装（`packages/engine/src/state/clock.ts`）

- `beforeSnap(状態, テンポ, ルール, rng)`：時計が動いていればテンポの秒数（`balance.clock`）を減らす。`RESTART_ON_READY` なら `oobRestartDiscount` 秒少なく、止まっていれば0秒。ここで時間切れならプレーなしでピリオド終了。
- `afterPlay(状態, 結果, ルール, rng)`：`advanceState`（§5.6 の1〜11）→ プレーの所要秒数（`PlayOutcome.seconds`）を減らす → 時計の状態を決める → 2ミニッツ・ウォーニング → 延長の判定 → ピリオド終了。
- 時計が止まる：パス失敗・スパイク（`incomplete`）、得点、攻守交代、キック、反則、タイムアウト。アウトオブバウンズ（`outOfBounds`）は `rules.outOfBoundsFullStop` の時間帯だけ止まり、それ以外は `RESTART_ON_READY`。
- PATと時間なしの1プレーは時間を使わない。
- `callTimeout(状態, チーム)`：時計を止めて回数を1減らす（いつ使うかは §11.5、T1-19）。
- 延長のコイントスは試合の乱数（`coinToss(rng)`）。

### 10.4 目標

1試合あたりスクリメージプレー 約124〜132（チームあたり約62〜66）。

---

## 11. コーチAI（プレーコール）

GM（プレイヤー）は方針・プレーブック・起用を決め、試合中のコールはコーチが行う。コーチ能力が「選択の質」に効く。

### 11.1 状況分類

| 軸 | バケット |
|---|---|
| ダウン距離 | `1_10`, `1_LONG`, `2_SHORT(1-3)`, `2_MED(4-6)`, `2_LONG(7+)`, `3_SHORT(1-2)`, `3_MED(3-6)`, `3_LONG(7-12)`, `3_XLONG(13+)`, `4_X` |
| フィールド | `BACKED_UP(自陣1-10)`, `OWN(11-40)`, `MID(41-60)`, `FRINGE(敵陣39-21)`, `RED(20-6)`, `GOAL(5-1)` |
| 時間・点差 | `NORMAL`, `TWO_MIN`（前後半残り2:00以内で、追う／同点）, `FOUR_MIN`（第4Q残り5:00以内でリード）, `DESPERATION`（第4Q残り3:00以内で2ポゼッション差以上の負け） |

- ダウン距離の分類は T1-11 で先に作成（`packages/engine/src/situation/down-distance.ts`、PA の判定で使う）。1st down で10yd以下（ゴール前・反則の後）は `1_10`。フィールドと時間・点差は T1-17（`classify.ts`）。延長は第4Qとして扱う。`DESPERATION` の「2ポゼッション差以上」は9点差以上。

### 11.2 攻撃のプレー選択

```ts
function callOffense(gs, sit, team, opp, plan, memory, coach, rng): OffCall {
  const cands = team.playbook.filter(p => legal(p, gs) && personnelAvailable(p) && withinRange(p, qb));
  const w = cands.map(p => {
    let x = p.baseWeight;                                  // プレーブック上の重み（GMが1〜5で設定）
    x *= SITUATION_FIT[p.family][sit.downDist] * FIELD_FIT[p.family][sit.field] * TIME_FIT[p.family][sit.time];
    x *= planBias(p, plan);                                // ラン/パス比、深いパス頻度、注目選手
    x *= Math.exp(B.ai.k_match * estMatchup(p, team, opp, coach));   // 推定マッチアップ（コーチの分析力でノイズ）
    x *= Math.exp(coach.adaptability * shrunkEPA(memory.own[p.family]));  // この試合で効いた系統を増やす
    x *= repeatPenalty(p, memory.recentCalls);             // 直近3プレーの同系統 ×0.6/回
    return x;
  });
  const temperature = 1.3 - 0.008 * coach.offPlaycalling;  // 能力が高いほど良い手を選ぶ
  return weightedSample(cands, w.map(x => Math.pow(x, 1/temperature)), rng);
}
```

`SITUATION_FIT`（抜粋・初期値）：

| 系統 | 1_10 | 2_SHORT | 2_LONG | 3_SHORT | 3_MED | 3_LONG | 3_XLONG |
|---|---|---|---|---|---|---|---|
| RUN_INSIDE | 1.0 | 1.4 | 0.6 | 1.5 | 0.5 | 0.2 | 0.25（ドロー的に） |
| RUN_OUTSIDE | 1.0 | 1.0 | 0.6 | 0.8 | 0.4 | 0.2 | 0.2 |
| QUICK | 0.8 | 0.9 | 1.0 | 1.0 | 1.4 | 0.8 | 0.5 |
| INTERMEDIATE | 1.0 | 0.9 | 1.3 | 0.6 | 1.2 | 1.4 | 1.0 |
| DEEP_SHOT | 0.9 | 1.4 | 0.8 | 0.4 | 0.6 | 1.0 | 1.2 |
| SCREEN | 0.7 | 0.5 | 1.3 | 0.2 | 0.6 | 1.0 | 1.4 |
| PLAY_ACTION | 1.3 | 1.5 | 0.5 | 0.6 | 0.3 | 0.2 | 0.1 |
| DRAW | 0.5 | 0.5 | 1.1 | 0.3 | 0.6 | 0.9 | 1.3 |

**実装（T1-17）**：`packages/engine/src/coach/offense.ts`（`callOffense`・`playWeights`・`offenseCandidates`）、状況分類は `packages/engine/src/situation/classify.ts`。経緯は `docs/calibration/T1-17.md`。係数と表は `balance.ai`。
- **候補**：プレーブック（T3-07 から GM の設定：`TeamSnapshot.playbook`。OFF のプレーは候補から外し、重み1〜5は `baseWeight` の代わりに使う。設定のないプレーは ON・`baseWeight`。全部 OFF になる状況では全プレーに戻す。`packages/engine/src/team/playbook.ts`）から、Goal Line は敵陣5yd 以内か残り1yd 以下のときだけ、QBスニークは残り1yd 以下のときだけ、全スロットにデプスチャートの選手がいる、パスは最も深いルートが QB の射程（§6.8.1）以内。
- **表**：上の `SITUATION_FIT` に、表にない `1_LONG`・`2_MED` の列を追加した。4th down は、同じ距離の 3rd down の列を使う。`FIELD_FIT`（自陣深く・自陣・中盤・敵陣・レッドゾーン・ゴール前）と `TIME_FIT`（通常・2ミニッツ・4ミニッツ・負けていて残りわずか）は T1-17 で決めた初期値（`balance.ai.fieldFit`・`timeFit`）。**表の値は `ai.fitPower`（1.8）乗する**（§11.2 の表のままだと状況による差が小さく、3rd & 12 でもパスが約65%にとどまったため）。
- **プランの偏り**（`planBias`）：ラン/パスのスライダー（既定50）は、候補の基準の重みの合計で正規化して「ラン：パス ＝（100 − 値）：値」にしてから状況の表を掛ける。全パスに `ai.passBias`（0.7）を掛けて、既定のプランでリーグ平均の配分になるよう較正。ディープショットの頻度（`ai.deepBias`）、注目選手（最初の読みが注目選手なら `ai.featuredBonus`）。
- **推定マッチアップ**：相手のこの試合の守備コール（カバレッジごとの回数とブリッツ。`ai.tendencyPrior` 回ずつの仮の回数で均等へ引き寄せる）と、プレーの `vs…`・`badVs…`・`vsBlitz` のタグから点数を出し、`ai.matchScale` 倍＋ノイズ（標準偏差 `ai.matchNoise` ×（1 − offPlaycalling/100））。重み × exp(`ai.k_match` × 推定)。
- **この試合で効いた系統**（§11.4）：系統ごとの EPA（§11.6 の点差＋期待得点の差）を記録し、`shrunkEPA = 合計 /（回数 ＋ ai.epaPrior）`。重み × exp(`ai.adaptK` × adaptability/100 × shrunkEPA)。
- 直近3回の同じ系統：× `ai.repeatPenalty`（0.6）の回数乗。温度 `ai.tempBase` − `ai.tempK` × offPlaycalling（50 → 0.9）。
- **コーチとプラン**：`TeamSnapshot.coach`（offPlaycalling・defPlaycalling・adaptability・gameManagement・discipline、既定50）と `TeamSnapshot.plan`（攻撃のゲームプラン：ラン/パス比・ディープの頻度・攻撃性・注目選手・QBの裁量、`02` §9.4。既定は標準）。攻撃性は QB の投げる基準（§6.6 の −1〜+1）、QBの裁量はオーディブル（§5.5。低＝しない、高＝ボックスの差が1人少なくても変える）へ。
- 4th down・キック・ニール・スパイク・テンポの判断は T1-19 まで仮。守備のコールは T1-18 からコーチAI（§11.3）。

### 11.3 守備のコール

```ts
function callDefense(gs, sit, visible /*人員・フォーメーション*/, plan, memory, coach, rng): DefCall {
  const front = chooseFront(visible.personnel, plan, sit);         // 11→Nickel、10→Dime、21/12→Base、GOAL→GL
  const pPass = memory.estimatePassProb(sit, visible);             // この試合の相手傾向（ベータ事前分布で縮約）
  const coverW = COVERAGE_FIT[sit.downDist] × planPref(plan) × (pPass < 0.4 ? singleHighBoost : 1);
  const blitz  = rng.next() < plan.blitzRate * BLITZ_SIT[sit.downDist] * coach.aggression;
  const call   = sampleCall(front, coverW, blitz, rng);
  call.disguise = rng.next() < 0.15 + 0.004 * coach.defPlaycalling; // 偽装：プレスナップの見た目を別カバレッジに
  return call;
}
```

**実装（T1-18）**：`packages/engine/src/coach/defense.ts`（`callDefense`・`chooseFront`・`estimatePassProb`）。経緯は `docs/calibration/T1-18.md`。係数と表は `balance.ai`。
**T3-07**：守備も同じく、フロントのコールのうちプレーブックで ON のものだけを候補にし（全部 OFF なら全コール）、重みは設定の1〜5（なければ `baseWeight`）。プレーブックがないチームは T3-07 の前と同じ結果（黄金テストは変わらない）。
- 守備に見えるのは、攻撃の人員とフォーメーション（攻撃が先にコールする）。
- **フロント**：11 → Nickel、10・00 → Dime、21・12 → プランの基本フロント（`TeamSnapshot.defensePlan.baseFront`、既定 4-3）。22・13 は、敵陣5yd 以内か残り1yd 以下なら Goal Line、それ以外は基本フロント。
- **代わりのフロント（T7-06、`pickAlternateFront`）**：上で決まったフロントを `alternateOf` に持つフロント（ID 順）ごとに、`balance.ai.altFrontShare[ID]` の確率で替える（確率が0より大きいものだけ乱数を1回引く）。プレーブックでそのフロントのコールが全部 OFF なら替えない。
- **カバレッジ**：そのフロントの守備コールのうち、ブリッツの有無が決めたとおりのもの（なければフロントの全コール）を、`baseWeight` × `COVERAGE_FIT[カバレッジ][ダウン距離]`（`balance.ai.coverageFit`、T1-18 で作成）× プランの傾き（`coverageLean` のマン／ゾーン、`shellLean` のシングルハイ／ツーハイに `ai.leanBoost`）×（予想パス率 < `ai.singleHighBelow` ならシングルハイ・Cover 0 に `ai.singleHighBoost`）の重みで選ぶ。4th down は同じ距離の 3rd down の列。
- **ブリッツ**：`plan.blitzRate`（既定 0.22）× `BLITZ_SIT[ダウン距離]`（`balance.ai.blitzSit`、T1-18 で作成）の確率。式の `coach.aggression` は、コーチの能力にないので使わない（攻撃性はプランのブリッツ頻度で表す）。
- **偽装**：上の式どおり `ai.disguiseBase` ＋ `ai.disguiseK` × defPlaycalling（50 なら35%）。プレスナップの識別の減点（§5.5）にも DC の defPlaycalling を使う。
- 守備のゲームプランは `TeamSnapshot.defensePlan`（ブリッツ頻度・カバレッジの傾向・シェル・基本フロント、`02` §9.4 の一部）。
- **CB シャドーと QB スパイ（T3-08a）**：`defensePlan.cbShadow`（相手の選手ID）・`qbSpy`（自軍の選手ID）。コーチのコールのあと、スナップの時点で `applyDefensePlan`（`packages/engine/src/coach/plan-adjust.ts`）がコールの割り当てを書き換える。どちらも**下がマンのカバレッジ（C0・C1・C2M）だけ**（§6.5.2：スパイを足せるのはマンのときだけ。ゾーンではそのまま）。
  - シャドー：その選手がこのプレーでルートを走るなら、CB1（MAN のとき）の `manTarget.receiver` をその選手のスロットにする。§6.4 の対応付けは、特定の受け手を持つ守備者を最初に組み、残りは今までどおり（例：Z をシャドーすると、CB2 が左の X を見る）。「相手の WR1」が誰かは UI（core の OVR）が決めて渡す（エンジンは OVR を持たない）。
  - スパイ：その選手がこのフロントで出ていて、役割が MAN かロバーなら `SPY` にする（ラッシュやゾーンの選手は変えない）。MAN だった受け手は、§6.4 の残りの対応付け（あまった守備者）に回るか、誰も見ない。スパイの効果は今までどおり（§6.7 のスクランブルの減点、§6.10.2 の中央のスクリーン）。
  - 標準ロスター400試合での目安：スパイ（MLB）で相手の得点 21.0 → 22.5（マンの1人が抜けるため。スクランブルの多い QB 相手でないと損）、シャドーは同じ能力の WR どうしではほぼ差なし（21.0 → 21.1）。AI の球団は使わない（KPI は変わらない）。
- 2ポイントの守備も `callDefense` で選ぶ。

### 11.4 試合中の学習（傾向の読み合い）

- **守備側**：相手の「状況×人員×フォーメーション」ごとのラン/パス回数と、ターゲット分布を記録。`pPass` 推定に使い、ボックス人数・カバレッジ選択を傾ける。
  - **実装（T1-18）**：「ダウン距離の区分（4th は 3rd の同じ距離）× 人員」ごとのラン・パスの回数（フォーメーションとターゲット分布はまだ記録しない）。`pPass =（パス ＋ n × リーグの率）/（回数 ＋ n）`、`n = ai.passPriorN ×（1.5 − adaptability/100）`、リーグの率は `ai.passPrior`。ノイズの標準偏差は `ai.pPassNoise` ×（1 − defPlaycalling/100）。ハーフタイムの再評価はまだしない。
- **攻撃側**：自チームのプレー系統ごとのEPAを記録（`shrunkEPA` は試行回数で縮約）。効いている系統を増やすが、`repeatPenalty` と守備の学習があるので**同じ手は効かなくなっていく**。
- コーチの `adaptability` が学習の強さ、`defPlaycalling` が傾向推定の精度を決める。
- ハーフタイムに双方が一度だけ大きく再評価（`memory` の重み付けを更新）。

### 11.5 状況判断表

#### 4thダウン判断（T1-25 で期待得点による判断に変更）

GO・パント・FG それぞれの結果をルールどおりに進めた状態の価値（§11.6 の `stateValue`、実測のEP表）の期待値を比べ、最も大きいものを選ぶ。

```
GO   = p × V(マーカーちょうどで更新) + (1 − p) × V(ダウン更新失敗＝攻守交代)    p = 3rd/4th down の更新率（EP表の conversion、ヤード別）
FG   = q × V(成功) + (1 − q) × V(失敗)                                       q = fieldGoalChance（§8.3）
PUNT = V(パントの平均的な落ち着き先)                                           EP表の puntEnd（ボール位置別）
GO には攻撃性ごとの偏り ai.goBias（慎重 −1.8／標準 −1.2／強気 −0.6、EPの点）、第4Qのリード時は ai.leadingGoBias（−0.5）を足す
```

- 標準の偏り（−1.2）は、実際のコーチが期待値の計算より保守的であることを表す。4th down で GO を選ぶ割合が NFL 並み（約18%、チームあたり1試合約1.3回）になるように合わせた（`docs/calibration/T1-25.md`）。
- 第4Q：負けていて残り時間で必要ポゼッション数が足りないなら強制的にGO（3点差以内でFGの見込みが十分ならFG）。
- コーチの `gameManagement` が低いと、GO の判断をランダムに蹴る側へ変える（10〜25%）。
- T1-19 の表（ボール位置×距離）は廃止した。EP表がないとき（テストなど）は近似式と `ep.conversion`・`ep.puntNet` で同じ計算をする。

#### 2ポイント判断（第4Q、TD直後の点差 → 試行）

| TD後の点差（自チーム視点） | 判断 |
|---|---|
| -2, -5, -10, -13 | 2ポイント |
| +1, +5, +12 | 2ポイント |
| その他 | PAT |
（第4Q以外は基本PAT。攻撃性「強気」ではゴール前の2ポイント成功率推定が50%超なら試行）

#### 時計戦術

- **2ミニッツ**：`HURRY`、サイドライン系ルートの重み×1.6、ラン×0.3、時計が動いていてタイムアウトがない残り0:40以下はスパイク、残り8秒以下でFG圏ならFG、圏外なら敵陣45以内でヘイルメリー。
- **4ミニッツ**：`MILK`、ラン×1.6、サイドライン系×0.5。相手のタイムアウト数と残り時間で**ニーリング可能**ならニール。
- **タイムアウト（守備側）**：負けている、または同点で相手が時計を流している第4Q残り2:30以内に使う。

**実装（T1-19）**：`packages/engine/src/coach/management.ts`（`chooseTempo`・`callKind`・`fourthDownCall`・`twoPointGo`・`canKneelOut`・`kickoffStrategy`・`timeoutCall`）。経緯は `docs/calibration/T1-19.md`。表と係数は `balance.ai`。これで仮の実装（`placeholder.ts`）はすべて置き換わった（残った kneel・spike の結果と `Resolved` の型は `match/resolved.ts`）。
- **4th down**（T1-25 で期待得点の比較に変更）：`fourthDownValues` が GO・PUNT・FIELD_GOAL の期待値を、`fourthDownCall` がその比較と偏り（`ai.goBias`・`ai.leadingGoBias`）で判断する。第4Qで負けていて、必要なポゼッション数（点差 ÷ `ai.pointsPerPossession` 8 を切り上げ）が残りのポゼッション数（残り秒 ÷ `ai.secondsPerPossession` 150）を超えるなら GO（3点差以内で FG の見込みが `ai.fgMinChance` 0.55 以上なら FG）。gameManagement が低いと、GO の判断を確率 max(0, `ai.cautiousBase` − `ai.cautiousK` × GM)（GM 50 で10%、0 で25%）でパントかFGのうち価値の高い方に変える。
- **2ポイント**：表の点差を `ai.twoPointMargins` に持つ。第4Q（延長を含む）だけ。攻撃性「強気」は、成功率の見込み `ai.twoPointEstimate`（0.48）が50%を超えるときも試行（今の値では起きない）。プレーはコーチ（§11.2）が「4th & 2、2yd 地点」として選ぶ。
- **テンポ**：2ミニッツ・負けていて残りわずか → `HURRY`、4ミニッツ → `MILK`、それ以外はプランのテンポ（`OffensePlan.tempo`：Slow → MILK、Normal、Hurry）。サイドライン系のルートを含むプレーは、2ミニッツで × `ai.sidelineTwoMin`（1.6）、4ミニッツで × `ai.sidelineFourMin`（0.5）。ランの減り方は §11.2 の `TIME_FIT`。
- **ニール**：第4Q以降でリードしていて、残り秒 ≤（4 − ダウン ＋ 時計が動いていれば1 − 相手のタイムアウト）× `ai.kneelSeconds`（40）。
- **スパイク**：HURRY、時計が動いている、残り `ai.spikeSeconds`（40）秒以下で `lastPlaySeconds` より多い、4th down でない、タイムアウトがない。
- **最後のプレー**（前後半の残り `ai.lastPlaySeconds` 8秒以下）：第2Q、または第4Qで同点〜3点差の負けなら、FG の見込みが `ai.lastKickMinChance`（0.3）以上で FG。それ以外で第2Q、または第4Qで負け・同点なら、敵陣45yd 以内（ボール位置 `ai.hailMaryFrom` 55 以上）でヘイルメリー（系統 `DEEP_SHOT` だけからコーチが選ぶ）。
- **タイムアウト**（次のスナップの前、時計が動いているとき）：守備は第4Q残り `ai.defenseTimeoutSeconds`（150）秒以内で負けか同点のとき。攻撃は前後半の残り `ai.offenseTimeoutSeconds`（120）秒以内で負けか同点のとき（2ミニッツのドリル。§11.5 にない攻撃側のタイムアウトを追加）。
- **オンサイド**（§8.5）：第4Q、残り `ai.onsideSeconds`（180）秒以下、1〜`ai.onsideMaxDeficit`（16）点差の負け。
- **深いキックオフ**（§8.1）：`ai.deepKickBase`（0.25）＋ `ai.deepKickK`（0.01）×（K の KPW − 70）。

### 11.6 期待得点（EP）

AIの判断用（反則の受諾 §9.3、4th down §11.5、試合中の学習 §11.4）。**T1-25 から、エンジン自身の試合で測った表を使う。**

- **表**（`content/ep_table.json`、`pnpm ep-table` で生成）：標準ロースター同士の1万試合で、各スナップ（ダウン × ボール位置5yd刻み × 残り距離の区分 1／2／3／4／5〜6／7〜8／9〜10／11〜13／14〜17／18+）について、**同じ前後半のうちの次の得点**の値を平均する。攻撃側の得点は＋、相手の得点は−、TDはトライの得点を含む、得点なしで前後半が終われば0。ほかに、キックオフ後の受ける側のEP（`kickoff`）、トライの平均得点（`pat`）、3rd/4th down の更新率（ヤード別、`conversion`）、パントの落ち着き先（ボール位置別、`puntEnd`）。
- サンプルの少ないセルは近似式へ寄せる：（合計 ＋ 30 × 近似値）÷（件数 ＋ 30）。表を引くときはボール位置について区分の中心どうしで線形補間する。
- 表を作る試合のコーチも、そのときの表で判断する。最初は近似式から始め（`--approx`）、もう一度作り直して落ち着かせる（T1-25 は 3,000 試合 → 10,000 試合の2回）。エンジンの挙動を大きく変えたら作り直す。
- 表がないとき（判定式のテストなど）は近似式：

```ts
EP(ballOn, down, distance) ≈ -1.5 + 0.075*ballOn - 0.35*(down - 1) - 0.04*(distance - 10)   // balance.ep
```

- 実装：`packages/engine/src/situation/ep.ts`（`expectedPoints`・`stateValue`。最後の引数に表）、`analysis/ep-table.ts`（測定）、`tools/ep-table.ts`。試合には `MatchSetup.epTable` で渡す。

### 11.7 コーチ能力とエンジンの対応

| コーチ能力 | 効果 |
|---|---|
| `offPlaycalling` | 攻撃コールの温度（良い手を選ぶ確率）、推定マッチアップの精度 |
| `defPlaycalling` | 守備コールの温度、偽装率、相手傾向推定の精度 |
| `adaptability` | 試合中の学習の強さ、ハーフタイム修正の大きさ |
| `gameManagement` | 4th down・2ポイント・時計・タイムアウトの合理性 |
| `development` | 練習での成長率（`02` §6） |
| `discipline` | チーム全体の反則率 -0〜20% |
| ポジションコーチ（OL/QB/DB等） | 担当ユニットの戦術理解度上昇と、能力伝授（`04` §10） |

**実装（T4-11）**：セーブの試合では、`TeamSnapshot.coach` をスタッフ（`02` §8.6）から作る。HC の適応力・試合管理・規律、OC の攻撃コール、DC の守備コール、分析部門で両方のコールに +0〜10。`development` はエンジンではなく練習の成長（`02` §6.2）。
- **規律（新規）**：反則の判定ごとに、反則した側のコーチの規律 d が50を超える分だけ、ロジットに ln(1 − `penalty.coachDisciplineMax`（0.2）×（d − 50）/ 50) を足す（d 100 で反則率 ×0.8）。50以下は変えない（**判断**：表の「-0〜20%」を、標準のコーチ50を0%として読んだ。既定のコーチ50では結果が変わらない）。チームの反則（ディレイ）は攻撃側。寄与は `FactorLog` に `<反則>.coach`。ENGINE_VERSION 0.12.0 → 0.13.0（黄金テストの標準ロスターはコーチ50なので、チェックサムは変わらない）。

### 11.8 交代・ローテーション

- 疲労しきい値（試合内エネルギー）以下で次の選手に交代。初期しきい値：DL 75、RB 70、LB/S/CB 60、WR/TE 58、OL・QB 40（ほぼ交代しない）。
- GMは「ローテーション方針」（主力固定／標準／積極的に回す）をユニットごとに設定できる。
- 負傷者は即交代。デプスチャートに控えがいなければポジション適性の近い選手を自動配置（`04` §5の適性ペナルティあり）。

**実装（T1-20）**：毎スナップの前に `availableTeam` がデプスチャートを並べ替えてからラインナップを作る。しきい値は `fatigue.subThreshold`、ローテーション方針（`TeamSnapshot.rotation` の攻撃・守備。主力固定 −15／標準 0／積極的 +10、`fatigue.rotationShift`）でずらす。休んだ選手は、しきい値 ＋ `fatigue.returnMargin`（10）まで回復したら戻る（毎プレー出入りしないように）。負傷者は外し、スロットの候補がいなくなったら、元気な選手をそのスロットのポジション適性の高い順に加える。

---

## 12. 疲労・コンディション・負傷（試合内）

### 12.1 試合内エネルギー

```ts
cost = BASE_COST[slot][playType] * (1.3 - eff(p,'STA')/200);  // STA99→×0.805、50→×1.05
// BASE_COST例：DL 1.6（パスラッシュ2.0）、LB 1.2、CB 1.1（深いカバー1.6）、S 1.0、WR 1.0（深いルート1.6）、
//              RB 1.4（キャリー2.2）、TE 1.1、OL 0.8、QB 0.4（スクランブル1.5）
recovery_per_play_on_sideline = 2.5 * (0.5 + eff(p,'STA')/200);
halftime = +25;
fatiguePenalty(p, attr, E) = isPhysical(attr) ? 0.35*max(0, 70 - E) : isMental(attr) ? 0.15*max(0, 60 - E) : 0;
```
長いドライブを許した守備は疲れる（＝ボール保持時間の意味が生まれる）。疲労の補正の係数としきい値（70・60）は `balance.json` の `fatigue`（`physK`・`mentalK`・`physThreshold`・`mentalThreshold`）。

**実装（T1-20）**：`packages/engine/src/team/fatigue.ts`（`playCost`・`recoveryPerPlay`・`availableTeam`・`injuryChance`・`injuryWeeks`）と `match.ts`。経緯は `docs/calibration/T1-20.md`。
- エネルギーは試合が選手ごとに持ち（開始時100）、すべての解決に状況（`situation.energy`）として渡す。`eff()` が §5.2 の疲労の補正をかける。
- グループは本職のポジションで決める（DE・DT → DL、OLB・ILB → LB、RB・FB → RB、OT・OG・C → OL、K・P はなし）。`BASE_COST` は `fatigue.baseCost`、重い場面は `fatigue.special`：パスでラッシュした守備者（passRush）、ディープショットの受け手（deepRoute）とその担当（deepCoverage）、ランのボールキャリア（carry）、スクランブルした QB（scramble）。STA は素の能力値（実効値ではない）。
- ラン・パスのプレーに出た選手が払い、それ以外の選手はサイドラインで回復する。キック・PAT・ニール・スパイク・プレスナップの反則は全員が回復。ハーフタイム（と延長の開始）に全員 +`fatigue.halftime`。


### 12.2 コンディション（調子）

試合の外で週ごとに変動する5段階（`02` §6.4）。試合内では §5.2 の通り実効値に加算。

### 12.3 負傷

```ts
// 各コンタクト（タックル、サック、ブロック、競り合い）に関与した選手ごと
const p = B.injury.base /*0.006*/ * (1.6 - eff(pl,'INJ')/100)
        * (E < 70 ? 1 + (70 - E)/40 : 1) * settings.injuryRate;
// 重症度：軽傷（その試合は退場・翌週出場可）55% / 1〜2週 25% / 3〜5週 12% / 6〜10週 6% / シーズン終了 2%
```
目標：チームあたり1試合 約0.9件、うち複数週欠場 約0.4件。

**実装（T1-20）**：判定するのは、タックル（ランと捕球後のコンタクト）のボールキャリアとタックラー、サックとつぶされながらの投げの QB と最初に届いたラッシャー（ブロックはまだ数えない）。1プレーで1人1回。式の係数は `injury.base`・`injBase`・`injDiv`・`fatigueBelow`・`fatigueDiv`、重症度は `injury.severity`（割合と欠場週の範囲。0 はその試合だけ、99 はシーズン終了）。負傷した選手はその試合にもう出ない。試合の設定 `options.injuryRate`（既定1、0 で負傷なし）。`injury.base` はキャリブレーションで 0.006 → **0.008**（チームあたり 0.69 → 0.90件）。**T4-10**：チームごとの倍率 `TeamSnapshot.injuryRate`（メディカルセンター、`02` §8.5。既定1）を `settings.injuryRate` に掛ける。既定のままなら乱数の引き方も結果も変わらない（エンジン版数は据え置き）。記録は `PlayRecord.result.injuries`・`MatchResult.injuries`、ラン・パスに出た選手は `PlayRecord.participants`、試合の終わりのエネルギーは `MatchResult.endEnergy`。

---

## 13. 統計・ログ・説明可能性

### 13.1 PlayRecord

```ts
interface PlayRecord {
  no: number; period: number; clock: number; offense: TeamSide;
  down: number; distance: number; ballOn: number;
  offCall: { formation: string; play: string; audibled?: string };
  defCall: { front: string; coverage: string; blitz?: string; disguisedAs?: string };
  result: { type: ResultType; yards: number; firstDown: boolean; score?: ScoreType; turnover?: TurnoverType };
  players: { passer?: PlayerId; target?: PlayerId; carrier?: PlayerId; tacklers: PlayerId[]; pressurer?: PlayerId; beaten?: PlayerId[]; pickups?: { back: PlayerId; rusher: PlayerId; held: boolean }[]; runBlocks?: { blocker: PlayerId; defender: PlayerId; won: boolean }[]; contacts?: PlayerId[]; defender?: PlayerId };
  keyFactors: Factor[];            // 寄与上位（例：{label:'分離', logit:+0.9}）
  probabilities: Record<string, number>;  // 例：{ CATCH: 0.71, SACK: 0.12 }
  abilities: { playerId: PlayerId; abilityId: string; effectText: string }[];
  epa: number; text: string;       // 実況テキスト（ja）
  isKeyPlay: boolean;              // ビッグプレー・ターンオーバー・得点・主役のエリート以上の能力発動・4th down
}
```

**T1-03 時点の最小版**（`packages/engine/src/match/types.ts`）：`no`・`period`・`clock`（スナップ時）・`offense`・`down`・`distance`・`ballOn`（整数ヤード）・`kind`（プレーの種類：RUN／PASS／PUNT／FIELD_GOAL／KICKOFF／PAT_KICK／TWO_POINT など）・`result`（`type`・`yards`・`firstDown`・`score`・`scoringTeam`・`points`・`turnover`）・`score`（プレー後のスコア）・`abilities`（T1-05：発動した能力の選手ID・能力ID・フック。表示用の文 `effectText` は T1-21／Phase 2）・`text`・`isKeyPlay`。`kind`・`scoringTeam`・`points`・`score` は上の定義にない追加項目。`offCall`/`defCall`（T1-17/18）、`players`（T1-06〜）、`keyFactors`/`probabilities`（T1-04）、`epa`（T1-25）はそれぞれのタスクで足す。

**実装（T1-21）**：上の定義のうち `epa`（T1-25）以外をそろえた。
- `drive`（攻撃側のドライブ番号）。
- `offCall`・`defCall`：ラン・パスのコール。`offCall.play` はコールしたプレー、`audibled` はオーディブルで変えた先。`defCall.disguisedAs` は偽装で見せたカバレッジ。
- `players`：`passer`・`target`・`carrier`・`tacklers`（タックルを決めた選手。サックはサックした選手）・`pressurer`・`beaten`（プレッシャーをかけたラッシャーに抜かれたブロッカー。フリーのラッシャーならなし。T2-10b、能力の A/B 用）・`pickups`（ブリッツのピックアップ：残ったバック・ラッシャー・止めたか。ラッシャーのID順、なければなし。T2-10d、能力の A/B 用）・`runBlocks`（ランのブロックの勝負：判定に使ったブロッカー（ダブルチームは1人目）・守備者・勝ったか。割り当ての順。T2-14、能力の A/B 用）・`contacts`（ボール保持者へのタックルの試み。ランと捕球後、順番どおり。T2-14、能力の A/B 用）・`defender`（ターゲットの担当）・`interceptor`・`forcedFumble`・`kicker`・`returner`。
- `keyFactors`：そのプレーのすべての判定の寄与のうち、大きさの上位5つ（`key`・`logit`）。表示名は `factors.ja.json`（UI が `factorLabel` で引く）。`probabilities`：判定ごとの最後の確率（例 `catch`・`sackFinish`・`fieldGoal`）。1プレーに1つの `FactorLog` を試合が作って全部の解決に渡す。記録するだけで乱数を使わないので、試合の結果は変わらない（同じシードの KPI が完全に一致することを確認）。
- `isKeyPlay`：得点・ターンオーバー・20yd 以上のラン・パス・4th down のラン・パス・**能力の発動**。
  - **T3-09b で変更**（ENGINE_VERSION 0.9.0）：能力はプレーの主役（パサー・ターゲット・キャリア・最初のタックラー・プレッシャーをかけた選手・カバーの守備者・インターセプトした選手・ファンブルを起こした選手・キッカー・リターナー）の、**エリート以上**の発動だけ（`GAME_START` は除く）。
  - 以前は「どれかの能力が発動」で、ほぼ全プレー（生成ロスターで157中150）がキープレーになり、「キープレーのみ」の表示が意味をなさなかった。変更後は約15。
  - 発動はすべて `abilities` に残る（分析・なぜ？用）。
  - 実況で名前を出す能力も同じ主役に限り、1プレー2つまで、レアの高い順（`packages/engine/src/match/notable.ts`）。
  - 試合の結果は変わらない（黄金テストの checksum も同じ。能力なしの標準ロスターのため）が、記録の項目が変わるので版数を上げた。
- `abilities` の表示用の文（`effectText`）は能力の内容とともに Phase 2。

**パスの分析項目（T1-10c、T1-11 で追加）**：パスのプレーは `result.pass`（`PassAnalysis`）を持つ。`sepCatch`（ボールが届いたときの分離。投げなかったら無し）・`pressured`（プレッシャーが来たか）・`pressureResult`（プレッシャー時の結果：ポケット内で動いて投げた／急いで投げた／脱出／投げ捨て／サック／つぶされながら）・`intSource`（INT の出どころ：`WILD` 大きく外れた球／`CONTESTED` 競り合い）。T1-16 から、ラン・パスのプレーは `result.presnap`（§5.5 の実装メモ）を持ち、オーディブルでランとパスが入れ替わったら `kind` は実際に行ったほう。T1-15 から、反則のあったプレーは `result.penalties`（種類・反則したチーム・選手・受諾したか）を持つ。受諾した反則があれば結果の種類は `PENALTY_OFFENSE`／`PENALTY_DEFENSE`、オフセットは `PENALTY_OFFSETTING`、辞退ならプレーの結果のまま。T1-14 から、キックは `result.kick`（`KickAnalysis`：パントのグロス・ネット、キックオフの開始位置、リターンのヤード、フェアキャッチ、ダウン、ピン、ブロック、リターンTD、FG の距離）を持つ。T1-13 から、ランのプレーは `result.run`（`RunAnalysis`：数的優位、未ブロックの人数、選んだレーン、ybc、ペネトレーション、かわしたタックル数、ブレイクアウェイ、ファンブル（LOST／KEPT）、スニークの成否）を持つ。T1-11 から `paBites`（PA で食いついた人数。PA のプレーだけ）、T2-14 から `targetRoute`（投げた先のルート。能力の A/B 用）と `screen`（投げたスクリーンのブロッカー・近くの守備者・フリーの人数）も持つ。記録するだけで、試合の結果は変えない。`pnpm matchup` と `pnpm calibrate` がこれを集計して表示する（`packages/engine/src/analysis/pass-diagnostics.ts`）。

### 13.2 「なぜ？」パネル

決定的な判定（例：捕球、サック、タックル、FG）の寄与要因上位3〜5項を表示：

```
パス成功（成功確率 71%）
  ＋ 分離 1.8yd（Cover 3 のフラット担当が2人を見ていた）  +0.9
  ＋ 精度（MAC 84）                                       +0.4
  － プレッシャー（DE カミーユのスピードラッシュ）         -0.6
  ＋ 【紫】Sure Hands                                     +0.3
```

### 13.3 実況テキスト

テンプレート＋変数。結果種別ごとに複数バリエーションを用意し乱数で選ぶ（実況用乱数は**別ストリーム**にして、文言を変えても試合結果が変わらないようにする）。

```
{down_dist}、{field_pos}。{formation}から{qb}がドロップバック…
{target}へ{route_ja}！ {yards}ヤード獲得、ファーストダウン！
【金】Field General 発動 ― {qb}がCover 0を見抜き、ホットルートへ変更！
```

- 辞書は `content/commentary.ja.json`（`CommentarySchema`：チーム名と、テンプレートのキー → 言い回しの一覧）。変数は `{team}`（攻撃側）・`{opp}`・`{yards}`・`{scorer}`。エンジンが使うキーは `COMMENTARY_KEYS`（`packages/engine/src/match/commentary.ts`）で、欠けていれば試合開始時にエラー。
- T1-03 では結果の種類ごとの短い文＋「ファーストダウン！」「タッチダウン！」などの後置きだけ。本格的な実況（選手名・ルート名・能力の発動）は T1-21。
- **実装（T1-21）**：ラン・パスの前に導入（キー `SNAP`：`{down_dist}`「2nd & 7」、`{field_pos}`「自陣25」／「敵陣30」、`{formation}` はフォーメーションの日本語名）。結果の文で使える変数は `{qb}`・`{target}`・`{carrier}`・`{tackler}`・`{defender}`・`{interceptor}`・`{pressurer}`・`{kicker}`・`{returner}`。能力の発動は先頭に `ABILITY`（`{ability}`）。ゲインなしのランは `RUN_NO_GAIN`。そのプレーで分からない変数を含む言い回しは選ばず、選手名を使える言い回しがあればそれを優先する。選手名は `PlayerSnapshot.name`（ロースター生成で付く。今はなければ ID からチームの部分を除いたもの、例 `QB1`）。ルート名を使う実況は、ターゲットのルートを記録してから（今後）。

### 13.4 統計項目

- 個人：パス（試投・成功・ヤード・TD・INT・サック被・レーティング）、ラン（回数・ヤード・TD・ファンブル・ブロークンタックル）、レシーブ（ターゲット・捕球・ヤード・YAC・TD・ドロップ）、守備（タックル・TFL・サック・QBヒット・INT・PD・FF・FR）、キック（FG/PAT 試行・成功・距離別）、パント、リターン。
- チーム：得点、総ヤード、ファーストダウン、3rd down成功率、レッドゾーンTD率、ボール保持時間、反則、ターンオーバー。
- **実装（T1-21）**：`packages/engine/src/analysis/box-score.ts`（`boxScore`）がプレーの記録から計算し、`MatchResult.stats` に入る。個人はパス（試投・成功・ヤード・TD・INT・サック被・NFL のパサーレーティング）、ラン（回数・ヤード・TD・ファンブルロスト・かわしたタックル・最長。スクランブルとニールを含む）、レシーブ（ターゲット・捕球・ヤード・YAC・TD・ドロップ）、守備（タックル・TFL・サック・QBヒット・INT・PD・FF）、キック（FG 試行・成功・距離別、PAT）、パント（回数・グロス・ネット）、リターン。チームは得点・総ヤード（パス − サックのロス ＋ ラン）・ファーストダウン・3rd down・レッドゾーン（敵陣20yd 以内にスナップがあったドライブと、その TD）・ボール保持時間（スナップから次のスナップまで。キックオフは受ける側）・受諾された反則・ターンオーバー。ファンブルリカバー（FR）と個人の反則は今後。
- 分析（上級者向け）：EPA/プレー、成功率、プレッシャー率、平均分離（着弾時。T1-10c で `PlayRecord.result.pass` から集計できるようになった）、平均ラッシュ勝利時間、カバレッジ別被成績、能力発動回数と効果量。

---

## 14. 検証とキャリブレーション

### 14.1 KPI目標（リーグ平均・チームあたり1試合）

近年のNFL平均（概数）を参考にした目標レンジ。完全一致は不要だが、外れたら係数を調整する。**合否は生成リーグ（能力・連携あり、`pnpm m2-check`）で判定する**。標準ロスター同士（`pnpm calibrate`）は能力なしの比較用（T2-13 の後のユーザーの判断、ADR-003）。**T4-18 以降（ADR-007）**：合否は `pnpm league-sim` の2年目以降の値で判定する（ドラフト・成長・契約を経たロスター）。`m2-check`（1年目の生成リーグ）は参考値。

| KPI | 目標レンジ |
|---|---|
| 得点 | 20〜24 |
| スクリメージプレー数 | 60〜67 |
| パス試投 | 32〜36 |
| パス成功率 | 62〜67% |
| ヤード／試投 | 6.5〜7.4 |
| サック率（ドロップバックあたり） | 5.5〜8% |
| INT率（試投あたり） | 1.8〜2.8% |
| ラン回数 | 25〜29 |
| ヤード／キャリー | 4.1〜4.6 |
| ラン10yd以上の割合 | 9〜13% |
| 3rd down成功率 | 37〜42% |
| レッドゾーンTD率 | 52〜62% |
| FG成功率 | 82〜88% |
| PAT成功率 | 93〜97% |
| パント数 | 3.5〜4.8 |
| ターンオーバー | 1.1〜1.6 |
| 受諾反則 | 4.5〜6.5 |
| 負傷（全重症度） | 0.7〜1.2 |
| ホーム勝率 | 53〜57% |
| 延長発生率 | 4〜7% |

### 14.2 戦力差と勝率の目標

`チーム総合力`（`05` §3）の差 → ホーム中立の勝率：

| 差 | 0 | +3 | +6 | +10 | +15 |
|---|---|---|---|---|---|
| 勝率 | 50% | 57〜60% | 64〜68% | 73〜78% | 82〜88% |

「弱者が勝つ」余地を残す（フットボールらしい番狂わせ）。

### 14.3 テストの種類

| 種類 | 内容 | 実行タイミング |
|---|---|---|
| 単体テスト | 各解決関数（分離、ラッシュ、捕球、タックル、FG…）を固定乱数で検証 | 毎コミット |
| ルールテスト | シナリオ：自陣エンドゾーンでのタックル→セーフティ、キックオフのタッチバック35、2ミニッツ・ウォーニング、延長の攻撃権保証、反則の半分ルール、ゴール前の距離表記 など40件以上 | 毎コミット |
| 不変条件（プロパティテスト） | 時計が負にならず同じピリオド内で戻らない、ダウンは1〜4、得点＝得点プレーの合計、出場11人ずつ、ボール位置0〜100、体力0〜100、負傷者は再出場しない、統計の得点＝最終スコア、プレーオフは引き分けなし、同一入力同一結果。入力はシード・ロースター（標準／能力40〜99のばらつき）・中立地・プレーオフ・反則率・負傷率を生成して40試合（`test/match/properties.test.ts`） | 毎コミット |
| 黄金テスト | 固定シード20試合（標準8・中立地2・プレーオフ2・反則なし/多め・負傷なし/多め・ばらつきロースター4）の `checksum` が `test/golden/matches.json` と一致。意図した変更時のみ、`packages/engine/src/version.ts` の `ENGINE_VERSION` を上げてから `pnpm golden:update` で更新する（版数を上げずに値が変わると更新を拒否）。理由はコミットに書く | 毎コミット |
| 統計キャリブレーション | 生成リーグを30シーズン（約1,770試合）回して §14.1 のKPIをレンジ判定（ADR-003）。標準ロスター同士の2,000試合は能力なしの比較とエンジンの診断 | `pnpm m2-check`・`pnpm calibrate`（ローカル・夜間） |
| 相性テスト | §6.11 の各組み合わせで、攻撃コンセプト×守備コールを固定して1,000プレーずつ実行、EPA/プレーの大小関係を検証 | `pnpm calibrate` |
| 能力価値テスト | 能力ON/OFFで2,000試合のA/B比較（`05` §4） | 能力追加時 |
| 性能テスト | 1試合・1シーズンの処理時間 | 毎リリース |

- プロパティテストは fast-check ではなく、固定シードで入力を生成する小さな自作ヘルパー（`packages/engine/test/support/property.ts` の `forAll`）で行う（T1-22）。純TSパッケージを依存なしに保つため（CLAUDE.md）。失敗時はケース番号が出て、常に再現する。入力の縮小（shrinking）はしない。

### 14.4 キャリブレーション手順

1. 標準ロスター（全員OVR約70、能力なし）の2チームで2,000試合 → KPI出力。
2. ずれたKPIを、影響の大きい係数から1つずつ調整（感度表は `pnpm sensitivity <key> …` で作る。T1-23）。
3. 戦力差テスト → 勝率曲線（`pnpm strength-curve`）。
4. 相性テスト → 期待方向に出ない組み合わせは、仕組み（責任度・ボックス人数など）を見直す。**相性表を直接書いて合わせない。**
5. 結果を `docs/calibration/YYYY-MM-DD.md` に記録。

---

## 15. 設定ファイル（balance.json）の構造

```jsonc
{
  "version": "0.1.0",
  "rush":     { "base": 2.65, "k": 0.045, "sigma": 0.55, "minWin": 0.9, "maxWin": 7.0, "doubleTeamBonus": 1.0,
                "travelBase": 0.55, "travelK": 0.003, "travelMin": 0.4, "travelMax": 0.7,
                "freeRusherBase": 1.6, "freeRusherSpread": 0.4, "freeRusherSpdK": 0.005, "pocketK": 0.008, "bootBacksideDelay": 0.6 },
  "pickup":   { "base": 0.8, "k_awr": 0.05, "k_block": 0.04 },
  "drop":     { "SG_QUICK": 0.9, "SG_3": 1.4, "SG_5": 1.9, "UC_3": 1.3, "UC_5": 1.9, "UC_7": 2.5, "PA_UC": 2.4, "PA_SG": 2.0, "BOOT": 2.2 },
  "release":  { "base": 0.3, "k": 0.06, "winBonus": 0.5, "lossPenalty": 0.9, "lossDelay": 0.3, "offCushionShort": 0.3 },
  "man":      { "k_rr": 0.07, "k_spd": 0.05, "k_quick": 0.02, "rubBonus": 0.8, "deepHelp": 0.8, "robberHelp": 0.5, "uncovered": 6.0 },
  "zone":     { "Z0": 2.3, "Z1": 1.4, "k_rr": 0.04, "k_awr": 0.03, "maxLoad": 1.6, "flowWindow": 0.8,
                "areaThreshold": 0.5, "qualityBase": 0.6, "qualityK": 0.004, "patternCenter": 50, "patternScale": 100, "patternMax": 0.49 },
  "stick":    { "minDown": 3, "minDistance": 3, "markerWindow": 3, "sepPenalty": 0.9, "tackleShort": 1.5 },
  "sep":      { "sigma": 0.55, "driftShortMan": -0.4, "driftDeepK": 0.05, "driftDeepCap": 1.5, "driftZone": -0.6, "driftScramble": 0.4,
                "catchOffset": 1.7, "catchSpread": 1.4 },
  "qb":       { "thrBase": 1.2, "hurryWindow": 0.4, "readTimeBase": 0.62, "readTimeK": 0.004, "readTimeCenter": 50,
                "noiseBase": 0.2, "noiseK": 0.012, "aggressionK": 0.4, "gunslingerBonus": 0.2, "thirdDownPenalty": 0.6,
                "checkdownBonus": 0.3, "pressureThrowSlack": 0.8, "scanNoise": 1.5, "scanSlack": -0.9, "anticipationBase": 0.10, "anticipationK": 0.004, "anticipationMax": 0.35 },
  "pocket":   { "edgeBase": 0.0, "insideBase": -1.0, "k_pkt": 0.04, "edgeGain": 0.4, "insideGain": 0.25 },
  "escape":   { "base": -0.9, "k_mob": 0.05, "k_pkt": 0.02, "extraMin": 0.8, "extraMax": 1.5 },
  "throwAway": { "center": 40, "k": 0.6, "min": 0.001, "max": 0.45 },
  "sack":     { "mean": -7, "sd": 2, "min": -15, "max": -1, "finishBase": 1.0, "finishK": 0.04 },
  "strip":    { "base": -2.6, "k_hit": 0.04, "k_car": 0.04, "defenseRecovery": 0.55 },
  "air":      { "maxAirBase": 35, "maxAirK": 0.33, "speedBase": 17, "speedK": 0.12, "base": 0.25, "noise": 1, "goSepFull": 3,
                "longThrowStart": 10, "longThrowPen": 8.0, "longThrowThpScale": 120, "armK": 0.01,
                "closeBase": 0.9, "closeK": 0.006, "closeCenter": 50 },
  "throw":    { "qMeanBase": 0.28, "qMeanK": 0.012, "qSigma": 0.30, "hurryPen": 14, "movePen": 10, "attrScale": 120, "chemistryK": 0.06 },
  "catch":    { "base": 1.7, "k_cth": 0.035, "k_q": 2.0, "contestPen": 0.5, "k_cit": 0.03, "qCenter": 0.35, "wildQ": -0.25,
                "dropQ": 0.15, "perfectQ": 0.55, "contestSep": 1.0, "wildIntBase": 0.06, "wildIntK": 0.10, "wildSepRef": 1.5 },
  "pd":       { "base": -0.6, "k_sep": 1.1, "k_bsk": 0.03, "k_q": 1.2, "intBase": 0.09, "sepRef": 1.5, "intK": 0.004,
                "intBskCenter": 60, "intQK": 0.25, "intQRef": 0.15 },
  "yac":      { "baseScale": 0.6, "sepK": 0.6, "sepFloor": 2.1, "perfectBonus": 1.0, "sd": 1.5, "sidelineOob": 0.45, "sidelineOobTwoMin": 0.75 },
  "tackle":   { "base": 1.1, "k": 0.045, "rally": 0.4, "missGain": 4, "missSd": 2, "fallBase": 0.6, "fallK": 0.03, "fallSd": 0.8,
                "breakawayMean": 12, "breakawaySpdK": 0.2 },
  "pass":     { "intReturnMean": 7 },
  "pa":       { "biteBase": 0.2, "k_fake": 0.04, "k_runSetup": 2.0, "runSetupCenter": 0.45, "runSetupPrior": 8,
                "goodSituation": 0.3, "badSituation": -0.4, "zoneRespLoss": 0.5, "manSepBonus": 1.0 },
  "screen":   { "blockBase": 1.5, "blockK": 0.04, "catchSep": 3.0, "contactYards": 0.0, "openGain": 3.5, "maxTacklers": 3 },
  "playTime": { "complete": 3.5, "yacK": 0.15, "incomplete": { "min": 4, "max": 6 }, "sack": { "min": 4, "max": 6 },
                "run": { "min": 4, "max": 6 }, "runK": 0.1, "punt": { "min": 8, "max": 11 }, "kickReturn": { "min": 6, "max": 10 },
                "fieldGoal": { "min": 4, "max": 5 }, "onside": 2 },
  "runBlock": { "base": 0.35, "k": 0.05, "doubleTeam": 0.9, "climbBase": 0.85, "climbK": 0.04, "drawMax": 0.6, "expectK": 1.0, "expectCenter": 0.5 },
  "run":      { "ybcBase": -0.4, "ybcK": 2.0, "visionDiv": 40, "unblockedPen": 1.2, "accK": 0.03, "ybcSd": 1.0,
                "level2Gain": 2.5, "level3Gain": 6, "minYbc": -1, "penMinYbc": -5, "blockWin": 0.6, "blockLoss": 0.9,
                "laneRadius": 2, "fitRadius": 1, "fitCenter": 40, "fitScale": 50, "cutbackBonus": 0.5, "overflowGap": 10,
                "penBase": -0.4, "penK": 0.05, "rallyRadius": 1.5, "rallyBase": 0.0, "rallyK": 0.04,
                "outsideLane": 3, "oobOutside": 0.25, "oobInside": 0.03 },
  "sneak":    { "base": 1.39, "k": 0.04, "extraMean": 0.7 },
  "scramble": { "base": 6, "spyPen": 2, "containK": 1, "edgeCount": 2, "spdK": 0.05, "sd": 3, "oob": 0.3 },
  "fumble":   { "base": -5.0, "k_car": 0.05, "k_hit": 0.03, "gang": 0.3, "defenseRecovery": 0.5, "returnMean": 2, "returnTd": 0.05 },
  "fg":       { "base": 3.9, "slope": 0.123, "rangeBase": 40, "rangeK": 0.25, "slopeKpwK": 0.006, "center": 70, "kacK": 0.05,
                "outOfRangeK": 0.5, "clutchPen": 0.4, "block": 0.01 },
  "punt":     { "grossBase": 47, "grossK": 0.15, "sigma": 4.5, "hangBase": 4.3, "hangK": 0.012, "hangSd": 0.3,
                "pinFrom": 55, "pinShort": 8, "pinSdBase": 5, "pinSdK": 0.03, "fairBase": 0.35, "fairHangK": 0.08, "fairPinned": 0.3,
                "returnBase": 9, "returnK": 0.1, "returnHangK": 2, "returnSd": 5, "breakaway": 0.02, "breakawayMean": 25,
                "muff": 0.01, "noReturn": 0.4, "block": 0.003, "blockBack": 8 },
  "kickoff":  { "returnMean": 22, "returnK": 0.12, "returnSd": 7, "catchMean": 5, "catchSd": 4, "catchMax": 20,
                "shortBase": 0.025, "shortK": 0.001, "shortMin": 0.01, "shortMax": 0.04, "deepBase": 1.4, "deepK": 0.05,
                "breakaway": 0.03, "breakawayMean": 25 },
  "onside":   { "base": -2.2, "k": 0.02 },
  "injury":   { "base": 0.008, "injBase": 1.6, "injDiv": 100, "fatigueBelow": 70, "fatigueDiv": 40,
                "severity": [ { "share": 0.55, "weeks": { "min": 0, "max": 0 } }, /* 1〜2・3〜5・6〜10・99 */ ] },
  "penalty":  { "holdingLostBadly": 0.04, "holdingBase": 0.0025, "lostBadlyTime": 1.5, "disciplineK": 0.03, "crowd": 0.25,
                "hardCountK": 0.01, "falseStart": 0.0024, "offside": 0.0026, "delayOfGame": 0.005, "defensiveHolding": 0.04,
                "holdSep": 2.5, "dpi": 0.45, "dpiSepMax": 1.5, "opi": 0.08, "roughing": 0.031, "coachDisciplineMax": 0.2 },
  "presnap":  { "idBase": -0.2, "idAwrK": 0.06, "idRdpK": 0.03, "disguisePen": 1.0, "disguiseCoachK": 0.01, "blitzIdBase": 0.0,
                "blitzIdK": 0.05, "hotPickupBonus": 0.5, "audibleMinAwr": 65, "audibleBoxMargin": 2 },
  "ep":       { "base": -1.5, "ballOnK": 0.075, "downK": 0.35, "distanceK": 0.04, "patValue": 0.95, "kickoffStart": 25,
                "conversion": [0.7, 0.6, 0.55, 0.5, 0.45, 0.42, 0.38, 0.35, 0.32, 0.25], "puntNet": 40 },
  "ai":       { "k_match": 0.02, "repeatPenalty": 0.6, "matchScale": 25, "matchNoise": 20, "tendencyPrior": 4, "epaPrior": 5,
                "adaptK": 1, "tempBase": 1.3, "tempK": 0.008, "fitPower": 1.8, "passBias": 0.7, "featuredBonus": 1.25,
                "deepBias": { "LOW": 0.6, "STANDARD": 1, "HIGH": 1.5 },
                "situationFit": { /* 系統 × ダウン距離（4_X を除く9列） */ }, "fieldFit": { /* 系統 × 6 */ }, "timeFit": { /* 系統 × 4 */ },
                "coverageFit": { /* カバレッジ × ダウン距離 */ }, "blitzSit": { /* ダウン距離 */ }, "passPrior": { /* ダウン距離 */ },
                "passPriorN": 6, "pPassNoise": 0.15, "singleHighBoost": 1.5, "singleHighBelow": 0.4, "leanBoost": 1.3,
                "disguiseBase": 0.15, "disguiseK": 0.004,
                "goBias": { "CAUTIOUS": -1.8, "STANDARD": -1.2, "AGGRESSIVE": -0.6 }, "leadingGoBias": -0.5, "fgMinChance": 0.55,
                "cautiousBase": 0.25, "cautiousK": 0.003, "secondsPerPossession": 150,
                "pointsPerPossession": 8, "twoPointMargins": [-2, -5, -10, -13, 1, 5, 12], "twoPointEstimate": 0.48,
                "deepKickBase": 0.25, "deepKickK": 0.01, "onsideSeconds": 180, "onsideMaxDeficit": 16,
                "sidelineTwoMin": 1.6, "sidelineFourMin": 0.5, "defenseTimeoutSeconds": 150, "offenseTimeoutSeconds": 120,
                "spikeSeconds": 40, "lastPlaySeconds": 8, "lastKickMinChance": 0.3, "hailMaryFrom": 55, "kneelSeconds": 40 },
  "fatigue":  { "physK": 0.35, "mentalK": 0.15, "physThreshold": 70, "mentalThreshold": 60, "sidelineRecovery": 2.5, "halftime": 25,
                "baseCost": { "DL": 1.6, "LB": 1.2, "CB": 1.1, "S": 1.0, "WR": 1.0, "RB": 1.4, "TE": 1.1, "OL": 0.8, "QB": 0.4 },
                "special": { "passRush": 2.0, "deepCoverage": 1.6, "deepRoute": 1.6, "carry": 2.2, "scramble": 1.5 },
                "costBase": 1.3, "costStaDiv": 200, "recoveryBase": 0.5, "recoveryStaDiv": 200,
                "subThreshold": { "DL": 75, "RB": 70, "LB": 60, "CB": 60, "S": 60, "WR": 58, "TE": 58, "OL": 40, "QB": 40 },
                "rotationShift": { "STARS": -15, "STANDARD": 0, "ROTATE": 10 }, "returnMargin": 10 },
  "eff":      { "condition": { "GREAT": 4, "GOOD": 2, "NORMAL": 0, "POOR": -2, "AWFUL": -4 }, "homeMental": 1,
                "clutch": { "k": 0.06, "center": 70, "secondsLeft": 300, "maxMargin": 8 }, "positionFitK": 0.12, "spread": 0.13, "ratingCenter": 70, "min": 1, "max": 110 },
  "chemistry": { "accMax": 6, "readyK": 0.002, "readyMax": 0.2, "noiseDiv": 400, "blockK": 0.03, "blockMax": 3, "fitK": 0.0015, "patternK": 0.0015, "patternMax": 0.15, "gain": 0.15, "gainCap": 110, "decay": 2, "initial": 20 },
  "goalLine": { "roomFull": 30, "sepPen": 3.5, "lanePen": 2.0, "endLineMargin": 1 },
  "abilities": { "maxLogitPerCheck": 1.0, "maxAttrBonus": 15, "inheritedScale": 0.6 },
  "clock":    { "hurry": { "min": 12, "max": 16 }, "normal": { "min": 28, "max": 36 }, "milk": { "min": 37, "max": 40 }, "oobRestartDiscount": 8 }
}
```
- **T1-10b で追加・変更した係数**：
  - `qb.anticipationBase`・`anticipationK`・`anticipationMax`：先読みの秒数＝基準＋係数×(AWR−70)、0〜上限（§6.6）。
  - `qb.pressureThrowSlack`：迫られても投げる余裕。投げる基準からこの分だけ下でも急いで投げる（0.5 → 0.8、§6.7 a）。
  - `pocket.edgeBase`・`insideBase`・`k_pkt`：ポケット内の移動の成功ロジット（外側／内側の基準＋係数×(PKT−70)）。`pocket.edgeGain`・`insideGain`：成功で稼げる秒数（§6.7 の 0)）。
  - `sack.finishBase`・`finishK`：ラッシャーがQBを倒しきるロジット＝基準＋係数×(TAK − (0.5 STR＋0.5 ELU))（§6.7 d）。
  - `zone.Z0`・`zone.Z1`：ゾーンの基準分離と重さの効き（3.0 → 2.3、2.0 → 1.4。Z1 は設計の初期値1.6から1.4へ調整。経緯は `docs/calibration/T1-10b.md`、§6.5.4）。`yac.sepK`：YACで分離に掛ける係数（0.9 → 0.6、§6.9）。
- **T1-10c で追加・変更した係数**（経緯は `docs/calibration/T1-10c.md`）：
  - `sep.catchOffset`：着弾時の分離に足す共通の値（1.7yd、§6.8.2）。`sep.catchSpread`：着弾時の分離に足す正規分布のばらつきの標準偏差（1.4yd。0 なら乱数を使わない）。
  - `yac.baseScale`：YAC の平均（ルートの基準＋分離＋完璧な球）に掛ける倍率（0.6、§6.9）。`yac.sepFloor`：YAC が分離に反応し始める基準（0.5 → 2.1。物差しをずらした分だけ上げた）。
  - `air.longThrowStart`・`longThrowPen`：深いパスの精度の低下を、空中距離10ydを超えた分に 8.0/yd ずつかける（T1-24 で 6.0 から）（40yd・0.5/yd から変更、§6.8.3）。
- **T1-11 で追加した係数**（経緯は `docs/calibration/T1-11.md`）：
  - `pa.biteBase`（0.2）・`k_fake`（0.04）・`k_runSetup`（2.0）・`runSetupCenter`（0.45）・`goodSituation`（+0.3）・`badSituation`（−0.4）：§6.10.1 の食いつきのロジット。`pa.runSetupPrior`（8）：ランの成功率を中心へ引き寄せる仮のラン回数。`pa.zoneRespLoss`（0.5）：食いついたゾーンの守備者が背後のマスで失う責任度の割合。`pa.manSepBonus`（1.0）：食いついたマンの守備者が許す分離。
  - `screen.blockBase`（1.5）・`blockK`（0.04）：スクリーンのブロックのロジット（IMB − BSH）。`screen.catchSep`（3.0）：捕球判定に使う分離。`screen.contactYards`（0.0）：フリーの守備者がいるときの最初の前進の平均。`screen.openGain`（3.5）：全員をブロックできたときの上乗せ。`screen.maxTacklers`（3）：タックルの試行の最大数。
- **T1-12 で追加した係数**：`runBlock.climbBase`（0.85、約70%）・`climbK`（0.04）：ゾーンのダブルチームから第2レベルへのクライムのロジット（§7.3）。`runBlock.drawMax`（0.6）：ドローで DL へのブロックに足す最大のロジット（× 守備のパス予想、§11.4）。
- **T7-01 で変更した係数**（ENGINE_VERSION 0.18.0、経緯は `docs/calibration/T7-01.md`）：先発の OVR を 68.5〜71.5 に戻したロスター（能力の数も減った）と T7-06 のプレー・守備で、完了率が低く・INT と1キャリーが高かったのを直した。`catch.base` 1.7 → 1.75、`pd.intBase` 0.085 → 0.07、`run.ybcBase` −0.4 → −0.6、`ai.passBias` 0.76 → 0.74、`clock.normal` 28〜36 → 29〜37、`eff.homeMental` 1 → 1.5（ホームの守備の PRC にも効く）。
- **T4-18 で変更した係数**（ENGINE_VERSION 0.14.0、経緯は `docs/calibration/T4-18.md`）：長期のロスター（QB が強く、RB が弱く、DL のタックルが強い）で 1試投が高く、ラン（1キャリー・10yd以上）が低かったのを直した。`tackle.base` 1.1 → 0.96、`run.level2Gain` 2.5 → 2.8、`run.level3Gain` 6 → 7.5、`throw.qMeanBase` 0.35 → 0.31、`yac.baseScale` 0.6 → 0.48、`ai.passBias` 0.7 → 0.76、`ai.deepBias.STANDARD` 1.0 → 0.9、`goalLine.sepPen` 3.5 → 4.2、`pd.intBase` 0.09 → 0.085。
- **T1-24 で追加・変更した係数**（経緯は `docs/calibration/T1-24.md`）：`eff.spread`（0.13）・`eff.ratingCenter`（70）、`goalLine.*`（§6.12）、`runBlock.expectK`（1.0）・`expectCenter`（0.5）、`sack.finishBase` 0.4 → 1.0、`tackle.fallBase` 1.2 → 0.6、`air.longThrowPen` 6.0 → 8.0、`pd.intBase` 0.14 → 0.09、`run.level3Gain` 4 → 6。
- **T1-13 で追加・変更した係数**（意味は §6.7・§7.4〜7.8 の実装メモ、経緯は `docs/calibration/T1-13.md`）：`run.*` の追加分（`accK`・`ybcSd`・`level2Gain`・`level3Gain`・`minYbc`・`penMinYbc`・`blockWin`・`blockLoss`・`laneRadius`・`fitRadius`・`fitCenter`・`fitScale`・`cutbackBonus`・`overflowGap`・`penBase`・`penK`・`rallyRadius`・`rallyBase`・`rallyK`・`outsideLane`・`oobOutside`・`oobInside`）、`run.ybcBase` 1.2 → −0.4、`sneak.*`、`scramble.*`、`fumble.gang`・`defenseRecovery`・`returnMean`・`returnTd`、`fumble.base` −4.8 → −5.0、`playTime.run`・`runK`。
- **T1-14 で追加・変更した係数**（意味は §8 の実装メモ、経緯は `docs/calibration/T1-14.md`）：`fg` の `slopeKpwK`・`center`（70）・`kacK`・`outOfRangeK`・`clutchPen`・`block`、`punt` の追加分（`grossBase` 45 → 47、`noReturn` を含む）、`kickoff` の追加分、`onside`、`playTime.punt`・`kickReturn`・`fieldGoal`・`onside`。
- **T1-15 で追加・変更した係数**（意味は §9 の実装メモ、経緯は `docs/calibration/T1-15.md`）：`penalty` の追加分（種類ごとの基準・`lostBadlyTime`・`disciplineK`・`crowd`・`hardCountK`・`holdSep`・`dpiSepMax`）、`holdingLostBadly` 0.18 → 0.04、`holdingBase` 0.004 → 0.0025。`ep`（§11.6 の近似式の係数）。罰則のヤードは `rules.json` の `penalties`。
- **T20-05 で追加・変更した係数**（ENGINE_VERSION 0.19.0、経緯は `docs/calibration/T20-05.md`）：`qb.scanNoise`（1.5）・`qb.scanSlack`（−0.9）を追加（§6.7 の見回し）。見回しでサックが減った分を、`rush.base` 2.9 → 2.65（ラッシュがブロックに勝つ平均の秒数）で戻し、深いパスが通るようになって上がった 1試投を `throw.qMeanBase` 0.31 → 0.28 で戻した。`routes.json` に `sightAdjust`（§5.5）。
- **T1-16 で追加した係数**：`presnap`（§5.5 の式の数字と、`hotPickupBonus`・`audibleMinAwr`・`audibleBoxMargin`）。カバレッジの `disguiseAs` は `coverages.json`（コンテンツ）。
- **T1-20 で追加・変更した係数**：`fatigue` の追加分（§12.1・§11.8 の実装メモ）、`injury` の追加分、`injury.base` 0.006 → 0.008。
- **T1-19 で追加した係数**：`ai` の試合運びの項目（§11.5 の実装メモ）。
- **T1-18 で追加した係数**：`ai.coverageFit`・`blitzSit`・`passPrior`（新しい表）、`passPriorN`・`pPassNoise`・`singleHighBoost`・`singleHighBelow`・`leanBoost`・`disguiseBase`・`disguiseK`（§11.3・11.4 の実装メモ）。
- **T1-17 で追加した係数**：`ai` の追加分（§11.2 の実装メモ）。`situationFit` は §11.2 の表＋`1_LONG`・`2_MED` の列、`fieldFit`・`timeFit` は新しい表。`fitPower`・`passBias` はキャリブレーションの値。
- `balance.json` は Zod スキーマで検証してから読み込む（`packages/content` の `BalanceSchema`。未知のキーはエラー。係数を足すときはスキーマと本節を同時に更新する）。
- キックオフのタッチバック位置（35）・ランディングゾーン手前の位置（40）は係数ではなくルールなので `rules.json`（§2.4）に置く。
- 設定画面の「難易度」「負傷頻度」「反則頻度」はこの値に倍率を掛ける。

---

## 16. 初期実装範囲（MVPコンテンツ量）

| 項目 | MVP（Phase 1〜2） | 完成版目標 |
|---|---|---|
| フォーメーション | 7 | 12〜15（T7-06：13） |
| ルート | 19 | 25（T7-06：25） |
| ランコンセプト | 7 | 10〜12（オプション系含む。T7-06：11） |
| 攻撃プレー（フォーメーション×コンセプト） | 約36 | 約90（T7-06：91） |
| 守備フロント | 5 | 7（T7-06：7。3-3-5・Bear） |
| カバレッジ | 7 | 10（Tampa 2、Cover 6、Cover 2 Robberなど。T7-06：10。Robber の代わりに Drop 8） |
| 守備コール（フロント×カバレッジ×ブリッツ） | 約20 | 約45（T7-06：46） |
| 反則 | 8 | 12（T7-06 では増やさない。下の判断） |

- **T7-06 の判断（反則）**：反則を12種に増やすには、新しい反則の種類・発生の判定・`rules.json` の罰則・適用の処理が要り、エンジンの変更になる。T7-06 の範囲（能力・プレー・フォーメーションのコンテンツ）を超えるので、8種のまま残した。必要になったら別のタスクで扱う。

プレー定義の例（`content/plays/offense/SG_DBL_SMASH.json`）：

```json
{
  "id": "SG_DBL_SMASH",
  "name": "Smash",
  "nameJa": "スマッシュ",
  "formation": "SHOTGUN",
  "personnel": "11",
  "kind": "PASS",
  "family": "INTERMEDIATE",
  "drop": "SG_3",
  "protection": "SLIDE_6",
  "routes": {
    "X":  { "route": "HITCH" },
    "SL": { "route": "CORNER" },
    "Y":  { "route": "CORNER" },
    "Z":  { "route": "HITCH" },
    "RB": { "route": "CHECK", "blitzCheck": true }
  },
  "progression": ["SL", "X", "Y", "Z", "RB"],
  "aiTags": ["vsCover2", "3rdMedium"],
  "baseWeight": 3
}
```
`aiTags` はコーチAIのヒューリスティック（オーディブル候補の選定など）専用で、**解決計算には使わない**。書き方は `vsCover2`（効く相手）、`badVsCover0`（苦手な相手。§5.5 の badVs）、`3rdMedium`（状況）など。

- `family` は §11.2 の8系統（ラン：`RUN_INSIDE` `RUN_OUTSIDE` `DRAW`、パス：`QUICK` `INTERMEDIATE` `DEEP_SHOT` `SCREEN` `PLAY_ACTION`）。`PLAY_ACTION` は `PA_UC` `PA_SG` `BOOT` のドロップを使い、他の系統はこの3つを使わない。`DRAW` 系統は `DRAW` コンセプト、`SCREEN` 系統はスクリーン分類のルートを含む。
- どのフォーメーションでも、§11.2 の各ダウン距離（1_10〜3_XLONG）で適合度1.0以上の系統のプレーが1つ以上あるようにそろえる（Goal Line は短い距離のみ）。
