# 04 選手能力・特殊能力カタログ

> エンジン（`03`）が参照する能力値と、特殊能力の完全な定義。
> 能力値・係数・発動率はすべて**初期値（要キャリブレーション）**。能力定義は `content/abilities/*.json` に置き、コードに直書きしない。

---

## 1. 全体像

```
表示層（カード）      ：OVR ／ 表示ステータス6種（ランク付き） ／ 特殊能力アイコン ／ プレースタイル ／ ★ランク
   ↑ 決定論的な重み付き平均（逆算はしない）
内部層（エンジン）    ：内部詳細能力48種（1〜99） ＋ 特殊能力（フック＋修正子） ＋ 連携値 ＋ ポジション適性
   ↑ 成長・加齢・練習・学習ポイント
隠し層（スカウト対象）：潜在能力（各能力の上限） ／ 成長タイプ ／ 性格 ／ 未発見の能力
```

【確定】能力は二層構造（表示用の基本ステータス／試合用の詳細能力）。
【仮決定】スケールは内部・表示とも1〜99。表示ではパワプロ式のランクを併記する。

| ランク | S | A | B | C | D | E | F | G |
|---|---|---|---|---|---|---|---|---|
| 値 | 90〜99 | 80〜89 | 70〜79 | 60〜69 | 50〜59 | 40〜49 | 30〜39 | 1〜29 |

> ランク色は特殊能力の色（緑・青・紫・金・赤）と混同しない配色にする（`06` §3.1）。

---

## 2. 内部詳細能力（48種）

| 区分 | コード | 名称 | 説明 | エンジンでの主な使用箇所（`03`） |
|---|---|---|---|---|
| 身体 | `SPD` | スピード | 最高速度 | 深いルートの分離、追走、ブレイクアウェイ、リターン |
| | `ACC` | 加速 | 初速 | ラッシュ到達、ファーストコンタクトまで、ラン |
| | `AGI` | 敏捷性 | 方向転換 | ジューク、短いルート、OLのフットワーク |
| | `STR` | パワー | 体の強さ | ブロック、倒れ込み、トラック、シェッド |
| | `JMP` | ジャンプ | 跳躍 | 競り合い捕球、ボールスキル |
| | `STA` | スタミナ | 消耗の速さ | 試合内エネルギー（§12.1） |
| | `INJ` | 頑丈さ | 負傷耐性 | 負傷率（§12.3） |
| 精神 | `AWR` | 状況把握 | 攻撃側の認識力 | QBのカバレッジ識別、空きスペース発見、ブリッツピックアップ |
| | `PRC` | プレー認識 | 守備側の読み | PAへの食いつき、ゾーンのパターンマッチ、ランフィット |
| | `CMP` | 冷静さ | 重圧下の安定 | clutch状況の精神系補正、FGの重圧 |
| | `DSC` | 規律 | 反則の少なさ | 反則率（§9） |
| ボール運搬 | `BCV` | ラン視野 | 穴を見る力 | レーン選択のノイズ（§7.5） |
| | `ELU` | 回避 | かわす技術 | ジューク |
| | `BTK` | 突破力 | タックルを弾く | トラック |
| | `CAR` | ボール保持 | ファンブルしにくさ | ファンブル（§7.7）、ストリップサック |
| 捕球 | `CTH` | 捕球 | 基本の捕球 | 捕球判定 |
| | `CIT` | 競り合い捕球 | 接触下の捕球 | 分離1yd未満の捕球 |
| | `SRR` | ショートルート | 0〜9yd | 分離（SHORT） |
| | `MRR` | ミドルルート | 10〜19yd | 分離（INTER） |
| | `DRR` | ディープルート | 20yd〜 | 分離（DEEP） |
| | `RLS` | リリース | プレスを外す | リリース判定（§6.3） |
| パス | `THP` | 肩の強さ | 球速・射程 | 射程、空中時間、強肩補正 |
| | `SAC` | 短距離精度 | 0〜9yd | ボールの質 |
| | `MAC` | 中距離精度 | 10〜19yd | ボールの質 |
| | `DAC` | 長距離精度 | 20yd〜 | ボールの質 |
| | `TUP` | 重圧下の投球 | プレッシャー時 | 投球ペナルティの軽減 |
| | `TOR` | 移動中の投球 | ポケット外 | 投球ペナルティの軽減 |
| | `PAC` | プレーアクション | フェイク技術 | PAの食いつき（§6.10.1） |
| | `PKT` | ポケット感覚 | 圧力を感じて動く | プレッシャー到達の遅延、脱出 |
| | `DEC` | 判断力 | 投げる／捨てる判断 | 投げ捨て、オーディブル |
| | `RDP` | 読みの速さ | プログレッション | 読み時間、知覚ノイズ |
| ブロック | `PBP` | パスブロック（力） | パワーラッシュへの対抗 | ラッシュ勝利時間 |
| | `PBF` | パスブロック（技） | フィネスラッシュへの対抗 | ラッシュ勝利時間 |
| | `RBP` | ランブロック（力） | 押し込み | ブロック戦（GAP） |
| | `RBF` | ランブロック（技） | 位置取り | ブロック戦（ZONE/REACH） |
| | `IMB` | インパクトブロック | プル・リード・2列目 | プル、リードブロック、クライム |
| 守備 | `TAK` | タックル | 倒す技術 | タックル連鎖 |
| | `HIT` | ヒットパワー | 当たりの強さ | ファンブル誘発、ストリップ |
| | `PUR` | 追走 | 角度とハッスル | 2人目の到達、脱出阻止 |
| | `BSH` | ブロック外し | ブロックを外す | ランのブロック戦 |
| | `PMV` | パワームーブ | 力のラッシュ | ラッシュ |
| | `FMV` | フィネスムーブ | 技のラッシュ | ラッシュ |
| | `MCV` | マンカバー | 1対1 | マン分離 |
| | `ZCV` | ゾーンカバー | 担当範囲 | ゾーンの質、パターンマッチ |
| | `PRS` | プレス | 押さえ込み | リリース判定 |
| | `BSK` | ボールスキル | 奪う技術 | PD、INT |
| キック | `KPW` | キック力 | 飛距離 | FG射程、パント、キックオフ |
| | `KAC` | キック精度 | 正確さ | FG、ピン・パント |

### 2.0 エンジン上の区分

`03` §5.2・§12.1 の疲労・clutch補正で使う区分：
- `isPhysical`：身体の7種（SPD, ACC, AGI, STR, JMP, STA, INJ）
- `isMental`：精神の4種（AWR, PRC, CMP, DSC）＋ DEC, RDP, PKT, BCV（読み・判断系）
- その他（技術系）は疲労・clutchの補正を受けない（ただし技術系の判定式の多くは身体・精神の能力も含むので、間接的に影響を受ける）

### 2.1 体格・プロフィール値

身長・体重・利き腕はプロフィールとして保持。【仮決定】エンジンには直接使わない（身体能力値に反映済みとみなす）。将来、競り合い捕球に身長差を入れる拡張余地を残す。

---

## 3. 表示ステータス（ポジション別6種）

各値は内部能力の重み付き平均を四捨五入した値。【提案】ブリーフの例（§5.4）からの変更点を ✎ で示す。

### QB
| 表示 | 名称 | 式 |
|---|---|---|
| ARM | 肩力 | THP |
| ACCURACY | 精度 | 0.40 SAC + 0.35 MAC + 0.25 DAC |
| VISION | 視野 | 0.55 RDP + 0.45 DEC（スナップ後の読み） |
| AWARENESS | 状況判断 | 0.50 AWR + 0.30 PAC + 0.20 DSC（スナップ前の読み） |
| POISE ✎ | 冷静さ | 0.45 TUP + 0.35 PKT + 0.20 CMP |
| MOBILITY | 機動力 | 0.30 SPD + 0.20 ACC + 0.20 AGI + 0.30 TOR |

✎ ブリーフの「PASS」は「ACCURACY」と重複するため「POISE」に置換（A-03）。

### RB
| SPEED 速さ | POWER 突破 | ELUSIVE 回避 | VISION 視野 | HANDS 捕球 | SECURITY 保持 |
|---|---|---|---|---|---|
| 0.6 SPD + 0.4 ACC | 0.6 BTK + 0.4 STR | 0.6 ELU + 0.4 AGI | 0.8 BCV + 0.2 AWR | 0.5 CTH + 0.5 SRR | CAR |

### WR
| CATCH 捕球 | SPEED 速さ | ROUTE ルート | RELEASE リリース | CONTEST ✎ 競り合い | RAC ✎ 捕球後 |
|---|---|---|---|---|---|
| 0.75 CTH + 0.25 CIT | 0.65 SPD + 0.35 ACC | 0.3 SRR + 0.3 MRR + 0.25 DRR + 0.15 AWR | 0.75 RLS + 0.25 STR | 0.55 CIT + 0.45 JMP | 0.4 ELU + 0.3 BTK + 0.3 BCV |

✎ 「JUMP」は競り合い全体を表す「CONTEST」に拡張。「AWARENESS」はROUTEに統合し、空いた枠を「RAC（捕球後の走力）」に。

### TE
| BLOCK ブロック | CATCH 捕球 | ROUTE ルート | SPEED 速さ | POWER 突破 | CONTEST 競り合い |
|---|---|---|---|---|---|
| 0.4 RBP + 0.3 RBF + 0.3 PBP | 0.7 CTH + 0.3 CIT | 0.5 SRR + 0.5 MRR | 0.6 SPD + 0.4 ACC | 0.5 BTK + 0.5 STR | 0.5 CIT + 0.5 JMP |

### OL（OT / OG / C 共通）
| PASS PRO パス保護 | RUN BLOCK ラン | STRENGTH パワー | FOOTWORK 足さばき | AWARENESS 判断 | DISCIPLINE 規律 |
|---|---|---|---|---|---|
| 0.5 PBP + 0.5 PBF | 0.4 RBP + 0.4 RBF + 0.2 IMB | STR | 0.5 AGI + 0.5 ACC | AWR | DSC |

### DL（DE / DT）
| POWER RUSH 力のラッシュ | FINESSE RUSH 技のラッシュ | RUN STOP ラン阻止 | STRENGTH パワー | BURST 瞬発 | TACKLE タックル |
|---|---|---|---|---|---|
| 0.7 PMV + 0.3 STR | 0.7 FMV + 0.3 AGI | 0.6 BSH + 0.2 PRC + 0.2 TAK | STR | 0.6 ACC + 0.4 SPD | 0.7 TAK + 0.3 PUR |

### LB
| TACKLE タックル | RUN STOP ラン阻止 | COVERAGE カバー | PASS RUSH ラッシュ | RANGE 守備範囲 | IQ 読み |
|---|---|---|---|---|---|
| 0.6 TAK + 0.4 HIT | 0.5 BSH + 0.5 PRC | 0.6 ZCV + 0.4 MCV | 0.5 PMV + 0.5 FMV | 0.4 SPD + 0.3 PUR + 0.3 ACC | 0.6 PRC + 0.4 AWR |

### CB
| MAN マン | ZONE ゾーン | PRESS プレス | SPEED 速さ | BALL SKILLS 奪取 | TACKLE タックル |
|---|---|---|---|---|---|
| MCV | ZCV | PRS | 0.6 SPD + 0.4 ACC | 0.6 BSK + 0.4 JMP | 0.7 TAK + 0.3 PUR |

### S
| ZONE ゾーン | MAN マン | RANGE 守備範囲 | BALL SKILLS 奪取 | TACKLE タックル | IQ 読み |
|---|---|---|---|---|---|
| ZCV | MCV | 0.5 SPD + 0.5 PUR | 0.6 BSK + 0.4 JMP | 0.6 TAK + 0.4 HIT | 0.6 PRC + 0.4 AWR |

### K / P（3種）
| K | KICK POWER＝KPW ／ KICK ACCURACY＝KAC ／ COMPOSURE＝CMP |
|---|---|
| P | PUNT POWER＝KPW ／ PUNT ACCURACY＝KAC ／ COMPOSURE＝CMP |

全ポジション共通で、詳細画面に「スタミナ（STA）」「頑丈さ（INJ）」を表示する。

---

## 4. Overall Rating（OVR）

### 4.1 算出式

```
OVR(position) = clamp(round( Σ w[position][attr] × attr ), 1, 99)
```
重みは各ポジションで合計1.00。全能力70の選手はOVR70になる。**OVRは表示専用で、エンジンは一切参照しない。**

| ポジション | 重み（合計1.00） |
|---|---|
| QB | SAC .12, MAC .12, DEC .12, RDP .11, THP .10, TUP .09, DAC .08, AWR .08, PKT .06, TOR .04, PAC .02, SPD .02, CMP .02, AGI .01, CAR .01 |
| RB | SPD .14, BCV .14, ELU .12, BTK .12, ACC .10, CAR .10, AGI .08, STR .05, CTH .05, SRR .03, PBP .02, AWR .02, STA .02, PBF .01 |
| WR | CTH .15, SPD .13, SRR .10, MRR .10, DRR .09, ACC .07, CIT .07, RLS .07, AGI .05, AWR .05, ELU .04, JMP .03, BTK .02, STR .02, CAR .01 |
| TE | CTH .12, RBP .10, SPD .08, RBF .08, CIT .07, SRR .07, MRR .07, STR .07, PBP .06, AWR .06, BTK .05, ACC .04, PBF .04, JMP .03, IMB .03, AGI .03 |
| OT | PBF .19, PBP .17, RBP .13, RBF .13, STR .12, AGI .07, AWR .07, ACC .04, DSC .04, IMB .02, STA .02 |
| OG | RBP .18, PBP .17, STR .15, PBF .12, RBF .12, AWR .07, IMB .06, AGI .04, DSC .04, ACC .03, STA .02 |
| C | PBP .16, RBP .15, RBF .14, PBF .13, STR .13, AWR .12, DSC .05, AGI .04, ACC .03, IMB .03, STA .02 |
| DE | FMV .17, PMV .15, BSH .10, SPD .10, ACC .10, STR .08, TAK .08, PUR .06, PRC .06, AGI .04, HIT .03, STA .03 |
| DT | PMV .17, BSH .17, STR .15, FMV .10, TAK .09, PRC .08, ACC .07, PUR .05, SPD .03, AGI .03, HIT .03, STA .03 |
| LB | TAK .14, PRC .13, PUR .10, BSH .10, ZCV .10, SPD .08, MCV .06, HIT .05, ACC .05, AGI .04, STR .04, PMV .03, FMV .03, AWR .03, STA .02 |
| CB | MCV .17, ZCV .14, SPD .14, BSK .09, ACC .08, AGI .08, PRS .07, TAK .06, PRC .06, JMP .04, PUR .03, AWR .02, STA .02 |
| S | ZCV .16, PRC .12, SPD .11, TAK .11, PUR .10, BSK .09, MCV .08, ACC .05, HIT .05, AGI .04, AWR .04, JMP .03, STA .02 |
| K | KAC .50, KPW .40, CMP .10 |
| P | KPW .50, KAC .40, CMP .10 |

### 4.2 OVRだけで強さが決まらない理由（設計上の保証）

1. **特殊能力はOVRに含めない**（カード上は別枠で表示）。
2. **赤能力**（§9）もOVRに含めない。OVR85でも「ザル手」なら重要な場面で落とす。
3. **プレースタイル**により、同じOVRでもチームのプレーブックとの適合が異なる（§6.2 スキーム適合度）。
4. **連携値・戦術理解度・疲労・調子**は試合で実効値を動かすが、OVRには出ない。
5. 重みは「平均的な役割」の重要度であり、特定の戦術（例：ディープショット中心）ではDAC・THP・DRRの価値がOVRの重み以上になる。

### 4.3 ★ランク（カードの格）

| ★ | OVR | 備考 |
|---|---|---|
| ★1 | 〜54 | |
| ★2 | 55〜64 | |
| ★3 | 65〜74 | 標準的な先発 |
| ★4 | 75〜84 | 主力 |
| ★5 | 85〜 | スター |
| ÉTOILE フレーム | — | レジェンダリー能力の保持者（星ランクとは別に特殊フレーム） |

### 4.4 実装メモ（T2-01）

- 表示ステータス（§3）・OVRの重み（§4.1）・ランク（§1）・★ランク（§4.3）は `content/ratings.json`（`RatingsSchema`：重みの合計1.00、グループの参照、帯の順序を検査）に置き、計算は `packages/core/src/players/ratings.ts`（`ovr`・`displayStats`・`rankOf`・`starsOf`）。エンジンは参照しない。
- ポジションとグループ：FB は RB、OLB・ILB は LB の重み・表示ステータスを使う。表示ステータスは OT・OG・C が OL、DE・DT が DL を共有。
- 丸めは四捨五入（0.5 は切り上げ）、1〜99 に収める。`ovr` は他のポジションでの値も出せる（ポジション適性の表示、T2-03）。
- K・P の表示名（日本語）は設計書にないので仮に付けた：キック力・キック精度・パント力・パント精度・平常心。
- ÉTOILE フレームはレジェンダリー能力の読み込み（T2-04・T2-07）の後に判定する。

---

## 5. ポジション適性とコンバート

### 5.1 適性値

各選手はポジションごとに適性 0〜100 を持つ（本職100）。出場スロットの適性に応じて、技術系・精神系の実効値にペナルティ：

```
positionFitMod = -0.12 × (100 - proficiency)     // 適性50 → -6、適性0 → -12
```
身体系（§2.0）にはかけない。スロットとポジションの対応：X・Z・SL・SR・S3 → WR、Y・Y2・Y3 → TE、LT・RT → OT、LG・RG → OG、DT_L・DT_R・NT・DL_L・DL_R → DT、OLB_L・OLB_R → OLB、ILB_L・ILB_R・MLB → ILB、CB1〜4 → CB、FS・SS → S。リターナー（KR・PR）は適性の補正なし（`packages/engine/src/team/types.ts` の `SLOT_POSITION`）。

### 5.2 初期適性の目安（本職 → 他ポジション）

| 本職 \ 先 | OT | OG | C | DE | DT | OLB | ILB | CB | S | WR | TE | RB | FB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OT | 100 | 80 | 55 | | | | | | | | 30 | | |
| OG | 70 | 100 | 70 | | 30 | | | | | | | | |
| C | 50 | 75 | 100 | | | | | | | | | | |
| DE | | | | 100 | 65 | 75 | 40 | | | | 25 | | |
| DT | | 30 | | 65 | 100 | 30 | | | | | | | |
| LB | | | | 50 | | 90 | 90 | | 50 | | 30 | | 40 |
| CB | | | | | | | | 100 | 65 | 30 | | | |
| S | | | | | | 40 | 45 | 60 | 100 | | | | |
| WR | | | | | | | | 30 | | 100 | 40 | 35 | |
| TE | 25 | | | 25 | | 30 | | | | 45 | 100 | | 60 |
| RB | | | | | | | | 20 | | 40 | | 100 | 70 |

空欄は0〜15（ほぼ不可）。QBは他ポジション10、他ポジションからQBは0。

選手のポジションは OLB と ILB に分ける（`03` §3.2）。表の「LB」行は、OLB・ILB それぞれの本職（100）から「もう一方のLB」への適性が90、他ポジションへの適性が行のとおり、と読む。

### 5.3 コンバート練習

練習メニュー「コンバート」：週あたり適性 +5（コーチの development と性格で ±2）。上限は「初期適性＋50」まで。

### 5.4 実装メモ（T2-03）

- 表は `content/positions.json`（`PositionsSchema`：本職は100）。`core/players/positions.ts` の `initialProficiency`（16ポジションすべての初期適性）と `convertStep`（コンバート練習の1週）。リーグのロスター（`leagueRoster`）は全員がこの初期適性を持つ。エンジンはデプスチャートが空いた枠を適性の高い順に埋めるので（`03` §11.8）、控えのいないポジションに入る選手が現実的になる。
- 試合のペナルティはエンジンの `positionFitPenalty`（`eff` の中で使用、表示にも使える）。
- 空欄は `blank`（0〜15）から乱数で決める（乱数がないときは中央の7）。
- **表にない行（仮に決めた値）**：FB 本職 → RB 65・TE 55（RB → FB 70 と TE → FB 60 の逆向きを少し下げた値）。K ↔ P は 40。
- コンバート練習のコーチ・性格の補正（±2）は引数で受け取る。コーチの development と性格は Phase 4 以降。

---

## 6. プレースタイル（アーキタイプ）とスキーム適合度

### 6.1 プレースタイル

表示ステータスのパターンから自動判定される**ラベル**（エンジンは参照しない＝二重計上しない）。用途は、①カードの説明、②スキーム適合度の算出、③能力の獲得傾向（§12）、④選手生成のテンプレート。

判定：各アーキタイプのテンプレートベクトル（表示ステータス6種の相対値）とのコサイン類似度が最大のもの。

| ポジション | アーキタイプ（コード：名称） | 特徴となる表示ステータス | 得意なプレー系統 |
|---|---|---|---|
| QB | `QB_POCKET`：パス特化型 | ACCURACY・POISE | クイック、インターミディエイト |
| | `QB_GUNSLINGER`：ロングパス型 | ARM・ACCURACY(深) | ディープショット、PA |
| | `QB_FIELD_GENERAL`：判断力型 | VISION・AWARENESS | オーディブル、プログレッション |
| | `QB_SCRAMBLER`：機動力型 | MOBILITY | ブーツ、スクランブル、QBラン |
| | `QB_BALANCED`：バランス型 | 偏りなし | 全般 |
| RB | `RB_POWER`：パワーバック | POWER | Power、Inside Zone、短い距離 |
| | `RB_ELUSIVE`：エルーシブバック | ELUSIVE・SPEED | Outside Zone、Toss |
| | `RB_RECEIVING`：レシービングバック | HANDS | スクリーン、チェックダウン |
| | `RB_WORKHORSE`：ワークホース | 全般＋スタミナ | 多キャリー |
| WR | `WR_SPEED_STAR`：Speed Star | SPEED | GO、POST |
| | `WR_POSSESSION`：Possession Receiver | CATCH・ROUTE | CURL、STICK、3rd down |
| | `WR_POWER`：Power Receiver | CONTEST・RELEASE | レッドゾーン、フェード |
| | `WR_ROUTE_RUNNER`：Tactical Route Runner | ROUTE・RELEASE | 対マン全般 |
| | `WR_SLOT`：Slot Weapon | RAC・ROUTE（短） | DRAG、SLANT、BUBBLE |
| TE | `TE_BLOCKING`：ブロッキングTE | BLOCK | ラン、MAX保護 |
| | `TE_RECEIVING`：レシービングTE | CATCH・ROUTE | SEAM、CROSS |
| | `TE_VERTICAL`：バーティカルTE | SPEED・CONTEST | SEAM、レッドゾーン |
| | `TE_HYBRID`：ハイブリッド | バランス | PA |
| OL | `OL_PASS_PRO`：パスプロテクター | PASS PRO・FOOTWORK | パス中心 |
| | `OL_ROAD_GRADER`：ロードグレーダー | RUN BLOCK（力）・STRENGTH | Power、GAP系 |
| | `OL_ZONE`：ゾーンブロッカー | RUN BLOCK（技）・FOOTWORK | Zone系 |
| DL | `DL_SPEED_RUSHER`：スピードラッシャー | FINESSE RUSH・BURST | 3rd down |
| | `DL_POWER_RUSHER`：パワーラッシャー | POWER RUSH・STRENGTH | 内側ラッシュ |
| | `DL_RUN_STUFFER`：ランストッパー | RUN STOP・STRENGTH | 1st/2nd down |
| | `DL_DISRUPTOR`：インテリア・ディスラプター | BURST・POWER RUSH | DTの貫通 |
| LB | `LB_RUN_STOPPER`：ランストッパー | RUN STOP・TACKLE | ボックス |
| | `LB_COVERAGE`：カバーLB | COVERAGE・RANGE | Nickel/Dime |
| | `LB_EDGE`：エッジLB（3-4 OLB） | PASS RUSH | ブリッツ |
| | `LB_MIKE`：フィールドジェネラル | IQ・TACKLE | 守備の要 |
| CB | `CB_MAN`：マン・ロックダウン | MAN・PRESS | Cover 1/0、2-Man |
| | `CB_ZONE`：ゾーンホーク | ZONE・BALL SKILLS | Cover 3/4 |
| | `CB_SLOT`：スロット専門 | MAN（短）・TACKLE | Nickel |
| S | `S_CENTER_FIELD`：センターフィールダー | RANGE・ZONE | シングルハイの中央 |
| | `S_BOX`：ボックスセーフティ | TACKLE・IQ | ラン支援 |
| | `S_HYBRID`：ハイブリッド | MAN・ZONE | TEのマンカバー |
| K/P | `K_POWER` / `K_ACCURATE` | POWER / ACCURACY | — |

### 6.2 スキーム適合度（指標のみ）

チームのプレーブックで各プレー系統が使われる頻度（コーチAIの期待コール率）× その系統で効く内部能力 から、選手ごとに「この戦術でどれだけ長所が活きるか」を0〜100で表示する。

```
fit(player, team) = Σ_family usage(team, family) × relevance(family, player.position) · normalized(player.attrs)
```
- **隠れたボーナスではない**（エンジンへの追加補正なし）。「同じOVRでもこのチームではこちらが活躍しそう」を判断するための予測指標。
- 例：Air Raid寄りのプレーブックでは、OVR85の機動力型QBより OVR82のロングパス型QB の方が適合度が高く表示される。

### 6.3 実装メモ（T2-02）

- **プレースタイル**（`content/archetypes.json`、`core/players/archetype.ts` の `archetype`）：表示ステータス6種を選手自身の平均からの差にしたベクトルと、各スタイルのテンプレート（相対値）のコサイン類似度が最大のもの。表示ステータスだけでは区別できない特徴（ロングパス型の深いパスの精度 `DAC`、ワークホースの `STA`、スロットWRの `SRR`、スロットCBの `AGI`、ロードグレーダーとゾーンブロッカーの `RBP`・`RBF`）は内部能力をテンプレートに直接書く。表示ステータスのばらつき（平均からの差の二乗平均の平方根）が `neutralRms`（2.5）未満なら、グループの中立スタイル（QB_BALANCED・RB_WORKHORSE・WR_ROUTE_RUNNER・TE_HYBRID・OL_ZONE・DL_RUN_STUFFER・LB_MIKE・CB_ZONE・S_HYBRID・K_ACCURATE）。テンプレートの値は【提案】の初期値。K と P はどちらも `K_POWER`・`K_ACCURATE`。
- **スキーム適合度**（`content/schemes.json`、`core/players/scheme-fit.ts` の `schemeUsage`・`schemeFit`）：
  - usage：そのチームのコーチAI（`callOffense`・`callDefense`）に、代表的な7つの状況（スナップの割合で重み付け）で各200回コールさせた割合。守備は相手の人員（11・12・21）ごとに、ブリッツ（BLITZ）、ブリッツなしのマン（MAN）、ゾーン（ZONE）の3系統。シード固定なので同じチームなら同じ値。
  - relevance：系統 × ポジション群ごとに、効く内部能力の重み（合計1.00、【提案】の初期値）。K・P はなし（適合度なし）。
  - 適合度 = clamp(round(50 ＋ `fitScale`（10）×（チームの usage での価値 − 既定のゲームプランでの価値）), 0, 100)、価値 = Σ usage × Σ 重み × 能力値（その選手に関係する系統だけで usage を正規化）。**比べる相手は「既定のゲームプランのチーム」**にした。OVR と比べると、全体に能力の高い選手ほど不利に見えるため（全能力88のQBは、どのスキームでも50）。
  - 「理由」として系統ごとの寄与（usage の差 ×（その系統の価値 − 既定での価値））を大きい順に返す。合計は価値の差に一致する。

---

## 7. 特殊能力システム

### 7.1 レアリティと枠

| レア | 色 | 方針 | 1選手の保持上限 | 初期付与率（新人1人あたりの目安） |
|---|---|---|---|---|
| Uncommon | 緑 | 狭い条件での小さな効果、または軽い挙動変化 | — | 45% |
| Rare | 青 | 特定分野で明確に優れる | — | 18% |
| Elite | 紫 | 試合の展開を変える挙動変化 | — | 4% |
| Legendary | 金 | 唯一無二の挙動。回数制限つき | **1** | 約0.5% |
| Negative（赤）【確定 D-05】 | 赤 | 弱点。克服可能 | 3 | 25% |

- 正能力の枠は**最大5**（基本4＋覚醒・ベテランで+1）。
- 金色は常に最強ではない：発動条件・回数制限・対抗手段を必ず持つ。
- 【方針】レアリティの色と名称はブリーフ案を採用。出現率・能力数は本表を初期値とする。

### 7.2 効果量のガイドライン

| レア | 数値型の上限目安 | 挙動型の例 | 目標の価値（A/Bテスト、`05` §4） |
|---|---|---|---|
| Uncommon | `ADD_ATTR` +3〜5 ／ ロジット +0.15〜0.25（狭い条件） | 投げ捨て傾向、2人目のタックル参加 | 対象プレーの成功率 +1〜3pt |
| Rare | +5〜8 ／ +0.25〜0.4 | 脱出判定の追加、注意配分の小移動 | +3〜6pt |
| Elite | +8〜12 ／ +0.4〜0.6 | チップブロックの強制、配球の変化、偽装 | +5〜10pt |
| Legendary | 数値は補助。主効果は挙動 | 1ドライブ1回の確定読み、ゲーム内で成長する効果 | 選手単体で勝率 +2〜5% |

**数値型の能力は条件を狭くする**（「常時+8」は作らない）。上位レアほど挙動変化型にする【原則3】。

- T2-10：ADD_ATTR は能力差の幅の外で、実効値にそのまま足す（`03` §5.2）。価値は `pnpm ability-ab` の「対象プレーの成功率」で測る。測定と調整の結果は `docs/calibration/T2-10.md`。

### 7.3 能力定義のデータ構造

```jsonc
// content/abilities/QB_FIELD_GENERAL.json
{
  "id": "QB_FIELD_GENERAL",
  "name": "Field General",
  "nameJa": "司令塔",
  "description": "守備の配置を読み、プレー前に最適な選択へ切り替える。",
  "rarity": "ELITE",
  "category": "POSITIVE",
  "positions": ["QB"],
  "hooks": ["PRE_SNAP_READ"],
  "conditions": [{ "type": "ON_FIELD" }],
  "effects": [
    { "op": "ADD_LOGIT", "check": "coverageRead", "value": 1.2 },
    { "op": "ADD_LOGIT", "check": "blitzRead", "value": 1.0 },
    { "op": "GRANT_OPTION", "option": "AUDIBLE_AUTHORITY" }
  ],
  "procChance": 1.0,
  "limits": null,
  "relatedAttrs": ["AWR", "RDP"],
  "appliesTo": ["PASS", "RUN"],
  "counters": [
    { "tag": "DISGUISE", "effect": "COVERAGE_ID -0.6" },
    { "ability": "S_DISGUISE", "effect": "COVERAGE_ID -0.5（加算）" }
  ],
  "ui": { "icon": "crown", "logTemplate": "【紫】{player}がカバレッジを見抜いた！ {from}→{to}へオーディブル" },
  "upgradeTo": "QB_MAESTRO",
  "acquisition": { "inspiration": { "attrs": { "AWR": 80, "RDP": 78 }, "stat": "seasonAudibleSuccess>=10" } },
  "mvp": true
}
```

- 条件（`conditions`）の語彙：`ON_FIELD`, `DOWN_IN`, `DISTANCE_GTE`, `FIELD_ZONE`, `CLUTCH`, `PLAYOFF`, `PERIOD`, `TRAILING`, `LEADING`, `TWO_MIN`, `ROUTE_CLASS`（THROW・CATCH ではそのプレーのルート、ROUTE_SEP では持ち主自身のルート。T2-10c）, `COVERAGE_TYPE`(MAN/ZONE), `ALIGNED`, `ENERGY_GTE`, `HURRIED`, `ON_RUN`, `TARGETED`, `CHEM_GTE`, `TEAMMATE_HAS_ABILITY`, `LAST_TACKLER`（持ち主がタックルの連鎖の最後のタックラー：ランの最終レベル、捕球後の最後のタックラー。T2-22）, `HOME_GAME`（持ち主のクラブがホーム。中立地は含まない。T7-25）, `SACKED_THIS_DRIVE`（持ち主がこのドライブでサックした。T7-25）。
- 共通ルール：**エネルギー50未満では身体系の能力（スピード・ラッシュ・突破系）は発動しない**。
- 同じ効果が重なる場合、同一 `check` への加算は合計で上限（ロジット ±1.0、ADD_ATTR ±15。マイナス側も同じ幅で止める。`balance.json` の `abilities`）。上限で止めるときは「選手ID → 能力ID」の順に足して、あふれた分を切る（`03` §5.4）。

#### 7.3.1 実装メモ（T2-04）

- **スキーマ**：`content/abilities/<ID>.json`（`AbilitySchema`、1能力1ファイル）。`check` はエンジンの `Prob` の名前（`catch`・`tackle`・`coverageRead`（上の例の旧 `COVERAGE_ID`）・`blitzRead`（旧 `BLITZ_ID`）など）で、`ADD_LOGIT` は19種、`REROLL` は6種（`catch`・`tackle`・`strip`・`fumble`・`release`・`fieldGoal`）に限る。効果に `hook` を付けると、その能力のフックのうちそこだけで効く。
- **窓口**：エンジンの `createAbilityProvider`（1試合に1つ。回数を数える）。`MatchSetup.abilityDefs` を渡すと試合が自分で作る。発動の順番：①保持者がそのフックの判定に加わっている（`involved`。なければ出場中、出場が分からない区切りのフックでは保持者全員）②条件をすべて満たす ③**身体系の能力**（`relatedAttrs` に身体系 `SPD ACC AGI STR JMP STA INJ` を含む）はエネルギー50未満なら発動しない ④回数制限（試合・前後半・ドライブ。同じプレーの中では1回と数える）⑤発動確率（1なら乱数を使わない）。①〜④は乱数の前に判定するので、発動しえない能力は試合に影響しない。
- **判定に加わる選手**：投球は QB と受け手、捕球は受け手と守備者、YAC・コンタクトはボール保持者とタックラー、ランの穴選びはボール保持者、キックはK・P、リターンはKR・PR。2人の判定（タックル・ファンブル・リリース・ストリップ・サックの仕上げ、T2-10d からブリッツのピックアップ）の `ADD_LOGIT` はその2人の能力だけを数える。
- **条件**：`FIELD_ZONE` は攻撃側のボール位置で OWN_DEEP（20以下）・MIDFIELD・RED_ZONE（80以上）・GOAL_LINE（95以上）。`TRAILING`・`LEADING` は保持者のチームの点差。`CHEM_GTE` は連携（T2-09）までは常に偽。`ON_FIELD`・`ALIGNED`・`TEAMMATE_HAS_ABILITY` は出場（ラインナップ）が分かるフックでだけ真になりうる。
- **挙動型のオペレーション**（語彙）：
  - `REROLL(check, ADVANTAGE|DISADVANTAGE)`：有利は外れたらもう一度（どちらかで成功）、不利は当たったらもう一度（両方で成功）。有利と不利は打ち消し合う。
  - `SHIFT_ATTENTION(SELF|SHORT|INTER|DEEP, v)`：ゾーンの注意配分（`03` §6.5.3）の重み。SELF は受け手の能力で、その受け手への注意の重みが 1＋v（おとり）。SHORT・INTER・DEEP は守備者の能力で、そのクラスのルートへの注意の重みが 1＋v。
  - `FORCE_ASSIGNMENT(CHIP)`：ラッシャーの能力。残っていて拾う相手のいない RB・TE が、そのラッシャーへのダブルチームに加わる。
  - `TRIGGER_EVENT(BREAKAWAY|STRIP)`：BREAKAWAY はボール保持者の能力で、タックルを1つかわせばそこでブレイクアウェイ。STRIP はタックラー・ラッシャーの能力で、ストリップ・ファンブルの判定が有利（`REROLL` と同じ）。
- **量の語彙（T2-10d）**：`ADD_YARDS(YAC_BASE, yd)` は捕球後の走りの基準（ルートの `yacBase`）に持ち主の分を足す（`yac.baseScale` を掛ける）。`ADD_TIME(FREE_ARRIVAL, s)` はフリーになったラッシャーの到達時刻に足す。`ADD_YARDS(BREAKAWAY, yd)` はボール保持者のブレイクアウェイの平均に足す（T2-22）。
- 発動した能力は、区切りのフックに加えて、そのプレーの解決の中で集めた分も `PlayRecord.abilities`・`MatchResult.abilityTriggers` に残る。

---

## 8. 特殊能力カタログ（初期実装版）

凡例：レア＝U(緑) / R(青) / E(紫) / L(金)。MVP＝Phase 2で最初に実装する50種（正能力47＋レジェンダリー3）。赤能力はMVPで4種（ザル手・ファンブル癖・本番に弱い・ガラスの体）。 MVP の列の「T2-22」は T2-22 で追加した Elite（§8.16）。

総数：正能力91、赤能力11、コンボ10。

### 8.1 QB（15）

| ID | 名称 | レア | MVP | フック | 条件 | 効果 | 制限 | 対抗手段 |
|---|---|---|---|---|---|---|---|---|
| QB_PRECISION | Precision Pass／精密射撃 | R | ○ | THROW | プレッシャーなし・ポケット内 | SAC・MAC +6、ボールの質のσ×0.85。**実装**：SAC・MAC +12（σは扱わない。T2-10） | — | プレッシャー（即時無効）、ブリッツ |
| QB_SURGEON | Surgeon／精密機械 | E | T2-22 | THROW | 同上 | SAC・MAC +8、DAC +4、σ×0.75。**実装**：SAC・MAC +15、DAC +6（§8.16） | — | 同上。Precisionの上位 |
| QB_CANNON | Cannon Arm／豪腕 | R | ○ | THROW | 空中15yd以上 | THP +8（射程+2.6yd、着弾分離+0.1）。**実装**：条件は ROUTE_CLASS INTER・DEEP。着弾分離 +0.1 はなし（§8.13） | — | ツーハイ守備の深いヘルプ |
| QB_MOONBALL | Moonball／ムーンボール | U | | THROW | GO/POST・分離0.5以上 | DAC +4 | — | 深いヘルプ |
| QB_QUICK_RELEASE | Quick Release／早撃ち | R | ○ | QB_READ, PRESSURE | 常時 | プレッシャー判定の猶予 -0.2s（ぎりぎりまで投げられる） | — | フリーラッシャー（猶予が足りない） |
| QB_FIELD_GENERAL | Field General／司令塔 | U（T2-16 で E から） | ○ | PRE_SNAP_READ | 常時 | カバレッジ識別 +1.2、ブリッツ識別 +1.0、オーディブル権 | — | 偽装、S_DISGUISE |
| QB_MAESTRO | Maestro／盤上の支配者 | **L** | ○ | PRE_SNAP_READ, QB_READ | 常時 | Field Generalの全効果＋**1ドライブ1回、カバレッジ識別が確定し、コーチ知識表で最善のチェックへ変更**。識別に成功したプレーは読み時間 -0.1s。**実装**：読み時間 −0.1s は毎プレー。S_DISGUISE が未実装なので格下げは起きない（§8.15） | 確定読みは1ドライブ1回 | S_DISGUISE保持者がいると確定読みが「+2.0ロジット」に格下げ |
| QB_ESCAPE | Escape Artist／脱出芸 | R | ○ | PRESSURE | プレッシャー到達 | 脱出ロジット +1.0、脱出後の延長 +0.3s。**実装**：脱出 +1.0 だけ。延長 +0.3s はなし（§8.13） | — | QBスパイ、DL_INTERIOR |
| QB_HOUDINI | Houdini／消える魔術師 | E | | PRESSURE | 各ハーフ最初のサック確定時 | サックを脱出成功に置換し、スクランブル・ドリル（分離の時間変化+0.4/s） | 1ハーフ1回 | QBスパイ |
| QB_POCKET_ROCK | Pocket Rock／不動のポケット | U | | PASS_RUSH | 常時 | プレッシャー到達 +0.06s | — | DL_BULL_RUSH（ポケット崩壊） |
| QB_GUNSLINGER | Gunslinger／強気の配球（両刃） | U | ○ | QB_READ, THROW | 常時 | 投げる閾値 -0.3、分離1.0未満への投球でボール質 +0.05。※狭い窓に投げるのでINTも増える。**実装**：投げる閾値 −0.2（`balance.qb.gunslingerBonus`） | — | Ball Hawk |
| QB_PA_ARTIST | Play-Action Artist／偽装の名手 | U（T2-16 で R から） | ○ | PRE_SNAP_READ | PAプレー | 守備の食いつきロジット +0.8。**実装**：フックは ROUTE_SEP（PA のプレーだけで読まれるので同じ挙動） | — | LB_RUN_DIAG、LB_GREEN_DOT |
| QB_TWO_MIN | Two-Minute Maestro／2分間の魔術師 | E | | QB_READ, THROW | TWO_MIN | 読み時間 -0.08s、SAC・MAC +6、コーチの時計判断 +20 | — | Cover 4・2-Manの深い守備 |
| QB_DUAL_THREAT | Dual Threat／二刀流 | R | ○ | PRESSURE, CONTACT | スクランブル・QBラン | ELU +6、守備がスパイを置かない場合スクランブル前方レーン +0.5。**実装**：フックは CONTACT（条件 ON_RUN）。SPD +6 がスクランブルの前方レーンの代わり。ELU とスパイの条件はなし | — | QBスパイ（守備は1人をカバーから外す必要＝副次効果） |
| QB_ICE | Ice in Veins／氷の心 | R | | THROW, QB_READ | CLUTCH | TUP +8、DEC +5 | — | — |

### 8.2 RB（10）

| ID | 名称 | レア | MVP | フック | 条件 | 効果 | 制限 | 対抗手段 |
|---|---|---|---|---|---|---|---|---|
| RB_BULLDOZER | Bulldozer／重戦車 | R | ○ | CONTACT | トラック選択時 | BTK +8、タックルされても倒れ込み +0.8yd。**実装**：倒れ込み +0.8yd はなし（§8.13） | — | LB_THUMPER、数的優位（ギャングタックル） |
| RB_ELUSIVE | Elusive Back／幻影 | R | ○ | CONTACT | 第1タックル・ジューク選択時 | ELU +10。**実装**：全レベルのタックルとパス後の YAC で ELU +10（ジュークは ELU を使う回避で表す） | — | S_LAST_LINE、PURの高い守備 |
| RB_ONE_CUT | One-Cut／一閃 | U | ○ | RUN_LANE | ゾーンラン | レーン選択ノイズ ×0.7、カットバックレーン +0.3。**実装**：ゾーンランの条件なし。全ランで BCV +9（§8.13） | — | 規律ある守備（PRC高） |
| RB_PATIENT | Patient Runner／待てる走り | U | | RUN_LANE | 常時 | 選んだレーン近傍の敗北ブロック1つを振り直す（ブロックが0.3s長く持つ） | 1プレー1回 | ペネトレーション |
| RB_HOME_RUN | Home Run Hitter／一発屋 | E | T2-22 | CONTACT | 第2レベル突破時 | ブレイクアウェイ平均 +8yd、追走による追いつき判定を守備不利で。**実装**：条件なし：全レベルのタックルとレシーブ後で BREAKAWAY +8・tackle −0.6（§8.16） | — | S_LAST_LINE |
| RB_WORKHORSE | Workhorse／鉄人 | R | ○ | FATIGUE, CONTACT | キャリー15回以上の第4Q | キャリー消耗 ×0.7、BTK・ELU +4。**実装**：第4Q（PERIOD ≥4）で BTK・ELU +4（§8.14） | — | 早い段階での大量リード（ランを使わなくなる） |
| RB_SECURITY | Ball Security／確保の鬼 | U | ○ | FUMBLE | 常時 | ファンブルロジット -0.8 | — | — |
| RB_SAFETY_VALVE | Safety Valve／頼れる出口 | U | | QB_READ, CATCH | チェックダウン | CTH +5、QBのチェックダウン閾値 -0.2、YAC +1 | — | LB_COVERAGE |
| RB_PICKUP | Blitz Pickup／ブロックの番人 | U | ○ | PASS_RUSH | 保護に残った時 | ブリッツピックアップ +1.0（T2-10d から本人が受け持つピックアップだけ） | — | LB_BLITZER |
| RB_BEAST_MODE | Beast Mode／野獣モード | **L** | | CONTACT | 第2レベル到達＋タックルを1回以上外した時 | **このプレーの残りのタックル判定すべてに守備側 -1.0ロジット**。発動時に実況で金色演出 | 1ハーフ1回 | 第3レベルに2人以上（Cover 2/4の厚い後方）、S_GUARDIAN |

### 8.3 WR（11）

| ID | 名称 | レア | MVP | フック | 条件 | 効果 | 制限 | 対抗手段 |
|---|---|---|---|---|---|---|---|---|
| WR_ROUTE_TECH | Route Technician／職人ルート | R | ○ | ROUTE_SEP | SHORT/INTER（T2-22 で実装を合わせた） | 対マン分離 +0.5、対ゾーンのAWR項 ×2。**実装**：マンの分離 +0.8（SHORT・INTER のとき）。ゾーンは同じ値（§8.13） | — | CB_SHUTDOWN |
| WR_SURE_HANDS | Sure Hands／吸着ハンド | R | ○ | CATCH | ボール質0.15以上 | 落球時に有利で振り直し、競り合い時 CTH +5。**実装**：TARGETED：catch +0.35、CIT +5。再判定はなし（T2-10） | — | S_ENFORCER |
| WR_GLUE | Glue Hands／魔法の手 | E | T2-22 | CATCH | 同上 | 捕球可能な球は落とさない（DROPを発生させない）、競り合い +0.5。**実装**：TARGETED：catch +0.6、CIT +10（§8.16） | — | 大きく外れた球は無理 |
| WR_DEEP_THREAT | Deep Threat／深淵の脅威 | U（T2-10d で R から。注意の移動は 1.2 にしても味方の成功 +1pt に届かない） | ○ | ROUTE_SEP | DEEPルート時 | **深いヘルプ守備者の注意を自分に引く**（SHIFT_ATTENTION SELF +0.6。T2-10c で 0.33 から。セーフティを引き付け、味方の中距離が空く）、DRR +4 | — | S_CENTER_FIELDER（無効化）、Cover 4 |
| WR_BURNER | Burner／光速 | U | ○ | ROUTE_SEP | DEEPルート | SPD +6、深いルートの分離 +0.5（「分離変化 ×1.5」の近似。T2-10c） | — | 深いヘルプ |
| WR_MOSSED | Jump Ball／空中戦の覇者 | E | | CATCH | 分離1.0未満 | 捕球判定を有利で振り直し、PDロジット -0.5 | — | CB_BALL_HAWK |
| WR_YAC | YAC Monster／捕って走る | R | ○ | YAC | 捕球後 | 第1タックラーのロジット -0.8（T2-10c で -0.5 から）、YAC基準 +3（`ADD_YARDS YAC_BASE`、T2-10d。+1 では本人の成功 +1pt にとどまった） | — | S_LAST_LINE、ゾーンの寄り |
| WR_SLOT | Slot Maestro／スロットの魔術師 | U | | ROUTE_SEP | スロット配置 | 対ゾーン +0.3yd、対マン quick +5 | — | CB_SLOT_SPEC |
| WR_RED_ZONE | Red Zone Threat／決め手 | U | ○ | CATCH, PLAY_CALL | RED/GOAL | CIT +6、レッドゾーンでの配球重み ×1.3。**実装**：CIT +6 だけ（コールの重みはなし、§8.13） | — | 2-Man |
| WR_SIDELINE | Sideline Artist／足技 | U | | CATCH | OUT/COMEBACK/CORNER | 捕球ロジット +0.3、狙ったアウトオブバウンズ成功 0.8 | — | — |
| WR_TAKEOVER | Takeover／独壇場 | **L** | ○ | ROUTE_SEP, PLAY_CALL | 後半・同点または負け | 自身のルート分離 +0.6、配球重み ×1.5。**捕球するたびに試合終了まで分離 +0.1（最大+0.5）＝試合中に「乗ってくる」**。**実装**：2-Man での半減はなし（§8.15）。PLAY_CALL ではベンチの保持者も対象になりうる（出場のチェックはプランの選手だけ） | 後半のみ | CB_SHUTDOWN／CB_LOCKDOWNのシャドー、2-Man（効果半減） |

### 8.4 TE（5）

| ID | 名称 | レア | MVP | フック | 条件 | 効果 | 制限 | 対抗手段 |
|---|---|---|---|---|---|---|---|---|
| TE_SEAM_BUSTER | Seam Buster／シーム破り | U（T2-14 で R から） | ○ | ROUTE_SEP | SEAM・シングルハイ | 中央ディープ守備の自分への注意 ×0.75、MRR・DRR +4。**実装**：条件 ROUTE_CLASS DEEP（T2-23）。注意の −0.25 はゾーンの守備全員から | — | ツーハイ |
| TE_INLINE | Inline Blocker／第六のOL | R | ○ | RUN_BLOCK, PASS_RUSH | ブロック時 | RBP・RBF +6、エッジへのチップでラッシュ勝利時間 +0.5s。**実装**：RUN_BLOCK だけ（§8.13） | — | — |
| TE_BLANKET | Security Blanket／安心毛布 | U | | QB_READ | QBが圧力下 | 自分への投球閾値 -0.3、CTH +4 | — | LB_COVERAGE |
| TE_MISMATCH | Mismatch／ミスマッチ | E | T2-22 | ROUTE_SEP, CATCH | マン | LBが相手なら分離 +0.8、Sが相手なら CIT +8。**実装**：TARGETED・MAN：CIT +12、catch +0.5、passDefense −0.5（§8.16） | — | S_HYBRID、ゾーン |
| TE_UNICORN | Unicorn／ユニコーン | **L** | | RUN_BLOCK, ROUTE_SEP | 同じ配置からのラン/PA | ランでは RBP・RBF +8 の完全なブロッカー、**同じ配置からのPAでは自身の分離 +1.0**（守備がランかパスか判別できない） | 1ドライブ2回まで | LB_RUN_DIAG、LB_MIND_READER |

### 8.5 OL（7）

| ID | 名称 | レア | MVP | フック | 条件 | 効果 | 制限 | 対抗手段 |
|---|---|---|---|---|---|---|---|---|
| OL_WALL | The Wall／鉄壁 | E | ○ | PASS_RUSH | 1対1 | 相手のエッジ -8（上限）、勝利時間の下限 2.0s。**実装**：BLOCK_HOLD +0.4、PBP・PBF +4（§8.14） | — | スタント（将来）、DL_SACK_QUEEN |
| OL_ANCHOR | Anchor／錨 | U（T2-10c で R から） | ○ | PASS_RUSH | パワーラッシュ相手 | PBP +8 | — | フィネス型ラッシャー |
| OL_MIRROR | Mirror Feet／鏡の足捌き | U（T2-10c で R から） | ○ | PASS_RUSH | フィネスラッシュ相手 | PBF +8 | — | パワー型ラッシャー |
| OL_ROAD_GRADER | Road Grader／地ならし | R | ○ | RUN_BLOCK | GAP/POWER | RBP +8、POAで勝つとレーン +0.2。**実装**：全ランで RBP +8（GAP・POWER では RBP の重みが大きいので効きやすい）。レーン +0.2 はなし | — | DL_RUN_STUFFER |
| OL_PULLER | Pulling Guard／機動ガード | U | | RUN_BLOCK | プル・リード | IMB +8 | — | LB_RUN_DIAG |
| OL_CAPTAIN | Line Captain／ライン司令 | E | | PASS_RUSH | ラッシャーがブロッカーより1人多い | 30%で割り当てを修正しフリーラッシャーを消す。ユニット全体のピックアップ +0.6 | — | 偽装ブリッツ |
| OL_FORTRESS | Fortress／要塞 | **L** | | PASS_RUSH, RUN_BLOCK | 出場中 | OL全員の相手エッジ -4、自分が加わるダブルチームは +1.5s（通常+1.0）。**ランでは1ドライブ1回、自分が関わるPOAのブロックが自動勝利** | 1ドライブ1回（ラン） | 外側のスピードラッシュ（自分から遠い側） |

### 8.6 DL（9）

| ID | 名称 | レア | MVP | フック | 条件 | 効果 | 制限 | 対抗手段 |
|---|---|---|---|---|---|---|---|---|
| DL_EDGE_THREAT | Edge Threat／刃のエッジ | R | ○ | PASS_RUSH | エッジから | **TE/RBが保護にいれば1人を自分へのチップに強制**（攻撃側のルートが1本減る）。チップできなければエッジ +5。**実装**：チップの強制と FMV +8 がいつも両方（エッジの条件なし、T2-10） | — | MAX保護、クイックパス |
| DL_SPEED_RUSH | Speed Rush／疾風ラッシュ | R | ○ | PASS_RUSH | フィネス選択時 | 到達時間 -0.15s、FMV +6。**実装**：FMV +4（T2-10b）。到達 −0.15s はフィネスに限らずすべてのラッシュ | — | OL_MIRROR、ドロー |
| DL_BULL_RUSH | Bull Rush／猛牛 | R | ○ | PASS_RUSH | パワー選択時 | PMV +6、勝利時にQBのポケット感覚の補正を無効化。**実装**：PMV +6 だけ（ポケット感覚の打ち消しはなし） | — | OL_ANCHOR |
| DL_INTERIOR | Interior Disruptor／内側の破壊者 | E | T2-22 | PASS_RUSH, RUN_BLOCK | DTとして2.0s未満で勝利 | QBのステップアップ不可・脱出ロジット -0.8、ランではペネトレーション率上昇。**実装**：DT だけ。条件なしで PMV・FMV +10、RUSH_WIN −0.3、CONTACT でペネトレーション +0.8（§8.16） | — | ダブルチーム、スクリーン |
| DL_RUN_STUFFER | Run Stuffer／ランの壁 | U | ○ | RUN_BLOCK | ラン | BSH +6、ダブルチームの攻撃側ボーナスを 0.9→0.5 に。**実装**：BSH +6 だけ（ダブルチームの補正はなし） | — | パス、カウンター |
| DL_STRIP | Strip Sack／ストリップ職人 | U | | PRESSURE | サック時 | ストリップロジット +0.8 | — | QBのボール保持（CAR）、クイックパス |
| DL_BATTED | Bat Down／はたき落とし | U | | THROW | 未到達ラッシャー・空中10yd未満 | 4%でパスを叩き落とす | — | ロールアウト、ブーツ |
| DL_MOTOR | Relentless／不屈のモーター | U | | FATIGUE, PASS_RUSH | 常時／第4Q | 消耗 ×0.75、第4Qエッジ +3 | — | — |
| DL_SACK_QUEEN | Sack Queen／サック女王 | **L** | ○ | PASS_RUSH | 3rd downまたは負けている時 | **このプレー、勝利時間の平均 -0.6s。1対1なら必ず勝つ。ダブルチームされた場合は、味方ラッシャー1人のエッジ +6**（引き付けて味方を活かす）。**実装**：味方のエッジ +6 はなし（§8.15） | 1ハーフ1回 | クイックパス、MAX保護、OL_WALL（「必ず勝つ」を「エッジ+12」に格下げ） |

### 8.7 LB（7）

| ID | 名称 | レア | MVP | フック | 条件 | 効果 | 制限 | 対抗手段 |
|---|---|---|---|---|---|---|---|---|
| LB_GREEN_DOT | Green Dot／守備の司令塔 | E（T2-16 で U に下げ、T2-22 で E に戻す） | ○ | PRE_SNAP_READ, CONTACT | 出場中 | 守備全員 PRC・ZCV・MCV +6（T2-22。T2-16 は +4）、本人のタックルを有利で振り直す（T2-22：いつも正しい位置にいる）、PAの食いつき -0.5、相手QBのカバレッジ識別 -0.6、相手のオーディブル時に50%でカバレッジを修正。**実装**：オーディブルへの修正はなし（§8.14・§8.16） | — | QB_MAESTRO |
| LB_THUMPER | Thumper／破壊のタックル | R | ○ | CONTACT | タックル時 | HIT +8、ファンブル誘発 +0.5、タックル +0.5（T2-14） | — | RB_SECURITY |
| LB_COVERAGE | Coverage Backer／カバーLB | R | ○ | ROUTE_SEP | RB/TE相手 | MCV・ZCV +6。**実装**：相手のポジションの条件なし：全レシーバーに MCV・ZCV +6 | — | TE_MISMATCH |
| LB_RANGE | Sideline-to-Sideline／縦横無尽 | U | | CONTACT | 常時 | PUR +6、2人目到達ボーナス +0.2 | — | — |
| LB_BLITZER | Blitz Specialist／ブリッツ職人 | U（T2-10d で R から） | ○ | PASS_RUSH | ブリッツ時 | ピックアップ判定 -0.8（本人を受け持つバックとの判定だけ）、フリー時の到達 -0.15s（`FREE_ARRIVAL`）、ラッシュ勝利 -0.5s（T2-10d。標準のプロテクションでは OLB のブリッツは OL が受け持ち、前の2つはほとんど起きない）。**実装**：ブリッツの条件なし：ラッシュに入れば RUSH_WIN −0.5（ピックアップと自由到達はブリッツのときだけ起きる） | — | RB_PICKUP、スクリーン |
| LB_RUN_DIAG | Run Diagnoser／読みの鬼 | U | | RUN_LANE | ラン | フィット品質 +0.2、COUNTER・DRAWのミスディレクション無効 | — | PA |
| LB_MIND_READER | Mind Reader／読心術（両刃） | **L** | | PRE_SNAP_READ | 1ドライブ1回、AIがラン/パスを予想 | **予想的中：ランなら自分は未ブロック扱いでPOAに完璧にフィット、パスなら中央の窓に飛び込み寄り +0.6・INT +0.06。予想外れ：そのプレーは自分の担当範囲が空になる** | 1ドライブ1回 | PA、ドロー、傾向を読ませないプレーコール（コーチの攻撃コール能力） |

### 8.8 CB（7）

| ID | 名称 | レア | MVP | フック | 条件 | 効果 | 制限 | 対抗手段 |
|---|---|---|---|---|---|---|---|---|
| CB_SHUTDOWN | Shutdown Corner／封殺 | E | ○ | ROUTE_SEP, QB_READ, PLAY_CALL | マン | 担当レシーバーの分離 -0.4、QBの知覚分離 -0.5（QBが避ける）、シャドー指定時は相手WR1への配球重み ×0.7。**実装**：ADD_SEP −0.8（T2-10）。マンの担当に加え、ゾーンでも近くのレシーバーに効く | — | WR_ROUTE_TECH、ラブ（メッシュ） |
| CB_LOCKDOWN | Lockdown／完全封鎖 | **L** | | ROUTE_SEP | マン | Shutdownの全効果＋**1ドライブ1回「アイランド」：担当レシーバーの着弾時分離を最大0.8に制限** | 1ドライブ1回 | ラブ、ゾーンに変えさせる攻撃（エンプティでの読み）、WR_TAKEOVER（相殺） |
| CB_PRESS_QUEEN | Press Queen／プレスの女王 | R | ○ | RELEASE | プレス | PRS +8、リリース敗北時の遅れ +0.2s。**実装**：PRS +12（T2-10）。リリースの遅れ +0.2s はなし | — | WR_ROUTE_TECH、スタック配置（将来） |
| CB_BALL_HAWK | Ball Hawk／嗅覚 | R | ○ | CATCH, ROUTE_SEP | PD時／ゾーン | INT確率 +0.08、ゾーンで隣接セルの責任度 +0.3（守備範囲が広い）。**実装**：CATCH で interception +0.5 だけ。隣のゾーンの責任度はなし | — | WR_SURE_HANDS |
| CB_ZONE_READER | Zone Reader／読み | U | | ROUTE_SEP | ゾーン | パターンマッチ +0.15、空中の寄り +0.2 | — | フラッド |
| CB_SLOT_SPEC | Nickel Specialist／スロットの番人 | U | | ROUTE_SEP, CONTACT | スロット配置 | MCV・ZCV +5、TAK +5 | — | WR_SLOT |
| CB_PICK_SIX | Pick-Six／一撃必殺 | R | | RETURN | INTリターン | リターンのブレイクアウェイ判定を有利で | — | — |

### 8.9 S（7）

| ID | 名称 | レア | MVP | フック | 条件 | 効果 | 制限 | 対抗手段 |
|---|---|---|---|---|---|---|---|---|
| S_CENTER_FIELDER | Center Fielder／中堅の番人 | E | ○ | ROUTE_SEP | 深い中央（D3M/D2） | 隣接ディープセルの責任度 +0.3、彼女の範囲のDEEPルート分離 -0.3、**WR_DEEP_THREATの注意移動を無効化**。**実装**：配置の条件なし。SHIFT DEEP +0.8、担当・近くのルートすべてに ADD_SEP −1.0（DEEP に限らない、§8.14） | — | フラッド、シーム2本 |
| S_ENFORCER | Enforcer／番犬 | U（T2-14 で R から） | ○ | CONTACT, CATCH | タックル・競り合い | HIT +8、自分が絡む競り合い捕球に -0.3、タックル +0.5（T2-14）。**実装**：守る捕球すべてで catch −0.5（競り合いに限らない、T2-10） | — | WR_GLUE |
| S_BOX | Box Safety／ボックスの守護者 | U | | RUN_LANE | ボックス内 | フィット品質 +0.2 | — | PA |
| S_ROBBER | Robber／ロバー | R | | ROUTE_SEP, CATCH | ROB役 | 中央INTERへの投球で空中の寄り +0.4、INT +0.05 | — | 深いパス |
| S_LAST_LINE | Last Line／最後の砦 | U | ○ | CONTACT | 最終レベルのタックラー（T2-22 で実装を合わせた） | タックルロジット +0.8（T2-22 で +0.5 から） | — | RB_HOME_RUN |
| S_DISGUISE | Disguise Master／偽装の達人 | E | | PRE_SNAP_READ | 出場中 | チームの偽装率 +25%、偽装時のQB識別にさらに -0.5、QB_MAESTROの確定読みを格下げ | — | QB_FIELD_GENERAL（相殺） |
| S_GUARDIAN | Guardian Angel／守護天使 | **L** | | CONTACT, CATCH | 出場中 | **1ハーフ1回、相手のブレイクアウェイを確定で止める**（第3レベルのタックル自動成功）。彼女の範囲への深いパスで INT +0.08 | 1ハーフ1回（タックル） | 彼女から遠いサイドへの攻撃 |

### 8.10 K / P（6）

| ID | 名称 | レア | MVP | フック | 効果 |
|---|---|---|---|---|---|
| K_BIG_LEG | Big Leg／大砲キック | R | ○ | KICK | FG射程 +5yd |
| K_ICE | Ice Veins／氷の脚 | R | ○ | KICK | clutchの重圧ペナルティ無効、clutch時ロジット +0.3 |
| K_AUTOMATIC | Automatic／ミスター確実 | E | T2-22 | KICK | 45yd以内のFG・PATでロジット +0.6 |
| K_LEGEND | Legendary Leg／伝説の脚 | **L** | | KICK | FG射程 +8yd、**決勝点になるFGでロジット +0.8**。1試合1回、射程を+5yd超えて挑戦できる |
| P_COFFIN | Coffin Corner／棺桶コーナー | R | ○ | KICK | ピン狙いの着地誤差 -2yd、タッチバック確率半減。**実装**：KAC +8、フェアキャッチ +0.3（§8.14） |
| P_HANG | Hang Time／滞空王 | U | | KICK | 滞空時間 +0.4s（リターン減・フェアキャッチ増） |

### 8.11 汎用（全ポジション）（7）

| ID | 名称 | レア | MVP | 効果 |
|---|---|---|---|---|
| GEN_CLUTCH | Clutch／勝負強さ | R | ○ | clutch状況で精神系 +5 |
| GEN_BIG_GAME | Big Game Player／大舞台 | E | | プレーオフで全実効値 +3（試合全体） |
| GEN_IRON | Iron Body／鉄の体 | U | ○ | 負傷率 ×0.6 |
| GEN_LEADER | Leader／主将の背中 | U（T2-14 で R から） | ○ | 後半に負けている時、同ユニットの味方の精神系 +4（T2-14 で +2 から。チームで1人分のみ有効）。試合外：チームの士気低下を緩和 |
| GEN_STAMINA | Endless Stamina／無尽蔵 | U | | 消耗 ×0.8 |
| GEN_FAST_LEARNER | Fast Learner／吸収力 | U | ○ | 練習経験値 ×1.2、戦術理解度の上昇 ×1.3（試合外のみ） |
| GEN_SPARK | Spark Plug／起爆剤 | U | | 自分がビッグプレー（20yd以上、サック、ターンオーバー）をした後3プレー、味方全員 +2 |

### 8.12 レジェンダリー能力は試合をどう変えるか（解説）

| 能力 | 典型的な発動場面 | 試合で起きること | 相手の対処 | ログでの見え方 |
|---|---|---|---|---|
| QB_MAESTRO | 3rd & 6、相手がCover 2に見せてCover 0ブリッツ | 確定読みでブリッツを看破 → ホットのスラントへチェック → フリーラッシャー到達前に投げてビッグゲイン | S_DISGUISE を持つセーフティを置く、確定読みを使った後のドライブで勝負する | 【金】Maestro ― 盤上を支配。Cover 0を見抜きスラントへ変更！ |
| RB_BEAST_MODE | 2nd & 4、ILBのタックルを外して第2レベルへ | 以降のタックルがすべて不利になり、Sを弾き飛ばしてロングゲイン／TD | Cover 2/4で後方に2人置く、S_GUARDIAN | 【金】Beast Mode ― 止まらない！ |
| WR_TAKEOVER | 第3Q、7点ビハインド | 配球が彼女に集中し、捕るたびに分離が伸びる。第4Qには誰も止められない状態に | CB_LOCKDOWNをシャドーに付ける、2-Manで上下から挟む | 【金】Takeover ― 試合を支配し始めた（分離 +0.3） |
| TE_UNICORN | 1st & 10、12人員シングルバック | 同じ見た目からランとPAが来るため、PAでLBが食いつくと彼女がシームで完全フリー | LB_MIND_READER、ボックスを増やさない守備 | 【金】Unicorn ― ランかパスか、誰にもわからない |
| OL_FORTRESS | 4th & 1、Power | 自分が加わるPOAのブロックが自動勝利 → 確実に1ヤード | 彼女から遠い側を攻める守備の配置 | 【金】Fortress ― 要塞が道を開く |
| DL_SACK_QUEEN | 3rd & 8、4人ラッシュ | 1対1なら確実にプレッシャー。ダブルチームなら逆サイドの味方が勝つ | クイックパス、MAX保護、OL_WALL | 【金】Sack Queen ― 女王が獲物を捕らえた！ |
| LB_MIND_READER | 2nd & 2 | 予想的中ならTFLかINT。外れれば大きく空く（両刃） | PA、ドロー、予測されにくいコール | 【金】Mind Reader ― 読み切った！／読みが外れた… |
| CB_LOCKDOWN | 相手のWR1との1対1 | 1ドライブ1回、そのWRへの投球がほぼ通らなくなる → QBは2番手以降へ | ラブ、エンプティでゾーンを強いる、WR_TAKEOVER | 【金】Lockdown ― アイランドに閉じ込めた |
| S_GUARDIAN | 相手RBが第3レベルを突破 | 確定タックルでTDを阻止 | 彼女から遠いサイドへ | 【金】Guardian Angel ― 最後の一線は越えさせない |
| K_LEGEND | 第4Q残り3秒、同点、58yd | 射程+8でも届かない距離に1回だけ挑戦でき、決勝FGはさらに有利 | 時間を残さない守備 | 【金】Legendary Leg ― 伝説の一蹴！ |

---

### 8.13 実装メモ（T2-05：数値型の U/R）

`content/abilities/` に MVP の数値型 Uncommon／Rare 31種を入れた。表の効果を今あるオペレーションで表し、表せない部分は次のように近づけた（初期値。T2-10 の A/B テストで調整する）。

- **`ADD_ATTR` は能力差の幅（`eff.spread` 0.13、`03` §5.2）の中に入る**ので、実効値への効果は「値 × 0.13」。数値型の能力は小さめに効く。（T2-10 で能力差の幅の外に出した。価値の物差しは `05` §4.1 の対象プレーの成功率）
- 条件に **`NOT`**（ある条件を満たさない）を加えた：精密射撃の「プレッシャーなし・ポケット内」＝ NOT HURRIED かつ NOT ON_RUN。
- `ADD_LOGIT` の対象にキックの判定（`fieldGoal`・`kickoffDeep`・`kickoffShort`・`onside`・`puntFairCatch`）を加えた。
- 近似：豪腕の「空中15yd以上」→ ROUTE_CLASS INTER・DEEP。早撃ちの「猶予 −0.2s」→ `ADD_TIME HURRY_WINDOW −0.2`。職人ルートの分離 → `ADD_SEP +0.4`（マン・ゾーンとも。ルートの種類は分離の場面では分からない）。吸着ハンド → 捕球の有利振り直し（TARGETED）＋ CIT +5。一閃 → BCV +9（レーン選択のノイズ ×0.7 相当）。捕って走る → タックル −0.8・YAC 基準 +3（T2-10d）。大砲キック「射程 +5yd」→ 敵陣20ydより手前の FG でロジット +0.6（射程は能力差の幅の中なので KPW では届かない）。氷の脚 → clutch の FG でロジット +0.4。プレスの女王 → PRS +8（リリース判定はカバレッジの中なので ROUTE_SEP のフック）。勝負強さ → clutch で精神系8種 +5（判定のある全フック）。
- 効果の一部（豪腕の分離 +0.1、重戦車の倒れ込み +0.8yd、職人ルートのゾーンでの AWR ×2、一閃のカットバック +0.3、レッドゾーンの配球重み、第六のOLのチップ、脱出芸の延長 +0.3s）は入れていない。
- T2-05 で表せなかった8種（QB_GUNSLINGER・QB_DUAL_THREAT・RB_WORKHORSE・CB_BALL_HAWK・P_COFFIN・GEN_IRON・GEN_LEADER・GEN_FAST_LEARNER）は、仕組みを足して T2-06 で入れた（§8.14）。
- ランの解決で、ボール保持者の能力値をその場面の修正子（RUN_LANE、CONTACT）で読むように直した（それまではプレー開始時の修正子なしの値だった）。

### 8.14 実装メモ（T2-06：挙動型と、T2-05 から回した能力）

MVP の正能力のうちレジェンダリー以外の残り16種を入れた（挙動型の R/E と、T2-05 で表せなかった8種）。これで正能力 47種がそろった（レジェンダリー3種は T2-07）。仕組みの追加：

- **チーム全体への効果**：効果に `"to": "TEAM"` を付けると、保持者と同じチームで出場中の全員に効く（守備の司令塔の PRC +4、主将の背中の精神系 +4）。同じ能力を持つ選手が何人いても、チームで1人分だけ数える。保持者が出場していれば、その判定に加わっていなくても効く。発動の記録（実況・`abilityTriggers`）は持ち主1人分（T2-17。それまでは効果を受けた味方全員の発動として記録していた）。
- **条件 `OPPONENT_HAS_ABILITY`**：相手チームの出場中の選手がその能力を持つ（対抗手段の表現）。深淵の脅威は、相手に中堅の番人がいると発動しない。
- **方針 `GUNSLINGER`**（強気の配球）：プランの「強気」と同じく投げる閾値を `qb.gunslingerBonus` 下げる。狭い窓に投げるというより、サックや投げ捨ての前に投げるようになる。「分離1.0未満への投球でボール質 +0.05」は、T2-14 から投球（`THROW`）の SAC・MAC・DAC +4 で近似する（投球の場面では分離で条件を分けられない。方針だけでは本人の価値が −0.5pt だった）。
- **時間 `BLOCK_HOLD`**（鉄壁）：ブロッカー側の能力でラッシュの勝利時間を延ばす。
- **フック `INJURY`**（鉄の体）：負傷の判定ごとに呼ぶ。T2-08 から負傷はロジットの判定 `injury` になり、鉄の体は ADD_LOGIT −0.51（約 ×0.6、§9.1）。
- **スクランブル**：QB の能力値を CONTACT の修正子（走りながら）で読むようにした（二刀流）。
- **`interception`** を ADD_LOGIT の対象に加えた（嗅覚 +0.5 ≒ INT確率 +0.08）。

近似：司令塔＝カバレッジ識別 +1.2・ブリッツ識別 +1.0・オーディブル権。深淵の脅威＝自分への注意の重み +0.33（他の受け手への注意 −0.25 相当）・DRR +4。シーム破り＝自分への注意の重み −0.25・MRR/DRR +4（シーム・シングルハイの条件は分離の場面では分からないので省略）。鉄壁＝保持時間 +0.4s・PBP/PBF +4（勝利時間の下限 2.0s は省略）。刃のエッジ＝チップの強制・FMV +5。守備の司令塔＝守備全員 PRC +4・ZCV/MCV +4（T2-16）・PA の食いつき −0.5・QBのカバレッジ識別 −0.3（オーディブル時の修正は省略）。封殺＝担当の分離 −0.4（QBの知覚の効果は省略）。中堅の番人＝深いルートへの注意の重み +0.8・分離 −1.0（T2-14。注意の重みは 0.8 より上げても変わらなかった）。鉄人＝第4Q以降 BTK/ELU +4（キャリー数と消耗は省略）。棺桶コーナー＝KAC +8・フェアキャッチ +0.3。吸収力＝試合では何もしない（`GRANT_OPTION FAST_LEARNER` を育成が読む予定）。

### 8.15 実装メモ（T2-07：レジェンダリー3種）

MVP のレジェンダリー（盤上の支配者・独壇場・サック女王）を入れた。これで MVP 50種がそろった。仕組みの追加：

- **効果ごとの条件と回数**（`when`・`limits`）：能力全体とは別に、その効果だけの条件と回数制限を書ける。盤上の支配者は司令塔の効果を毎プレー、確定読みだけ1ドライブ1回。
- **条件 `ANY`**：どれか1つを満たす（サック女王の「3rd down または負けている時」）。
- **`GRANT_OPTION CERTAIN_READ`**：プレスナップのカバレッジ識別を乱数なしで成功にする（ロジットの上限 ±1.0 では「確定」を表せないため）。相手に偽装の達人がいると確定読みは出ない（設計書の「+2.0ロジットに格下げ」は上限のため表せず、司令塔の効果だけが残る）。
- **`TRIGGER_EVENT SURE_WIN`**：1対1ならラッシュの勝利時間が最短（`rush.minWin`）。ダブルチームには効かない。相手に鉄壁がいると、代わりに PMV・FMV +12。
- **伸びる効果**（`grow`）：効果が一度出た後、保持者が捕球するたびに値が `onCatch` 増える（最大 `max`）。試合の窓口に、終わったプレーを知らせる `observe` を足した。独壇場の分離 +0.6（＋捕球ごとに +0.1、最大 +0.5）。
- **フック `PLAY_CALL`**：コーチがプレーを選ぶ前に呼ぶ。`GRANT_OPTION FEATURED` を受けた選手は、そのコールでゲームプランの主力（`featured`、最大2人）に入る（独壇場の配球重みの代わり）。
- **実況**：発動した能力は日本語名で、レジェンダリーは専用の金色の行（`ABILITY_LEGENDARY`「★金色の輝き★ {holder}の【{ability}】が発動！」など）で伝える。同じプレーで同じ選手の同じ能力は1回だけ。

省略：盤上の支配者の「識別に成功したプレーだけ読み時間 −0.1s」は毎プレーの −0.1s に、「コーチ知識表で最善のチェックへ変更」は確定読み＋オーディブル権（T1-16 の仕組み）に置き換えた。独壇場の 2-Man での半減、サック女王のダブルチーム時の味方へのエッジ +6 は入れていない。

### 8.16 実装メモ（T2-22：Elite の追加と攻守の釣り合い）

実装した能力のうち Elite の正能力は3種（鉄壁・封殺・中堅の番人）だけで、16ポジション中13ポジションに Elite がなかった。そのため生成のレア抽選で Elite が当たっても Rare に落ち、リーグの Elite 保持者は 3.9% だった（§12.3 の目標 10〜15%）。**ユーザーの判断**で、カタログの Elite のうち未実装のものを、Elite のないポジションに1つずつ入れた。LB は守備の司令塔を E に戻した。

| 能力 | ポジション | 実装（近似） | A/B（役割、目標 +5〜10pt） |
|---|---|---|---|
| QB_SURGEON 精密機械 | QB | 精密射撃と同じ条件（プレッシャーなし・ポケット内）で SAC・MAC +15、DAC +6。σ×0.75 は能力値で近似。精密射撃の上位（`upgradeTo`、同時には持たない） | +6.2（team） |
| RB_HOME_RUN 一発屋 | RB | ブレイクアウェイの平均 +8yd（`ADD_YARDS BREAKAWAY`）、タックル −0.6（「追いつき判定を守備不利で」の近似） | +7.3（team） |
| WR_GLUE 魔法の手 | WR・TE | 自分への投球で捕球ロジット +0.6・CIT +10。吸着ハンドの上位。「有利で振り直す」は +11.0pt と強すぎ、リーグの1試投も +0.13 上げたので、ロジットにした | +6.1（receiver） |
| TE_MISMATCH ミスマッチ | TE | 自分への投球かつマンのとき、CIT +12・捕球 +0.5・PD −0.5。「LB なら分離、S なら CIT」は、分離の場面でマン・ゾーンや相手が分からないため捕球の場面にまとめた | +5.4 ± 2.1（receiver） |
| DL_INTERIOR 内側の破壊者 | DT | ラッシュ PMV・FMV +10、勝利時間 −0.3s、ランのペネトレーション +0.8。DE にも付けるとサック率が +2.5pt 上がったので、設計書どおり DT のみ。QB の脱出 −0.8 はサック率を上げるだけで本人の価値に出なかったので入れていない | +5.9（rusher） |
| K_AUTOMATIC ミスター確実 | K | レッドゾーン・ゴール前（約37yd以内）の FG・PAT でロジット +0.6、有利で振り直し。「45yd 以内」はフィールドの区分で近似 | +4.0 ± 0.5（team、誤差の中） |
| LB_GREEN_DOT 守備の司令塔 | OLB・ILB | 守備全員 PRC・ZCV・MCV +6、本人のタックルを有利で振り直す、相手のカバレッジ識別 −0.6、PA の食いつき −0.5。T2-16 で守備全員への効果だけでは E に届かなかったので、本人の働き（タックル）を足した | +5.6（tackler） |

- 条件 `LAST_TACKLER` と量 `ADD_YARDS BREAKAWAY` を足した（§7.3）。ランのペネトレーションの能力ロジットは、その守備者本人の分だけを数えるようにした（それまで使う能力がなかった）。
- `pnpm ability-ab` の役割：守備で PASS_RUSH を持つ能力は rusher（内側の破壊者）。守備の司令塔は CONTACT を持つので tackler で測る。
- FB・P には Elite がないまま（カタログにない）。生成ではこの2つは Rare に落ちる。
- **攻守の釣り合い**（T2-15 で見つかった、能力による1試投・レッドゾーンの押し上げと長いランの押し下げ）：能力ごとに外して測ると（2シーズン）、職人ルート1つで1試投 +0.22・レッドゾーン +2.6pt。設計書の条件（SHORT/INTER）が実装に入っていなかったので合わせた（T2-05 では分離の場面でルートの種類が分からなかったが、T2-10c で ROUTE_CLASS が使えるようになっていた）。A/B は +3.7 → +5.8（R の幅の中）。最後の砦は、設計書の「最終レベルのタックラー」を実装に入れ（`LAST_TACKLER`）、タックル +0.5 → +0.8（A/B +0.7 ± 0.5）。記録は `docs/calibration/T2-22.md`。

### 8.17 実装メモ（T2-23：全能力の実装と設計書の総点検）

実装した65種（正能力56・赤4・コンボ5）を、この節の表と §9・§10 と照らした。レアは全部一致。食い違いの一覧と判断は `docs/calibration/T2-23.md`。表の「**実装**：」は、設計書の効果のうち実際に入っているもの。

- **エンジンの不具合（直した）**：1回の解決で複数のフックを読む場面（パスの QB_READ＋PRESSURE、YAC＋CONTACT、ランの CONTACT＋FUMBLE、キックの KICK＋RETURN）で、`hook` のない効果がフックの数だけ足されていた（ボールセキュリティのファンブル −0.8 が −1.6 →上限で −1.0 など）。同じ選手・能力・効果は1回だけにした（`03` §5.4、ENGINE_VERSION 0.12.0）。A/B は、影響を受ける15種のどれも、判定（レアの幅）が変わらなかった。
- **データを設計書に合わせた**：シーム破りに条件 ROUTE_CLASS DEEP（縦のルートのときだけ）。二刀流の ELU +6 は、読まれない場所（スクランブルの平均は SPD だけ）にあったので外した（挙動は変わらない）。
- **設計書を実装に合わせた**（T2-10 などのキャリブレーションで決めた値・近似。表の「実装」に書いた）：精密射撃・職人ルート・プレスの女王・刃のエッジ・疾風ラッシュ・吸着ハンド・封殺・番犬の値、条件のない一閃・幻影・カバーLB・ブリッツ職人（条件の語彙に「ゾーンラン」「最初の接触」「相手のポジション」「ブリッツ中」がない）、省いた副次効果（猛牛・ランの壁・地ならし・嗅覚）。
- **対象のポジション**：カタログの節より広いポジションに付けている能力がある（RB の能力は FB にも、捕球の能力は TE・RB にも、DE の能力は OLB にも、など。`content/abilities/*.json` の `positions` が正）。
- **残した課題**（後のタスクで）：PLAY_CALL のフックは出場の情報なしで集めるので、独壇場はベンチの保持者でも「主役」にできる（プランの選手の中だけに絞る）。ROUTE_SEP にはカバレッジの種類が渡らないので、封殺をマンだけに絞れない。KICK の TEAM 効果（リーダー）は保持者にしか届かない。`GRANT_OPTION FAST_LEARNER` は成長（T4-03）で読む。

### 8.18 実装メモ（T7-06：カタログの残り47種）

§8〜§10 のうち未実装だった47種（正能力35・赤7・コンボ5）を入れ、カタログの112種（正91・赤11・コンボ10）がそろった。新しい能力は `mvp: false`。生成は「レアを引いてから、そのレアの能力を一様に」なので、能力を足しても1人あたりの数・レアの割合は変わらない（U/R/E の正能力はコツも自動で持つ）。上位への線（`upgradeTo`）は足していない（30年のレジェンダリー数を変えないため。T7-01 で数を見て判断する）。

**エンジンに足した読み**（ENGINE_VERSION 0.15.0。黄金テストの値は変わらない）：
- **反則の能力ロジットは反則した本人の分だけ**：`falseStart` など7つの反則の判定名を ADD_LOGIT の対象にした。チームの反則（ディレイ）には能力が効かない。
- **`ADD_YARDS INT_RETURN`**：インターセプトのリターンに、奪った選手の RETURN フックのヤードを足す。
- **FATIGUE の STA**：`ADD_ATTR STA` を消耗の計算だけに使う（`03` §5.4）。×0.8 ≒ STA +40、×0.75 ≒ +50（STA 70 のとき）。

| 能力 | 実装（近似） |
|---|---|
| QB_MOONBALL | DEEP への投球で DAC +4 |
| QB_HOUDINI | 圧力の場面で脱出 +1.0（上限）・ELU +6、1ハーフ2回（「サックを脱出に置換」の近似） |
| QB_POCKET_ROCK | 圧力の到達 +0.06s（`ADD_TIME POCKET`）、PKT +4 |
| QB_TWO_MIN | TWO_MIN で読み時間 −0.08s、SAC・MAC +6。コーチの時計判断は省略 |
| QB_ICE | CLUTCH で TUP +8・DEC +5 |
| RB_PATIENT | BCV +3、ランブロック +0.1（A/B で +5.8 と高すぎたので半分に） |
| RB_SAFETY_VALVE | 自分への SHORT/SCREEN で CTH +5、YAC +1 |
| RB_BEAST_MODE | タックル −1.0（上限）・BTK +10、1ハーフ1回（「第2レベル・タックルを外した後」の条件は語彙にないので省略） |
| WR_MOSSED | 自分への投球で捕球を有利で振り直し、PD −0.5、CIT +8（「分離1.0未満」は省略） |
| WR_SLOT | SL・SR・S3 に並んだとき分離 +0.3・SRR +5（マン／ゾーンの別は ROUTE_SEP で読めないので両方） |
| WR_SIDELINE | INTER/DEEP の自分への投球で捕球 +0.3 |
| TE_BLANKET | QB が急かされた自分への投球で CTH・CIT +4 |
| TE_UNICORN | ラン RBP・RBF +8、分離 +1.0（1ドライブ2回）、PA の食いつき +0.4（「同じ配置から」は省略） |
| OL_PULLER | IMB +8 |
| OL_CAPTAIN | 出場中、チームのピックアップ +0.6、本人 AWR +4 |
| OL_FORTRESS | チームの PBP・PBF +4、本人のブロック保持 +0.5s、ランブロック +1.0（上限、1ドライブ1回。「自動勝利」の近似） |
| DL_STRIP | 圧力の場面でストリップ +0.8 |
| DL_BATTED | SHORT/SCREEN への投球で PD +0.2（「4%で叩き落とす」の近似） |
| DL_MOTOR | 消耗 STA +50（≒×0.75）、第4Q以降 FMV・PMV +3 |
| LB_RANGE | PUR +6、2人目の到達 +0.2 |
| LB_RUN_DIAG | PRC +6、ランブロックの場面で BSH +3 |
| LB_MIND_READER | 1ドライブ1回ずつ、ランで PRC +12・パスで INT +0.3。相手のカバレッジ識別 −0.4。両刃として PA の食いつき +0.3（「予想」の仕組みはないので省略） |
| CB_LOCKDOWN | 分離 −0.8（封殺と同じ）＋1ドライブ1回さらに −0.6。マンだけに絞れない（ROUTE_SEP にカバレッジの種類がない、§8.17） |
| CB_ZONE_READER | ZCV +6、ゾーンのとき INT +0.15 |
| CB_SLOT_SPEC | CB3・CB4 に並んだとき MCV・ZCV・TAK +5 |
| CB_PICK_SIX | INT のリターン +12yd（「ブレイクアウェイを有利で」の近似） |
| S_BOX | PRC +6（ランの読み）、TAK +4 |
| S_ROBBER | 中間への注意 +0.4、ZCV +8、分離 −0.2、INT +0.3 |
| S_DISGUISE | チームの相手のカバレッジ識別 −1.0（上限）・ブリッツ識別 −0.5、本人 ZCV・MCV +8・分離 −0.3。偽装率 +25% は省略。識別だけでは A/B が +1pt だったので本人のカバーを足した |
| S_GUARDIAN | 最後のタックラーでタックル +1.0（上限、1ハーフ1回）、DEEP への投球で INT +0.2 |
| K_LEGEND | FG +0.6、CLUTCH でさらに +0.4（合計は上限 1.0）、KPW +8 |
| P_HANG | フェアキャッチ +0.5 |
| GEN_BIG_GAME | プレーオフで48能力すべて +3 |
| GEN_STAMINA | 消耗 STA +40（≒×0.8） |
| GEN_SPARK | 25%の確率で、チームの精神系8種 +2（「ビッグプレーの後3プレー」の近似） |

A/B（`pnpm ability-ab`、200試合）：多くは目標の幅の中。幅を下回ったもの・測れないものは次のとおりで、T7-01 のバランスで扱う。S_DISGUISE（チーム +0.5pt、勝率 +4.8）・S_ROBBER（チーム −0.2pt）はチームの成功率に出にくい（S の能力に共通）。CB_PICK_SIX は INT が少なく測れない。CB_SLOT_SPEC・WR_SLOT は A/B の保持者が外側の先発なので発動しない。GEN_BIG_GAME はプレーオフ、GEN_STAMINA は消耗だけなので A/B では測れない（単体テストで確認）。

**リーグへの影響**（`pnpm league-sim --seasons 4`、main との比較）：試合の KPI は INT% 2.67 → 2.83（目標 1.8〜2.8 をわずかに超える。INT を足す能力の値を最初の案の半分にした後）、ホーム勝率 55.7 → 51.2（4シーズンでは誤差が大きい）の他は目標の中。能力の数は大きく動いた：週ごとのひらめきは能力ごとに抽選するので、ポジションの能力が増えるとひらめきが増え（294 → 約600/年）、positivePerStarter 2.15 → 2.59。生成では、これまでレジェンダリーのなかった7ポジションでレジェンダリーの抽選が落ちなくなり、legendaryCount 11 → 17。どちらも T7-01（コツの供給を下げる、レジェンダリー 8〜15）で直す。

### 8.19 主要キャラの固有能力（T7-12、ADR-011）

新しい主要キャラ6人は、それぞれ自分だけの能力を1つ持って始まる（キャラデータの `ability`）。能力のデータに `signature: true` を付け、**抽選・ひらめき・コツ・コーチの指導・上位能力への成長のどれにも出ない**（持てるのは本人だけ。lint で「固有能力はちょうど1人のキャラのもの」「固有能力に入る・出る上位化の線はない」を確かめる）。強さはレア相当。能力ごとの if 文はなく、フック点と修正子だけ（§7）。

| ID | 名前 | 持ち主 | フック | 効果 |
|---|---|---|---|---|
| SIG_NOBLESSE | ノブレス・オブリージュ | セラフィナ（S） | ROUTE_SEP・CATCH（深いルート） | 分離 −0.5、INT ロジット +0.3 |
| SIG_VEGAS_LIGHTS | ネオンの申し子 | ブリー（WR） | ROUTE_SEP・CATCH（短い・中くらいのルート） | 分離 +0.4、捕球ロジット +0.3 |
| SIG_TANGO_FEINT | 魅惑のステップ | イサベラ（OLB） | PASS_RUSH | FMV +10、ピックアップ −0.8、ラッシュ勝ち −0.5秒 |
| SIG_BLIND_SIDE | ブラインドサイドの盾 | ナオミ（OT） | PASS_RUSH | PBF +6、PBP +4、ブロック保持 +0.2秒 |
| SIG_WIDE_AWAKE | 目覚めた怪物 | ミラ（DT） | PASS_RUSH・CONTACT（追う展開か第4Q） | PMV +10、ラッシュ勝ち −0.25秒、突破ロジット +0.6 |
| SIG_SOFT_LANDING | ふんわり着地 | クララ（P） | KICK | KAC +5、フェアキャッチ・ロジット +0.45 |
| SIG_SPOTLIGHT | スポットライト | サニー（OLB、T7-25） | PASS_RUSH（第4Q接戦・3rd down・ホームのどれか）／守備の判断（このドライブで本人がサックした後） | PMV +8、ラッシュ勝ち −0.3秒／チームの AWR・PRC・DEC +4 |

- **実測（`pnpm ability-ab`、各300試合）**：Δ成功率（目標3〜6）はノブレス +0.3（深いルートだけで1試合0.8回。守備の分離は成功率に出にくい）、ネオン +5.4、魅惑のステップ +3.5、盾 +5.0、目覚めた怪物 +5.8、ふんわり着地 +1.7（チーム指標で ok）。ネオンは最初スロットの並びを条件にしたが、標準のロスターでは発動しなかったのでルートの種類に変えた。魅惑のステップは初めの値（+1.3）が弱かったので上げた。
- **スポットライト（T7-25）**：`pnpm ability-ab SIG_SPOTLIGHT`（400試合、中立地）で Δ成功率 +3.7（±0.7、目標3〜6）、発動 4.3回／試合。A/B は中立地なのでホームの条件は発動しない（実際の試合ではホームの半分の試合でさらに強くなる）。サック後のチームの判断の強化は、サックが1試合に数回なので小さい。
- 能力の枠が上限（`maxPositive`）のときは、抽選で付いた最後の能力と入れ替える。生成リーグの選手は持たないので、リーグの KPI は変わらない。

## 9. 赤（マイナス）能力【確定 D-05】

| ID | 名称 | 対象 | 効果 | 克服方法の例 |
|---|---|---|---|---|
| RED_BUTTERFINGERS | ザル手 | WR/TE/RB | 捕球可能な球の捕球ロジット -0.4 | 捕球ドリル＋コーチ（週5%） |
| RED_FUMBLER | ファンブル癖 | ボールキャリア | ファンブルロジット +0.7 | ボール保持ドリル |
| RED_CHOKER | 本番に弱い | 全 | clutch・プレーオフで精神系 -6 | キャラクターイベント、優勝経験 |
| RED_GLASS | ガラスの体 | 全 | 負傷率 ×1.7 | 医療施設Lv4以上で週3% |
| RED_PENALTY | 反則常習 | 全 | 反則率 ×1.8 | 規律の高いコーチ |
| RED_SLOW_START | スロースターター | 全 | 第1Qに全実効値 -4 | 練習 |
| RED_HAPPY_FEET | 浮き足立つ | QB | プレッシャー到達0.8s前から知覚ノイズ ×1.5、閾値 +0.3 | ポケットドリル |
| RED_TUNNEL | 一点凝視 | QB | 最初の2人しか読まずチェックダウンへ。1番目への投球時、ゾーンの寄り +0.3 | 読みのドリル |
| RED_GAMBLER | ギャンブラー（両刃） | CB/S | ゾーン時15%でルートに飛び込む。読みが当たればINT率上昇、外れれば自分の担当範囲が空になる | 性格イベント |
| RED_INCONSISTENT | ムラっ気 | 全 | 週ごとの調子の変動 ×1.6 | 士気の維持 |
| RED_ARM_TACKLER | 腕だけタックル | 守備 | タックルロジット -0.4 | タックルドリル |

---

### 9.1 実装メモ（T2-08）

MVP の赤能力4種（ザル手・ファンブル癖・本番に弱い・ガラスの体）を `content/abilities/RED_*.json` に入れた（D-05：導入する、ユーザー承認済み）。

- ザル手：自分が狙われた捕球のロジット −0.4。ファンブル癖：コンタクトのファンブル +0.7、サック時のストリップ +0.7（QB）。本番に弱い：clutch またはプレーオフで精神系8種 −6（条件 `ANY`）。ガラスの体：負傷のロジット +0.53。
- **負傷のロジット**：負傷判定を `injury` というロジットの判定にした（小さい確率では +0.53 ≒ ×1.7、−0.51 ≒ ×0.6）。ADD_ATTR INJ では上限 ±15 のため ×1.7・×0.6 に届かないので、鉄の体も ADD_LOGIT −0.51 に変えた（設計書どおり約 ×0.6）。
- 克服方法（練習・施設）は Phase 4 以降の育成で扱う。

T7-06 で残りの7種を入れた：反則常習（本人の反則7種のロジット +0.6 ≒ ×1.8）、スロースターター（第1Qに48能力 −4）、浮き足立つ（急かされる窓 +0.4s ＝0.8s 前から、DEC −6）、一点凝視（RDP −8、INT +0.2）、ギャンブラー（15%で、ゾーンなら INT +0.2、分離 +0.4）、ムラっ気（25%で精神系 −6。「週ごとの調子」の近似）、腕だけタックル（タックル −0.4）。

## 10. コンボ（能力シナジー）

両者が同時に出場し、条件を満たすと追加効果。**強力なコンボには必ず明確な対抗策がある**。

| ID | 名称 | 構成 | 条件 | 追加効果 | 対抗手段 |
|---|---|---|---|---|---|
| CMB_MOONSHOT | Moonshot／月への一投 | (QB_PRECISION or QB_CANNON) ＋ WR_DEEP_THREAT | 連携60以上、そのWRへのDEEPルート | ボールの質 +0.1、着弾分離 +0.3 | S_CENTER_FIELDER、ツーハイ |
| CMB_MIND_MELD | Mind Meld／以心伝心 | (QB_FIELD_GENERAL or QB_MAESTRO) ＋ WR_ROUTE_TECH | 連携70以上 | ホット・オーディブル先が彼女なら読み時間0、分離 +0.3 | S_DISGUISE |
| CMB_TWIN_TOWERS | Twin Towers／ツインタワー | TE_MISMATCH ＋ WR_MOSSED | RED/GOAL | 両者 CIT +6 | 2-Man、背の高いS（将来） |
| CMB_THUNDER | Thunder & Lightning／雷と稲妻 | RB_BULLDOZER ＋ RB_ELUSIVE（別人） | 両者が8キャリー以上 | 第4Q、両者の BTK・ELU +4、相手のランフィットPRC -3 | 大量リードされる（ランを使えない展開） |
| CMB_IRON_CURTAIN | Iron Curtain／鉄のカーテン | OL_WALL ＋ (OL_ANCHOR or OL_MIRROR) | 隣接ポジション | 2人の相手エッジ -3、2人の間をフリーにさせない | 逆サイドからのラッシュ |
| CMB_SACK_PARTY | Sack Party／サック祭り | DL_SPEED_RUSH ＋ DL_BULL_RUSH（別人） | 両者が1対1 | 2人目の到達 -0.3s（挟み撃ち） | クイックパス、スクリーン |
| CMB_NO_FLY | No Fly Zone／飛行禁止区域 | CB_SHUTDOWN ＋ S_CENTER_FIELDER | 同サイド | その側へのDEEP分離 -0.3、QBの深い閾値 +0.3 | 逆サイド・中距離 |
| CMB_PICK_SQUAD | Pick Squad／ピック部隊 | CB_BALL_HAWK ＋ S_ROBBER | 両者出場 | 両者 INT +0.04、一方のPDを20%でもう一方がINT | WR_SURE_HANDS |
| CMB_GROUND_POUND | Ground & Pound／地上戦 | RB_WORKHORSE ＋ OL_ROAD_GRADER | 第4Qリード時 | ランブロック +4、RB消耗 ×0.6 | ボックスを増やす守備 |
| CMB_CLUTCH_BATTERY | Clutch Battery／勝負師コンビ | (QB_ICE or GEN_CLUTCH のQB) ＋ K_ICE | 残り2分 | FG射程 +3yd、QB TUP +4 | 時間を残さない |

---

### 10.1 実装メモ（T2-08）

コンボは誰も「持たない」能力（`category: COMBO`、`combo.parts` に2つの部品のグループ、`combo.adjacent` で隣接の条件）。同じチームの出場中の**別々の2人**が、それぞれのグループの能力を持っていると発動し、効果は2人ともに出る。MVP として、部品がすべて MVP にあり連携（T2-09）を使わない3種を入れた。

| ID | 実装 |
|---|---|
| CMB_IRON_CURTAIN | 鉄壁＋（錨か鏡の足捌き）が OL で隣り合う：2人とも PBP・PBF +3（相手エッジ −3 の代わり） |
| CMB_SACK_PARTY | 疾風ラッシュ＋猛牛（別人）：2人ともラッシュの勝利時間 −0.15s（「2人目の到達 −0.3s」を2人に分けた） |
| CMB_NO_FLY | 封殺＋中堅の番人：2人とも分離 −0.15（両方の担当にかかる受け手は −0.3）。「同サイド」と「QBの深い閾値 +0.3」は省略 |

連携を使うもの（Moonshot・Mind Meld）と、まだ部品のないもの（Twin Towers・Pick Squad など）は T2-09 以降。

T7-06 で残りの5種を入れた。

| ID | 実装 |
|---|---|
| CMB_TWIN_TOWERS | ミスマッチ＋空中戦の覇者：レッドゾーン・ゴール前で2人とも CIT +6 |
| CMB_THUNDER | 重戦車＋幻影（別人）：第4Q以降、2人とも BTK・ELU +4（「8キャリー以上」と相手の PRC −3 は省略） |
| CMB_PICK_SQUAD | 嗅覚＋ロバー：2人とも INT +0.15（「PD を20%で INT に」の近似） |
| CMB_GROUND_POUND | 鉄人＋地ならし：第4Q以降のリードで2人とも RBP・RBF +4（RB の消耗 ×0.6 は省略） |
| CMB_CLUTCH_BATTERY | （氷の心か勝負強さ）＋氷の脚：残り2分で QB の TUP +4、FG +0.3（射程 +3yd の近似） |


## 11. 選手間連携（Chemistry）

【方針】ブリーフ §7.2 の連携をペア単位で実装する。

### 11.1 対象ペア

| ペア | 効く判定 |
|---|---|
| QB – WR/TE/RB（各受け手） | 投球精度（+0.06×連携、最大+6）、ルート準備時間（-0.002s×連携、最大-0.2s）、QBの知覚ノイズ（×(1-連携/400)） |
| 隣接OL（LT-LG、LG-C、C-RG、RG-RT） | 双方のパス・ランブロック +0.03×連携（最大+3）、ピックアップ +0.004×連携 |
| 隣接DL | スタント（将来拡張） |
| LB – LB | ランフィット品質 +0.0015×連携 |
| CB – S（同サイド） | ゾーンのパターンマッチ +0.0015×連携（最大+0.15） |

### 11.2 成長と減衰

```
試合：一緒に関連する役割で出場した1スナップごとに  gain = 0.15 × (1 - value/110)   （1試合で約+6〜10）
練習：同ユニットの練習で週 +2
学習ポイント（Team Development）：対象ユニットに +5（週の使用上限あり、`02` §10）
イベント：キャラクターイベントで +3〜10
減衰：一緒に出場しない週は -2（負傷・控え・移籍）
初期値：新しいチームメイト 20。移籍で離れたペアは値を保持し、再会時に復元（半分）
性格の相性：成長速度 ×0.75〜×1.25（`02` §11.3）
```

UIではユニット平均（例：「パス連携 B」「OL連携 C」）を表示し、詳細でペア一覧を見られる。

---

### 11.3 実装メモ（T2-09）

- **値**：`TeamSnapshot.chemistry`（ペアのキー → 0〜100）。チームが持たないとき（標準ロースター、テスト）はすべて 0 で、試合は今までと同じ。係数は `balance.json` の `chemistry`（と QB–受け手の精度の `throw.chemistryK` 0.06）。
- **効果**（エンジン、`team/chemistry.ts`）：能力値の点で書かれた効果は**能力差の幅（×0.13）の中**に入れる（能力の ADD_ATTR と同じ。§8.13）。
  - QB–受け手：投球精度 +0.06×連携（最大 +6 点、×0.13）、読みの先取り（アンティシペーション）+0.002s×連携（最大 +0.2s。ルート準備時間 −0.002s の代わり）、その受け手の分離の見え方のノイズ ×(1 − 連携/400)。
  - 隣接OL：隣の OL（デプスチャートの LT・LG・C・RG・RT の並び）との連携の平均 × 0.03（最大 +3 点、×0.13）をパス・ランのブロックに。ピックアップへの効果は入れていない。
  - LB–LB：出場中の他の LB との連携の平均 × 0.0015 をランフィットの質に。
  - CB–S：出場中の S（CB なら）／CB（S なら）との連携の平均 × 0.0015（最大 +0.15）をパターンマッチに。「同サイド」は分からないので全員の平均。
  - 隣接DL のスタントは将来。
- **条件 `CHEM_GTE`**：相手はコンボの相方、それ以外は投げた先の受け手、なければ同じ判定の味方。コンボ「月への一投」（精密射撃か豪腕＋深淵の脅威、連携60以上）・「以心伝心」（司令塔か盤上の支配者＋職人ルート、連携70以上）を加えた（どちらも受け手の分離 +0.3。投球の質・読み時間0・DEEP ルートの条件は省略）。コンボは条件を満たす最初の組で発動する。
- **効果は中心からの差（T2-15）**：上の効果はすべて `連携 − balance.chemistry.center`（50）に係数を掛ける（上限・下限は同じ幅）。50より上は上乗せ、下は差し引き。連携の記録がないチームは効果なし。連携はどの球団もシーズン中に伸びるので、0からの上乗せではリーグ全体の攻撃が底上げされていた（`docs/calibration/T2-15.md`）。係数はそのままなので、両端（連携0と100）の効果は旧来の最大の半分（投球精度 ±3、読みの先取り ±0.1s、OL のブロック ±1.5、パターンマッチ ±0.075）で、`accMax` などの上限には届かない。
- **成長と減衰**（core、`team/chemistry.ts`）：対象のペアは QB–RB/FB/WR/TE、OL どうし、LB どうし、CB–S。シーズンの最初は全ペアが `initial`（20）。ラン・パスのスナップで2人とも出場していれば gain × (1 − 値/110)（OL はデプスチャートで隣どうしのときだけ）。試合で一緒に出なかったペアは −2（1週1試合）。練習・学習ポイント・イベント・性格の相性・移籍時の保持は週の進行（Phase 4）で。
- シーズン（`runSeason`）は毎試合の前にチームの連携を渡し、試合後に更新する（`SeasonResult.chemistry`）。

## 12. 能力の獲得・成長・継承

【未決定→仮決定】ブリーフ §6.6 の各項目を以下で定める（継承は D-06 で導入に決定、ADR-006）。

| 経路 | 仕組み | 対象レア |
|---|---|---|
| ① 初期付与 | 選手生成時、OVR帯とアーキタイプの能力プールから抽選（§12.1） | U〜L |
| ② 閃き | 週ごと・試合後に、能力ごとの「閃き条件」（能力値の下限＋直近の実績）を満たすと確率で習得。練習の重点が合っていれば確率×1.5 | U〜E |
| ③ コーチ伝授 | ポジションコーチが「伝授可能能力」を持つ。4週間の特訓（学習ポイント消費）で成功率 40〜70%（コーチのdevelopment、Fast Learner） | U〜R（ヘッド級コーチはEまで） |
| ④ イベント | キャラクターの個別ストーリーの節目で固有能力を獲得 | R〜L |
| ⑤ 昇格ライン | 上位版への昇格条件（例：Precision Pass → Surgeon：SAC 85以上・シーズン成功率68%以上・300試投以上でシーズン終了時50%） | R→E、E→L |
| ⑥ 覚醒 | Elite保持者が「歴史的シーズン」（MVP・オールリーグ＋能力固有の条件）を達成すると、対応するレジェンダリーへ25%で覚醒 | E→L |
| ⑦ 継承【確定 D-06、ADR-006】 | 引退選手がコーチになり、自分の能力の1つを**1段階下のレア**で伝授できる（L→E版、E→R版） | — |

- **実装（T4-12）**：係数は `content/ability_growth.json`、計算は `packages/core/src/players/abilityGrowth.ts`、セーブとの間は `apps/desktop/src/worker/development.ts`（週の成長と O1 の処理の中）。
  - **判断：条件は能力ごとに書かず、共通の規則にした**（65種それぞれの「直近の実績」を決めると設計書にない大きな作業になるため）。能力の「水準」＝関連能力値（`relatedAttrs`）の平均。
  - ② 閃き：レギュラーシーズン・プレーオフ（とプレシーズン）の週ごとに、試合でユニットの最多スナップの半分以上に出た選手が、自分のポジションの U・R・E の正能力（持っていない、持っているラインの前後でない）を、水準が基準（U 68・R 72・E 76、T7-01）以上なら週の確率（U 0.2%・R 0.5%・E 0.4%、T7-01）で閃く（1週に1つまで、候補の ID 順に抽選）。その週の練習（チームのドリルか個人メニュー）が関連能力値を鍛えていれば ×1.5、30歳以上は身体系でない能力に ×1.5（§12.2）。正能力が5つなら閃かない。記録は `acquired_via = 'INSPIRATION'`。コツ（`02` §11.10、T6-11）があれば、その能力の確率に ×（1＋0.25×Lv）。
  - ⑤ 昇格：ラインは能力の `upgradeTo`（既存の精密射撃→精密機械・吸着ハンド→魔法の手に、**判断**で10本を足した：プレスの女王→封殺、猛牛→内側の破壊者（DT）、氷の脚→ミスター確実、幻影→一発屋、嗅覚→中堅の番人（S）、職人ルート→ミスマッチ（TE）、カバーLB→守備の司令塔、と E→L の精密機械→盤上の支配者、魔法の手→独壇場（WR）、内側の破壊者→サック女王。昇格先にそのポジションがない選手のラインはない。`content:lint` で「1段上のレア・共通のポジション」を確認）。O1 に前のシーズンで、昇格先の水準が R→E 75・E→L 78（T7-01）以上、出場 10・12試合以上なら 50%・5%（T7-01：E→L のラインを10本にしたので 20% → 10%。T22-07：AI のコツで条件を満たす Elite が増え、Legendary が目標の上に出たので 10% → 5%、`05` §7.2）。昇格した能力は置き換わる（`UPGRADE`）。
  - ⑥ 覚醒：Elite の E→L ラインで、前のシーズンに MVP・最優秀攻撃選手・最優秀守備選手・オールリーグ1stのどれかを取り、水準 76（T7-01）以上なら 25%（`AWAKENING`）。レジェンダリーは1人1つまで。昇格で上がったラインは覚醒の抽選をしない。
  - **T7-01：E→L のラインを7本足した**（盤石の封殺→ロックダウン（CB）、オートマチック→伝説の脚（K）、グリーンドット→読心術（LB）、鉄壁→要塞（OL）、一発屋→ビーストモード（RB）、センターフィールダー→守護神（S）、ミスマッチ→ユニコーン（TE））。**判断**：⑥の覚醒は「対応するレジェンダリーへ」で、Elite から上がる道があることが前提。それまでは E→L が3本（QB・WR・DL）だけで、残り7つの Legendary は新人（OVR 65 以上でしか出ない）からしか生まれず、生成リーグの初めの保持者が引退すると Legendary が 3〜4人まで減った（`docs/calibration/T7-01.md` の実験 E・F）。
  - **T7-01**：先発の OVR を 68.5〜71.5 に戻した（`05` §7.1）ので、水準の基準を2ずつ下げた（閃き・覚醒・身体系の喪失 U 68・R 72・E 76・L 78。R→E の昇格は 75 のまま：下げると Rare が 34% に減った）。E→L の昇格・覚醒の確率には Legendary のサーモスタットを掛ける（`05` §7.2）。
  - 進捗の表 `ability_progress`（`08`）は使わない（条件はその時の能力値・出場・表彰から毎回計算できるため）。
  - 知らせ：自チームの閃き・昇格・覚醒・喪失はダッシュボードに出る。選手詳細の「特殊能力」タブに「閃き候補」（水準が基準に近い順に5つ）と「昇格ライン」（水準・出場の達成度）。
  - 確率の水準は仮。リーグの定常状態（§12.3）は T4-14 の長期シミュレーションで合わせる（`05` §7.2 の監視）。1シーズンの実測（生成リーグ、O7〜翌 O1）：閃き 395・昇格 11、保持者の割合は L 0.3 → 0.3%、E 9.0 → 7.9%、R 37.4 → 36.7%、U 61.3 → 63.7%、赤 25.3%。E は上位のベテランの引退で減る分を埋めきれていない（閃きの確率より水準の基準が効いている）。T4-14 で多シーズンを見て直す。
- **実装（T4-11）**：引退してスタッフの市場に入った選手（`02` §8.6）は、自分の正能力それぞれを1段階下のレア（L→E、E→R、R→U）で「伝授できる能力」に持つ（`staff.teachable_json`、スタッフ画面に表示）。伝授の特訓（③）と、継承版の効果（同じ能力の効果を弱めた版）は T5-09 で作る。
- **実装（T5-09）**：コーチ伝授の特訓は学習ポイント（IT 200、`02` §10.6）で始める。`apps/desktop/src/worker/teaching.ts`、数値は `content/learning.json` の `uses.actions.COACH_TEACHING`。
  - 対象：自チームのコーチ（HC・OC・DC）が「伝授できる能力」（`teachable_json`、1段階下のレア）に持つ能力で、そのレアが U・R（HC は E まで）。選手は自チームの、その能力のポジションの選手で、まだ持っておらず、正能力が上限（5）未満。コーチ1人・選手1人につき同時に1つ。
  - 成功率：コーチの development が 40 → 90 で 40% → 70%（直線）、選手が Fast Learner（`GEN_FAST_LEARNER`）なら +5%、上限 70%。開始時に決めて記録する（`learning_programs`、`08`）。
  - 4週間（始めた週を含む）の最後の週の処理で抽選。それまでに選手かコーチがチームを離れた、選手が同じ能力を得た、正能力が上限になったときは失敗。成功すると `acquired_via = 'TEACHING'`・`inherited = 1` で持つ。知らせはダッシュボード（受け継いだ・実らなかった）。
  - **継承版の効果（⑦）**：エンジンは継承の能力を `ID~` として受け取り、その能力の修正子の値（`value`）に `balance.json` の `abilities.inheritedScale`（0.6）を掛ける（**判断**：能力のファイルを複製せず、1つの係数で「1段階下の版」を表す。レアの表示は伝授のレア）。発動の条件・回数・確率は元の能力と同じ。昇格・喪失は元の能力の規則のまま（継承の印は残る）。
  - **判断**：リーグの能力の割合（`05` §7.2）は継承版も元のレアで数える（自チームだけの経路で、数が小さいため）。

### 12.1 初期付与の分布（新人・自動生成選手）

| OVR帯 | 正能力の数（平均） | U | R | E | L |
|---|---|---|---|---|---|
| 〜54 | 0.5 | 90% | 10% | 0% | 0% |
| 55〜64 | 1.0 | 75% | 22% | 3% | 0% |
| 65〜74 | 1.5 | 60% | 32% | 7.5% | 0.5% |
| 75〜 | 2.2 | 45% | 38% | 14% | 3% |

（各能力の抽選時のレア分布。赤能力は全帯で25%、OVR75以上は15%）

- **実装（T2-11、`core/players/generate.ts` の `generatePlayer`、係数は `content/generation.json`）**：
  1. プレースタイルのテンプレート（`archetypes.json`）を1つ選び、表示ステータスのキーはその内訳の能力値へ、能力値コードはそのまま `styleAmp`（4）× 値を足す。
  2. 全能力値 = 目標OVR ＋ スタイルの差 ＋ ばらつき（標準偏差 `attrSd` 4）、40〜99。
  3. OVR合わせ：OVR が目標とずれた分を全能力値に足す（最大 `fitPasses` 回）。目標との差は ±1 以内。
  4. 能力：正能力の数は二項分布（最大 `maxPositive` 5、平均は上の表）。レアは上の表から抽選し、そのポジションにそのレアの能力がなければ1段下のレアから選ぶ（レジェンダリーは QB・WR・DL にしかないので、他のポジションの上位の割合は表より低くなる）。レジェンダリーは1人1つまで、同じ能力・昇格の前後の重複なし、コンボは付けない。重みは `max(0.25, 1 + 0.1 ×（能力の関連能力値の平均 − 全能力値の平均）)`（得意な能力値に合った能力が付きやすい）。赤能力は1つまで。
  5. プロフィール：名前（地域ごとの名前の表。架空の組み合わせ）、地域（US 82%、FR 8%、BE 4%、QC 6%＝フランス語話者18%、`05` §7.3）、新人の年齢 21〜23、身長・体重（ポジション別の平均と標準偏差）、利き腕（左10%）、成長タイプ（`02` §6.2 の割合）、潜在（S 3%・A 12%・B 30%・C 35%・D 15%・E 5%【提案】）、性格（8種同じ割合【提案】）、プレースタイルのラベル、肖像の種。
- リーグのロスター（`leagueRoster` に生成用のコンテンツを渡したとき。`runSeason` は渡す）：各選手の水準を目標OVRとして `generatePlayer` で作る（年齢 22〜32）。生成直後の分布は `docs/calibration/T2-11.md`。§12.3 の定常状態との差（レジェンダリー・Eliteが少ない）は、閃き・昇格・覚醒（Phase 4）で埋まる想定。T2-22 で Elite のないポジションに Elite を足し、生成リーグの Elite 保持者は 3.9 → 約9〜10%（FB・P は Rare に落ちる。§8.16）。

### 12.2 能力の喪失

シーズン終了時、身体系能力は要件を下回ると失われる（例：WR_BURNER は SPD 80 未満で喪失、DL_SPEED_RUSH は FMV 75 または ACC 75 未満で喪失）。ベテランは技術・精神系の能力を新たに得やすい（閃き確率：30歳以上で精神系×1.5）。

- **実装（T4-12）**：O1 の衰えの後、衰え開始年齢（`02` §6.2）を過ぎた選手の身体系能力（関連能力値に身体系を含む正能力）は、その身体系の能力値の平均がレアごとの要件（U 68・R 72・E 76・L 78、T7-01。`ability_growth.json` の `loss`）未満なら失う。**判断**：要件を能力ごとに書かず、レアで共通にした。衰えの前の若手は要件を下回っても失わない（生成時の能力が初年度に消えないように）。ベテランの閃き ×1.5 は「身体系でない能力」（技術・精神）に掛ける。

### 12.3 リーグ全体の目標分布（定常状態）

| 指標 | 目標 |
|---|---|
| レジェンダリー保持者 | リーグに8〜15人（D-20、ADR-007。32球団では約0.5〜1%） |
| Elite保持者 | 10〜15% |
| Rare保持者 | 35〜45% |
| 赤能力保持者 | 25〜35% |

- **計測（T4-14、`pnpm league-sim` 30シーズン、`docs/calibration/T4-14.md`）**：Legendary は約1%（目標 2〜4%）。Legendary は新人（OVR 65 以上でしか出ない）と覚醒（1年に0〜1人）からしか生まれず、サーモスタットで新人の率を倍にしても届かない。**確認が必要**：この表は8球団のときのもので、「2〜4%（約8〜15人）」は32球団（約1,470人）では人数と割合が合わない（2〜4% は30〜60人）。いまの約1%（約15人）は人数のほうには合う。どちらを目標にするかは未決定（`10` の D-20）。**T4-18**：D-20 で人数（8〜15人）に決まった。Rare・赤もサーモスタットの対象にした（`05` §7.2）。結果は `docs/calibration/T4-18.md`。

---

## 13. 対抗手段の整理

特殊能力が「並べれば勝てる」状態にならないための4つの層：

| 層 | 例 |
|---|---|
| ① スキーム | ツーハイでDeep Threatを抑える、クイックパスでSack Queenを空振りさせる、2-ManでTakeoverを挟む、偽装でField Generalを惑わす |
| ② 相手の能力 | Disguise Master ↔ Field General／Maestro、Center Fielder ↔ Deep Threat、The Wall ↔ Sack Queen、Route Technician ↔ Shutdown |
| ③ 状態 | エネルギー50未満で身体系無効、赤能力「本番に弱い」、調子 |
| ④ 回数制限 | レジェンダリーは1ドライブ／1ハーフ単位の回数制限 |

コーチAIは相手の主要能力を試合前のスカウティングで把握し、ゲームプランの「推奨対策」として提示する（`06` §4.6〜4.7）。GMが採用するかどうかを選ぶ。
