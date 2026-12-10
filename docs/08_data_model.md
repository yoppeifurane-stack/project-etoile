# 08 データベース・データ構造設計

> SQLite。アプリではRust（rusqlite）が実行し、TS側は `SqlExecutor` インターフェース経由で使う（`07` §3.3）。テスト・ツールでは `node:sqlite`。型はSQLiteの型（INTEGER/REAL/TEXT/BLOB）。
> 【仮決定】ゲーム進行は**セーブスロットごとのDB**、学習は**共通の `learning.db`**、ゲームコンテンツは**同梱JSON**。

---

## 1. 設計方針

| 方針 | 内容 |
|---|---|
| ID | 進行データは `INTEGER PRIMARY KEY`。コンテンツ参照（能力・プレー・フォーメーション・衣装・イベント）は安定した文字列コード（例：`QB_FIELD_GENERAL`） |
| ゲーム内時間 | `season_id` ＋ `turn_index`（シーズン内の通し番号0〜24）＋ `turn_code`（`O1`〜`PO2`）で表す。実時間は学習DBのみ |
| JSON列 | 構造が変わりやすい・検索しない値（ゲームプラン、寄与要因、推定値の幅）はJSON文字列。検索・集計する値は列にする |
| 正規化の程度 | 能力値は48列の横持ち（頻繁に全件読むため）。統計は列で持ち集計を速く |
| 整合性 | `PRAGMA foreign_keys = ON`。週進行は1トランザクション |
| コンテンツと進行の分離 | 能力定義・プレー定義はDBに入れない（JSONを版数付きで同梱）。DBはIDで参照するだけ |
| ユーザー画像 | 画像の台帳は全セーブ共通の `art.db`、選手とスロットの対応は各セーブのDB（`player_appearance`, `player_visual`, `player_visual_slots`）。定義は `11` §7.3。art.db にはほかに場面の写真（`scene_photos`、T13-03、`user_version` 2）と、アプリの中で取り込んだ素材（`user_assets`、AS-13、`user_version` 3。`12` §10）。勉強会の写真（`study_photos`、T17-01、`user_version` 4。`11` §13。T24-01 から段階5＝トレーニングの写真・段階6＝クリア画像も同じ表、`11` §14）。勉強会のボイスは `user_assets` の `kind = 'voice'`・`key = '<キャラ>_<場面>'`（T17-06。表は変えない）。art.db の移行は Rust が開くときの `CREATE TABLE IF NOT EXISTS`（足すだけ。今の表と行は変えない） |

---

## 2. 全体像（主要な関連）

```
leagues ─< conferences ─< divisions ─< teams ─< players ─1 player_attributes
                          │        ├─< player_abilities >─ (content: abilities)
                          │        ├─< contracts
                          │        ├─< chemistry（ペア）
                          │        ├─1 characters ─1 character_relationships
                          │        │              ├─< character_costumes >─ (content: costumes)
                          │        │              └─< character_event_log >─ (content: events)
                          │        └─< match_player_stats / player_season_stats / injuries / awards
                          ├─< staff
                          ├─< depth_charts / team_playbooks >─ (content: plays) / gameplans / training_plans
                          ├─< finance_ledger / facilities
                          └─< team_seasons
seasons ─< matches ─< match_plays / match_drives / match_team_stats / match_player_stats
seasons ─< draft_picks / awards / records
```

---

## 3. メタ・リーグ・チーム

```sql
CREATE TABLE save_meta (
  id               INTEGER PRIMARY KEY CHECK (id = 1),
  schema_version   INTEGER NOT NULL,
  content_version  TEXT    NOT NULL,
  engine_version   TEXT    NOT NULL,
  balance_version  TEXT    NOT NULL,
  master_seed      TEXT    NOT NULL,          -- 64bitを10進文字列で
  user_team_id     INTEGER NOT NULL REFERENCES teams(team_id),
  current_season_id INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index       INTEGER NOT NULL,          -- 0..30
  turn_code        TEXT    NOT NULL,          -- 'O1'..'O8','P1','W1'..'W18','PO1'..'PO4'（ADR-004）
  turn_stage       TEXT    NOT NULL,          -- 'PREP','PRE_MATCH','POST_MATCH'
  difficulty       TEXT    NOT NULL,
  ironman          INTEGER NOT NULL DEFAULT 0,
  settings_json    TEXT    NOT NULL,
  created_at       TEXT    NOT NULL,
  updated_at       TEXT    NOT NULL
);

CREATE TABLE leagues (
  league_id   INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  short_name  TEXT NOT NULL,
  founded_year INTEGER NOT NULL
);

CREATE TABLE conferences (                    -- ADR-004：2カンファレンス
  conference_id INTEGER PRIMARY KEY,
  league_id     INTEGER NOT NULL REFERENCES leagues(league_id),
  name          TEXT NOT NULL
);

CREATE TABLE divisions (                      -- 各カンファレンス4地区
  division_id   INTEGER PRIMARY KEY,
  conference_id INTEGER NOT NULL REFERENCES conferences(conference_id),
  name          TEXT NOT NULL
);

CREATE TABLE teams (
  team_id          INTEGER PRIMARY KEY,
  league_id        INTEGER NOT NULL REFERENCES leagues(league_id),
  division_id      INTEGER NOT NULL REFERENCES divisions(division_id),
  city             TEXT NOT NULL,
  nickname         TEXT NOT NULL,
  abbr             TEXT NOT NULL UNIQUE,
  color_primary    TEXT NOT NULL,
  color_secondary  TEXT NOT NULL,
  logo_asset       TEXT,
  is_main          INTEGER NOT NULL DEFAULT 0,        -- 主要8球団（ADR-004）
  is_user          INTEGER NOT NULL DEFAULT 0,
  ai_mode          TEXT NOT NULL DEFAULT 'BALANCED',  -- CONTEND / MIDDLE / REBUILD（T4-15、O1 に決める）
  ai_mode_since    INTEGER,                           -- その方針になった年（T4-15、migration 0016）
  market_size      INTEGER NOT NULL,                  -- 1..5
  popularity       INTEGER NOT NULL,                  -- 0..100
  cash_m           REAL    NOT NULL,
  offense_identity TEXT    NOT NULL,
  defense_identity TEXT    NOT NULL,
  scheme_fam_off   REAL    NOT NULL DEFAULT 50,
  scheme_fam_def   REAL    NOT NULL DEFAULT 50,
  stadium_capacity INTEGER NOT NULL
);

CREATE TABLE seasons (
  season_id         INTEGER PRIMARY KEY,
  league_id         INTEGER NOT NULL REFERENCES leagues(league_id),
  year              INTEGER NOT NULL,
  salary_cap_m      REAL    NOT NULL,
  cap_floor_m       REAL    NOT NULL,
  champion_team_id  INTEGER REFERENCES teams(team_id),
  runner_up_team_id INTEGER REFERENCES teams(team_id),
  summary_ja        TEXT,
  UNIQUE (league_id, year)
);
```

---

## 4. 選手・能力値・特殊能力・連携

```sql
CREATE TABLE players (
  player_id        INTEGER PRIMARY KEY,
  first_name       TEXT NOT NULL,
  last_name        TEXT NOT NULL,
  birth_year       INTEGER NOT NULL,          -- 年齢 = season.year - birth_year
  hometown         TEXT,
  region           TEXT NOT NULL,             -- 'US','FR','BE','QC',...
  native_lang      TEXT NOT NULL DEFAULT 'en',
  height_cm        INTEGER NOT NULL,
  weight_kg        INTEGER NOT NULL,
  handedness       TEXT NOT NULL DEFAULT 'R',
  position         TEXT NOT NULL,             -- QB,RB,FB,WR,TE,OT,OG,C,DE,DT,LB,CB,S,K,P
  archetype        TEXT NOT NULL,             -- 判定結果のキャッシュ（04 §6.1）
  status           TEXT NOT NULL,             -- ACTIVE / PRACTICE / FA / PROSPECT / RETIRED / STAFF
  team_id          INTEGER REFERENCES teams(team_id),
  jersey_no        INTEGER,
  growth_type      TEXT NOT NULL,             -- EARLY / NORMAL / LATE / LASTING（隠し）
  potential_grade  TEXT NOT NULL,             -- S..E（隠し・真値）
  personality      TEXT NOT NULL,
  condition        INTEGER NOT NULL DEFAULT 3,  -- 1..5
  season_fatigue   REAL    NOT NULL DEFAULT 0,
  morale           INTEGER NOT NULL DEFAULT 60,
  popularity       INTEGER NOT NULL DEFAULT 10,
  is_unique        INTEGER NOT NULL DEFAULT 0,
  draft_season_id  INTEGER REFERENCES seasons(season_id),
  draft_round      INTEGER,
  draft_pick       INTEGER,
  draft_team_id    INTEGER REFERENCES teams(team_id),
  created_season_id INTEGER REFERENCES seasons(season_id),
  retired_season_id INTEGER REFERENCES seasons(season_id),
  portrait_seed    INTEGER NOT NULL,          -- 自動生成肖像の再現用
  portrait_json    TEXT                       -- パーツ選択（固有キャラはNULLで art_key を使う）
);
CREATE INDEX idx_players_team_status ON players(team_id, status);
CREATE INDEX idx_players_status_pos  ON players(status, position);

-- 内部詳細能力48種（04 §2）。横持ち。
CREATE TABLE player_attributes (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  SPD INTEGER NOT NULL, ACC INTEGER NOT NULL, AGI INTEGER NOT NULL, STR INTEGER NOT NULL,
  JMP INTEGER NOT NULL, STA INTEGER NOT NULL, INJ INTEGER NOT NULL,
  AWR INTEGER NOT NULL, PRC INTEGER NOT NULL, CMP INTEGER NOT NULL, DSC INTEGER NOT NULL,
  BCV INTEGER NOT NULL, ELU INTEGER NOT NULL, BTK INTEGER NOT NULL, CAR INTEGER NOT NULL,
  CTH INTEGER NOT NULL, CIT INTEGER NOT NULL, SRR INTEGER NOT NULL, MRR INTEGER NOT NULL,
  DRR INTEGER NOT NULL, RLS INTEGER NOT NULL,
  THP INTEGER NOT NULL, SAC INTEGER NOT NULL, MAC INTEGER NOT NULL, DAC INTEGER NOT NULL,
  TUP INTEGER NOT NULL, TOR INTEGER NOT NULL, PAC INTEGER NOT NULL, PKT INTEGER NOT NULL,
  DEC INTEGER NOT NULL, RDP INTEGER NOT NULL,
  PBP INTEGER NOT NULL, PBF INTEGER NOT NULL, RBP INTEGER NOT NULL, RBF INTEGER NOT NULL, IMB INTEGER NOT NULL,
  TAK INTEGER NOT NULL, HIT INTEGER NOT NULL, PUR INTEGER NOT NULL, BSH INTEGER NOT NULL,
  PMV INTEGER NOT NULL, FMV INTEGER NOT NULL, MCV INTEGER NOT NULL, ZCV INTEGER NOT NULL,
  PRS INTEGER NOT NULL, BSK INTEGER NOT NULL,
  KPW INTEGER NOT NULL, KAC INTEGER NOT NULL,
  ovr INTEGER NOT NULL,                     -- キャッシュ（ポジションのOVR式で再計算）
  updated_turn_index INTEGER NOT NULL
);

-- 潜在上限（隠し）と経験値
CREATE TABLE player_attribute_caps (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  caps_json TEXT NOT NULL                  -- {"SPD":88,"ACC":90,...}
);
CREATE TABLE player_attribute_exp (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  exp_json  TEXT NOT NULL                  -- {"SPD":43.5,...}
);

CREATE TABLE player_position_fit (
  player_id   INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  position    TEXT    NOT NULL,
  proficiency INTEGER NOT NULL,             -- 0..100
  PRIMARY KEY (player_id, position)
);

-- 能力値の推移（O1とレギュラーシーズン終了時のスナップショット）
CREATE TABLE player_attribute_history (
  player_id  INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_code  TEXT    NOT NULL,
  attrs_json TEXT    NOT NULL,
  ovr        INTEGER NOT NULL,
  PRIMARY KEY (player_id, season_id, turn_code)
);

-- 保持している特殊能力（定義は content/abilities/*.json）
CREATE TABLE player_abilities (
  player_id         INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  ability_id        TEXT    NOT NULL,
  slot              INTEGER NOT NULL,       -- 正能力 1..5、赤能力 101..103
  acquired_season_id INTEGER REFERENCES seasons(season_id),
  acquired_via      TEXT    NOT NULL,       -- INITIAL/INSPIRATION/TEACHING/EVENT/UPGRADE/AWAKENING
  inherited         INTEGER NOT NULL DEFAULT 0, -- 1＝コーチの伝授（継承版。効果×abilities.inheritedScale、T5-09）
  PRIMARY KEY (player_id, ability_id)
);

-- 閃き・昇格・覚醒の条件の進捗
CREATE TABLE ability_progress (
  player_id     INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  ability_id    TEXT    NOT NULL,
  progress_json TEXT    NOT NULL,
  PRIMARY KEY (player_id, ability_id)
);

-- 能力の発動記録（シーズン集計。バランス分析とUI表示）
CREATE TABLE ability_trigger_stats (
  season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  player_id  INTEGER NOT NULL REFERENCES players(player_id),
  ability_id TEXT    NOT NULL,
  triggers   INTEGER NOT NULL DEFAULT 0,
  logit_sum  REAL    NOT NULL DEFAULT 0,
  epa_sum    REAL    NOT NULL DEFAULT 0,
  PRIMARY KEY (season_id, player_id, ability_id)
);

-- 選手間連携（04 §11）
CREATE TABLE chemistry (
  player_a_id INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  player_b_id INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL,             -- PASS / OL / DL / LB / DB
  value       REAL    NOT NULL,             -- 0..100
  updated_turn_index INTEGER NOT NULL,
  CHECK (player_a_id < player_b_id),
  PRIMARY KEY (player_a_id, player_b_id, kind)
);
```

**ルール**：スカウト情報（他球団からの見え方）は `scouting_knowledge`（§7）にあり、`players` の隠し列（growth_type, potential_grade, caps）はUIへ直接渡さない。UI用のDTOは「チームごとの知識レベル」でフィルタして生成する。

---

## 5. 試合・プレー・統計

```sql
CREATE TABLE matches (
  match_id        INTEGER PRIMARY KEY,
  season_id       INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_code       TEXT    NOT NULL,
  kind            TEXT    NOT NULL,         -- PRESEASON / REGULAR / PLAYOFF / FINAL
  home_team_id    INTEGER NOT NULL REFERENCES teams(team_id),
  away_team_id    INTEGER NOT NULL REFERENCES teams(team_id),
  neutral         INTEGER NOT NULL DEFAULT 0,
  status          TEXT    NOT NULL,         -- SCHEDULED / IN_PROGRESS / FINAL
  seed            TEXT    NOT NULL,
  engine_version  TEXT,
  content_version TEXT,
  balance_version TEXT,
  home_score      INTEGER,
  away_score      INTEGER,
  overtime        INTEGER,
  result_checksum TEXT,
  halftime_state_json TEXT                  -- 自チーム試合のハーフタイム一時停止用
);
CREATE INDEX idx_matches_season_turn ON matches(season_id, turn_code);

-- 再現用の入力スナップショット（当シーズン分のみ保持）
CREATE TABLE match_setup_snapshots (
  match_id   INTEGER PRIMARY KEY REFERENCES matches(match_id) ON DELETE CASCADE,
  setup_blob BLOB NOT NULL                  -- MatchSetup をJSON→圧縮
);

-- 表示・分析用の全プレー記録（03 §13.1）
CREATE TABLE match_plays (
  match_id        INTEGER NOT NULL REFERENCES matches(match_id) ON DELETE CASCADE,
  play_no         INTEGER NOT NULL,
  period          INTEGER NOT NULL,
  clock_sec       INTEGER NOT NULL,
  offense_team_id INTEGER NOT NULL REFERENCES teams(team_id),
  down            INTEGER,
  distance        INTEGER,
  ball_on         INTEGER NOT NULL,
  off_formation   TEXT,
  off_play        TEXT,
  audible_play    TEXT,
  def_front       TEXT,
  def_coverage    TEXT,
  def_blitz       TEXT,
  disguised_as    TEXT,
  result_type     TEXT    NOT NULL,         -- RUN/PASS_CMP/PASS_INC/SACK/INT/FUMBLE/PUNT/FG/XP/2PT/KICKOFF/PENALTY/KNEEL/SPIKE
  yards           INTEGER NOT NULL DEFAULT 0,
  first_down      INTEGER NOT NULL DEFAULT 0,
  score_type      TEXT,
  turnover_type   TEXT,
  passer_id       INTEGER, target_id INTEGER, carrier_id INTEGER,
  defender_id     INTEGER, pressurer_id INTEGER,
  tacklers_json   TEXT,
  key_factors_json TEXT,                    -- [{"label":"分離","logit":0.9},...]
  probs_json      TEXT,
  abilities_json  TEXT,
  epa             REAL,
  text_ja         TEXT    NOT NULL,
  is_key          INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (match_id, play_no)
);

CREATE TABLE match_drives (
  match_id      INTEGER NOT NULL REFERENCES matches(match_id) ON DELETE CASCADE,
  drive_no      INTEGER NOT NULL,
  team_id       INTEGER NOT NULL REFERENCES teams(team_id),
  start_ball_on INTEGER NOT NULL,
  start_period  INTEGER NOT NULL,
  start_clock   INTEGER NOT NULL,
  plays         INTEGER NOT NULL,
  yards         INTEGER NOT NULL,
  time_sec      INTEGER NOT NULL,
  result        TEXT    NOT NULL,           -- TD/FG/PUNT/TO/DOWNS/END_HALF/SAFETY/MISSED_FG
  PRIMARY KEY (match_id, drive_no)
);

CREATE TABLE match_team_stats (
  match_id INTEGER NOT NULL REFERENCES matches(match_id) ON DELETE CASCADE,
  team_id  INTEGER NOT NULL REFERENCES teams(team_id),
  points INTEGER, first_downs INTEGER, plays INTEGER, total_yards INTEGER,
  pass_yards INTEGER, rush_yards INTEGER, third_att INTEGER, third_conv INTEGER,
  fourth_att INTEGER, fourth_conv INTEGER, rz_att INTEGER, rz_td INTEGER,
  turnovers INTEGER, penalties INTEGER, penalty_yards INTEGER, top_sec INTEGER,
  sacks_allowed INTEGER, epa_total REAL,
  PRIMARY KEY (match_id, team_id)
);

CREATE TABLE match_player_stats (
  match_id  INTEGER NOT NULL REFERENCES matches(match_id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(player_id),
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  snaps_off INTEGER DEFAULT 0, snaps_def INTEGER DEFAULT 0, snaps_st INTEGER DEFAULT 0,
  pass_att INTEGER DEFAULT 0, pass_cmp INTEGER DEFAULT 0, pass_yds INTEGER DEFAULT 0,
  pass_td INTEGER DEFAULT 0, pass_int INTEGER DEFAULT 0, sacked INTEGER DEFAULT 0,
  rush_att INTEGER DEFAULT 0, rush_yds INTEGER DEFAULT 0, rush_td INTEGER DEFAULT 0,
  fumbles INTEGER DEFAULT 0, fumbles_lost INTEGER DEFAULT 0, broken_tackles INTEGER DEFAULT 0,
  targets INTEGER DEFAULT 0, rec INTEGER DEFAULT 0, rec_yds INTEGER DEFAULT 0,
  rec_td INTEGER DEFAULT 0, yac INTEGER DEFAULT 0, drops INTEGER DEFAULT 0,
  tackles INTEGER DEFAULT 0, tfl INTEGER DEFAULT 0, sacks REAL DEFAULT 0, qb_hits INTEGER DEFAULT 0,
  ints INTEGER DEFAULT 0, pd INTEGER DEFAULT 0, ff INTEGER DEFAULT 0, fr INTEGER DEFAULT 0,
  def_td INTEGER DEFAULT 0, pressures INTEGER DEFAULT 0, missed_tackles INTEGER DEFAULT 0,
  fg_att INTEGER DEFAULT 0, fg_made INTEGER DEFAULT 0, fg_long INTEGER DEFAULT 0,
  xp_att INTEGER DEFAULT 0, xp_made INTEGER DEFAULT 0,
  punts INTEGER DEFAULT 0, punt_yds INTEGER DEFAULT 0,
  kr INTEGER DEFAULT 0, kr_yds INTEGER DEFAULT 0, pr INTEGER DEFAULT 0, pr_yds INTEGER DEFAULT 0,
  penalties INTEGER DEFAULT 0, epa REAL DEFAULT 0,
  PRIMARY KEY (match_id, player_id)
);
CREATE INDEX idx_mps_player ON match_player_stats(player_id);

CREATE TABLE injuries (
  injury_id         INTEGER PRIMARY KEY,
  player_id         INTEGER NOT NULL REFERENCES players(player_id),
  match_id          INTEGER REFERENCES matches(match_id),
  season_id         INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index        INTEGER NOT NULL,
  body_part         TEXT    NOT NULL,
  severity          TEXT    NOT NULL,       -- MINOR / SHORT / MID / LONG / SEASON
  weeks_out         INTEGER NOT NULL,
  return_turn_index INTEGER NOT NULL,       -- シーズンを跨ぐ場合は翌シーズンの通し番号に換算
  resolved          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_injuries_active ON injuries(resolved, player_id);
```

**実装メモ（T3-10、マイグレーション 0002）**：`match_drives`・`match_player_stats` を作成。`match_drives` に `end_ball_on`（ドライブチャートの棒の終わり）を足した。`match_plays` に `play_kind`・`drive_no`・`home_score`・`away_score`（プレー後の点）を足した（キープレー一覧と「なぜ？」の再表示用）。`match_team_stats.pass_yards` はサックのヤードを引いたパス、`penalty_yards` は NULL（エンジンが反則のヤードを記録しないため）。`match_player_stats` の `snaps_off/def` はラン・パスの出場（キックは数えない）、`fumbles` は失ったファンブルだけ（`fumbles_lost` と同じ数をまだ入れていない＝0）、`fr`・`def_td`・`missed_tackles`・`fg_long`・`epa` はまだ0。

### 5.1 集計テーブル（試合ごとに増分更新）

```sql
CREATE TABLE player_season_stats (
  player_id INTEGER NOT NULL REFERENCES players(player_id),
  season_id INTEGER NOT NULL REFERENCES seasons(season_id),
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  games INTEGER DEFAULT 0, starts INTEGER DEFAULT 0,
  -- match_player_stats と同じ統計列（省略）
  PRIMARY KEY (player_id, season_id, team_id)
);

CREATE TABLE team_seasons (            -- シーズン中は順位表を兼ねる
  team_id    INTEGER NOT NULL REFERENCES teams(team_id),
  season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  wins INTEGER DEFAULT 0, losses INTEGER DEFAULT 0, ties INTEGER DEFAULT 0,
  pf INTEGER DEFAULT 0, pa INTEGER DEFAULT 0,
  div_wins INTEGER DEFAULT 0, div_losses INTEGER DEFAULT 0, div_ties INTEGER DEFAULT 0,
  streak INTEGER DEFAULT 0,
  seed INTEGER, playoff_result TEXT,
  payroll_m REAL, revenue_m REAL, expenses_m REAL, profit_m REAL, tsi_avg REAL,
  PRIMARY KEY (team_id, season_id)
);
```

---

## 6. 契約・取引・スタッフ

```sql
CREATE TABLE contracts (
  contract_id      INTEGER PRIMARY KEY,
  player_id        INTEGER NOT NULL REFERENCES players(player_id),
  team_id          INTEGER NOT NULL REFERENCES teams(team_id),
  type             TEXT    NOT NULL,        -- ROOKIE / STANDARD / MINIMUM
  start_season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  years            INTEGER NOT NULL,
  salary_m         REAL    NOT NULL,        -- 年額（MVPは毎年一定）
  guarantee_pct    INTEGER NOT NULL,
  option_year      INTEGER NOT NULL DEFAULT 0,
  status           TEXT    NOT NULL,        -- ACTIVE / EXPIRED / RELEASED / TRADED
  signed_turn_index INTEGER NOT NULL
);
CREATE UNIQUE INDEX uq_active_contract ON contracts(player_id) WHERE status = 'ACTIVE';

CREATE TABLE dead_cap (
  entry_id  INTEGER PRIMARY KEY,
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  season_id INTEGER NOT NULL REFERENCES seasons(season_id),
  player_id INTEGER NOT NULL REFERENCES players(player_id),
  amount_m  REAL    NOT NULL,
  reason    TEXT    NOT NULL   -- RELEASE / RELEASE_NEXT（翌シーズン分。放出したシーズンの行に置き、翌シーズンに数える。T7-02、migration 0029）
);

CREATE TABLE negotiations (
  negotiation_id INTEGER PRIMARY KEY,
  player_id      INTEGER NOT NULL REFERENCES players(player_id),
  team_id        INTEGER NOT NULL REFERENCES teams(team_id),
  kind           TEXT    NOT NULL,          -- RESIGN / FA
  season_id      INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index     INTEGER NOT NULL,
  round          INTEGER NOT NULL DEFAULT 0,
  ask_json       TEXT    NOT NULL,
  last_offer_json TEXT,
  status         TEXT    NOT NULL           -- OPEN / ACCEPTED / REJECTED / EXPIRED
);

CREATE TABLE fa_offers (
  offer_id      INTEGER PRIMARY KEY,
  player_id     INTEGER NOT NULL REFERENCES players(player_id),
  team_id       INTEGER NOT NULL REFERENCES teams(team_id),
  season_id     INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_code     TEXT    NOT NULL,
  salary_m      REAL    NOT NULL,
  years         INTEGER NOT NULL,
  guarantee_pct INTEGER NOT NULL,
  score         REAL,                       -- 選手側の評価（02 §7.4）
  status        TEXT    NOT NULL            -- PENDING / WON / LOST / WITHDRAWN
);

CREATE TABLE trades (
  trade_id     INTEGER PRIMARY KEY,
  season_id    INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index   INTEGER NOT NULL,
  team_a_id    INTEGER NOT NULL REFERENCES teams(team_id),
  team_b_id    INTEGER NOT NULL REFERENCES teams(team_id),
  proposed_by  INTEGER NOT NULL REFERENCES teams(team_id),
  status       TEXT    NOT NULL,            -- PROPOSED / ACCEPTED / REJECTED / COUNTERED / EXPIRED
  ai_eval_json TEXT
);
CREATE TABLE trade_assets (
  asset_id   INTEGER PRIMARY KEY,
  trade_id   INTEGER NOT NULL REFERENCES trades(trade_id) ON DELETE CASCADE,
  side       TEXT    NOT NULL,              -- A / B（Aが渡す側）
  asset_type TEXT    NOT NULL,              -- PLAYER / PICK
  player_id  INTEGER REFERENCES players(player_id),
  pick_id    INTEGER REFERENCES draft_picks(pick_id)
);

CREATE TABLE transactions (               -- 全移動の監査ログ
  txn_id     INTEGER PRIMARY KEY,
  season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index INTEGER NOT NULL,
  type       TEXT    NOT NULL,              -- DRAFT/SIGN/RELEASE/TRADE/RETIRE/PROMOTE/CONVERT/TO_STAFF
  player_id  INTEGER REFERENCES players(player_id),
  team_from  INTEGER REFERENCES teams(team_id),
  team_to    INTEGER REFERENCES teams(team_id),
  details_json TEXT
);

CREATE TABLE staff (
  staff_id         INTEGER PRIMARY KEY,
  first_name       TEXT NOT NULL,
  last_name        TEXT NOT NULL,
  birth_year       INTEGER NOT NULL,
  role             TEXT NOT NULL,           -- HC/OC/DC/POS_QBWR/POS_RBTE/POS_OL/POS_DLLB/POS_DB/PHYSICAL/SCOUT/ANALYST
  team_id          INTEGER REFERENCES teams(team_id),
  former_player_id INTEGER REFERENCES players(player_id),
  ratings_json     TEXT NOT NULL,           -- {"offPlaycalling":72,"defPlaycalling":60,"adaptability":..,"gameManagement":..,
                                            --  "discipline":..,"development":..,"scouting":{"QB":80,...},"regions":["FR","QC"]}
  teachable_json   TEXT NOT NULL DEFAULT '[]',  -- 伝授可能な能力ID（継承版を含む）
  personality      TEXT NOT NULL,
  salary_m         REAL NOT NULL,
  contract_years   INTEGER NOT NULL,
  contract_start_season_id INTEGER REFERENCES seasons(season_id),
  status           TEXT NOT NULL            -- EMPLOYED / AVAILABLE / RETIRED
);
```

---

## 7. スカウト・ドラフト

```sql
CREATE TABLE scout_assignments (
  staff_id     INTEGER NOT NULL REFERENCES staff(staff_id),
  season_id    INTEGER NOT NULL REFERENCES seasons(season_id),
  target_type  TEXT    NOT NULL,            -- POSITION / REGION / PLAYER
  target_value TEXT    NOT NULL,
  PRIMARY KEY (staff_id, season_id)
);

-- チームごとの「その選手について知っていること」（02 §7.2）
CREATE TABLE scouting_knowledge (
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  player_id INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  level     INTEGER NOT NULL DEFAULT 0,     -- 0..3
  points    REAL    NOT NULL DEFAULT 0,     -- 次レベルまでの蓄積
  est_json  TEXT,                           -- {"ovr":[61,69],"attrs":{"SPD":[80,90],...},"growth":"LATE?"}
  revealed_abilities_json TEXT,             -- 判明した能力ID、色のみ判明のスロット
  updated_turn_index INTEGER NOT NULL,
  PRIMARY KEY (team_id, player_id)
);

CREATE TABLE draft_picks (
  pick_id          INTEGER PRIMARY KEY,
  season_id        INTEGER NOT NULL REFERENCES seasons(season_id),
  round            INTEGER NOT NULL,
  pick_no          INTEGER,                 -- 順位確定まではNULL
  original_team_id INTEGER NOT NULL REFERENCES teams(team_id),
  current_team_id  INTEGER NOT NULL REFERENCES teams(team_id),
  player_id        INTEGER REFERENCES players(player_id)
);

CREATE TABLE draft_board (
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  season_id INTEGER NOT NULL REFERENCES seasons(season_id),
  player_id INTEGER NOT NULL REFERENCES players(player_id),
  rank      INTEGER NOT NULL,
  PRIMARY KEY (team_id, season_id, player_id)
);
```

**実装（T4-08、migration 0012）**：上の定義と違うところ（判断）。
- `draft_picks`・`draft_board` は `season_id` の代わりに `year`（ドラフトの年）。候補をスカウトしている間（前の年の O7〜）は、その年のシーズンの行がまだないため。
- `scout_assignments` はスタッフの表（T4-11）ができるまで `staff_id` の代わりに `(team_id, slot)`。`target_type` は `GROUP`・`REGION`・`PLAYER`（行がないスカウトは「おまかせ」）。
- 新しい表 `prospects`（`player_id`・`draft_year`・`udfa`・`combine`）。候補は `players.status = 'PROSPECT'`・`team_id` NULL。指名で `ACTIVE` と `draft_*` の列、指名されなければ O6 の終わりに `FA`。
- `scouting_knowledge` は自チームの行だけ（AI はシードの誤差で推定する）。`est_json`・`revealed_abilities_json` は使わず、表示は `points` からその場で計算する。
- 新しい選手の行は `newPlayerStatements`（`packages/persistence/src/world.ts`、ニューゲームと共用）。

---

## 8. 戦術・練習・財務・施設

- **リカバリー施設（Phase 13、ADR-018）**：`facilities` の `kind = 'RECOVERY'`。自チームの行だけ（なければ Lv1 とみなす）。財務の施設の集計（`FACILITY_KINDS` の5種類）には入れず、維持費は自チームの台帳に「施設維持費」として足す。

```sql
CREATE TABLE depth_charts (
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  slot      TEXT    NOT NULL,               -- QB, RB, FB, X, Z, SL, SR, S3, Y, Y2, Y3, LT..RT, DE_L.., CB1.., K, P, KR, PR
  depth     INTEGER NOT NULL,               -- 1 = 先発
  player_id INTEGER NOT NULL REFERENCES players(player_id),
  PRIMARY KEY (team_id, slot, depth)
);

-- フォーメーション・プレー・守備コールの定義は content/ のJSON。DBは採用と重みだけ。
CREATE TABLE team_playbooks (
  team_id INTEGER NOT NULL REFERENCES teams(team_id),
  side    TEXT    NOT NULL,                 -- OFF / DEF
  play_id TEXT    NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  weight  INTEGER NOT NULL DEFAULT 3,       -- 1..5
  PRIMARY KEY (team_id, side, play_id)
);

CREATE TABLE gameplans (
  gameplan_id      INTEGER PRIMARY KEY,
  team_id          INTEGER NOT NULL REFERENCES teams(team_id),
  match_id         INTEGER REFERENCES matches(match_id),       -- NULL = 既定プラン
  opponent_team_id INTEGER REFERENCES teams(team_id),          -- 対戦相手別の保存プラン
  plan_json        TEXT    NOT NULL,        -- 02 §9.4 の全項目
  updated_turn_index INTEGER NOT NULL
);

CREATE TABLE training_plans (
  team_id          INTEGER NOT NULL REFERENCES teams(team_id),
  season_id        INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index       INTEGER NOT NULL,
  intensity        TEXT    NOT NULL,        -- LIGHT / NORMAL / HARD
  focus            TEXT    NOT NULL,        -- T12-04 から使わない（'BALANCED' を入れる）
  unit_drills_json TEXT    NOT NULL,        -- T12-04 から使わない（'[]'）
  unit             TEXT,                    -- 重点ユニット（T12-04、migration 0030）：PASS_GAME / RUN_GAME / PASS_RUSH / COVERAGE / KICKING / REST。NULL（前のセーブ）はコーチ
  auto             INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (team_id, season_id, turn_index)
);

CREATE TABLE player_training (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
  menu      TEXT    NOT NULL,               -- ACCURACY / ROUTE / ... / CONVERT:<pos> / OVERCOME:<abilityId> / REST
  auto      INTEGER NOT NULL DEFAULT 1
);

-- 練習レベル（ADR-016、T12-04、migration 0030）：球団×重点ユニットごとの経験の点。Lv1〜5 は点から読む
-- （development.json の practice.level.points）。新しいシーズンの初め（O1）に1段下げる
CREATE TABLE practice_levels (
  team_id  INTEGER NOT NULL REFERENCES teams(team_id),
  unit     TEXT    NOT NULL,                -- PASS_GAME / RUN_GAME / PASS_RUSH / COVERAGE / KICKING
  points   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (team_id, unit)
);

-- 学習ポイントのゲーム内での使用記録（学習DBの財布と照合）
CREATE TABLE learning_spends (
  spend_id    INTEGER PRIMARY KEY,
  ref         TEXT    NOT NULL UNIQUE,      -- 学習DB側の wallet_ledger.ref と一致（冪等性キー）
  team_id     INTEGER NOT NULL REFERENCES teams(team_id),
  season_id   INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index  INTEGER NOT NULL,
  point_type  TEXT    NOT NULL,             -- PT（T12-19 から。それまでの行は IT / TD / MP のまま）
  amount      REAL    NOT NULL,
  action      TEXT    NOT NULL,             -- SPECIAL_TRAINING / CHEMISTRY / FAMILIARITY / SCOUT / RUSH_BUILD / ...
  target_json TEXT    NOT NULL,
  status      TEXT    NOT NULL              -- PENDING / APPLIED
);

-- コーチ伝授の特訓（T5-09、マイグレーション 0019）：4週間の後に成功率で抽選
CREATE TABLE learning_programs (
  program_id       INTEGER PRIMARY KEY,
  kind             TEXT    NOT NULL,        -- TEACHING
  team_id          INTEGER NOT NULL REFERENCES teams(team_id),
  player_id        INTEGER NOT NULL REFERENCES players(player_id),
  staff_id         INTEGER NOT NULL REFERENCES staff(staff_id),
  ability_id       TEXT    NOT NULL,
  season_id        INTEGER NOT NULL REFERENCES seasons(season_id),
  start_turn_index INTEGER NOT NULL,
  end_turn_index   INTEGER NOT NULL,        -- この週の処理で抽選（開始の週を含めて4週）
  chance           REAL    NOT NULL,        -- 開始時に決めた成功率
  status           TEXT    NOT NULL         -- ACTIVE / SUCCESS / FAILED
);

CREATE TABLE finance_ledger (
  entry_id   INTEGER PRIMARY KEY,
  team_id    INTEGER NOT NULL REFERENCES teams(team_id),
  season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index INTEGER NOT NULL,
  category   TEXT    NOT NULL,              -- MEDIA/TICKETS/SPONSOR/MERCH/PRIZE/SALARY/STAFF/FACILITY_UPKEEP/SCOUTING/STADIUM/CONSTRUCTION/LOAN_INTEREST/CAP_FLOOR_FINE/SHARING/OWNER（T4-17）
  amount_m   REAL    NOT NULL,              -- 収入は正、支出は負
  memo       TEXT
);
CREATE INDEX idx_ledger_team_season ON finance_ledger(team_id, season_id);

CREATE TABLE facilities (
  team_id             INTEGER NOT NULL REFERENCES teams(team_id),
  kind                TEXT    NOT NULL,     -- TRAINING / MEDICAL / ANALYTICS / STADIUM / ACADEMY
  level               INTEGER NOT NULL,
  upgrading_to        INTEGER,
  complete_turn_index INTEGER,              -- シーズン跨ぎは通し番号で
  PRIMARY KEY (team_id, kind)
);

CREATE TABLE loans (
  team_id   INTEGER PRIMARY KEY REFERENCES teams(team_id),
  balance_m REAL NOT NULL,
  rate      REAL NOT NULL
);
```

---

## 9. キャラクター

競技系のテーブルからは参照しない（`02` §11.6）。

```sql
CREATE TABLE characters (
  character_id   INTEGER PRIMARY KEY,
  player_id      INTEGER UNIQUE REFERENCES players(player_id),
  staff_id       INTEGER UNIQUE REFERENCES staff(staff_id),   -- 引退後スタッフになった場合も継続
  content_key    TEXT UNIQUE,               -- 固有キャラのコンテンツID（例 'char_sophie'）。自動生成はNULL
  is_unique      INTEGER NOT NULL DEFAULT 0,
  nickname       TEXT,
  birthday_md    TEXT,                      -- 'MM-DD'
  personality    TEXT NOT NULL,
  hobbies_json   TEXT,
  likes_json     TEXT,
  dislikes_json  TEXT,
  bio_ja         TEXT,
  goal_ja        TEXT,
  speech_json    TEXT,                      -- 口癖・台詞テンプレート
  art_key        TEXT                       -- 固有キャラの画像セットID
);

CREATE TABLE character_relationships (
  character_id         INTEGER PRIMARY KEY REFERENCES characters(character_id) ON DELETE CASCADE,
  affinity_points      INTEGER NOT NULL DEFAULT 0,
  level                INTEGER NOT NULL DEFAULT 1,      -- 1..5
  talks_this_week      INTEGER NOT NULL DEFAULT 0,
  last_talk_turn_index INTEGER,
  flags_json           TEXT NOT NULL DEFAULT '{}'       -- ストーリー分岐・断った選択など
);

-- 衣装の定義は content/costumes/*.json
CREATE TABLE character_costumes (
  character_id        INTEGER NOT NULL REFERENCES characters(character_id) ON DELETE CASCADE,
  costume_id          TEXT    NOT NULL,
  unlocked_turn_index INTEGER NOT NULL,
  equipped            INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (character_id, costume_id)
);

-- イベントの定義は content/events/**/*.json（条件・台詞・選択肢・報酬）
CREATE TABLE character_event_log (
  log_id       INTEGER PRIMARY KEY,
  character_id INTEGER NOT NULL REFERENCES characters(character_id) ON DELETE CASCADE,
  event_id     TEXT    NOT NULL,
  season_id    INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index   INTEGER NOT NULL,
  choices_json TEXT,
  outcome_json TEXT,
  UNIQUE (character_id, event_id)          -- 各イベントは1回（回想は閲覧のみ）
);
```

### 9.1 舞台・イベント・コツ・記念絵（ADR-008、Phase 6）

Phase 6 で上の表を作り直す（古いセーブの互換はない。`meta` の形式の版で「旧形式」を判定する）。各タスクでマイグレーションを足し、ここに実装の注を書く。

```sql
-- 日付と時間帯（1行）。週処理のターン（seasons.turn_index）と並べて持つ
CREATE TABLE calendar_state (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  date        TEXT    NOT NULL,             -- 'YYYY-MM-DD'（ゲーム内の日付）
  slot        TEXT    NOT NULL              -- DAY / NIGHT
);

-- イベントの発生（繰り返し可能なイベントは何度でも。回想とクールダウンに使う）
CREATE TABLE event_log (
  log_id      INTEGER PRIMARY KEY,
  event_id    TEXT    NOT NULL,             -- content/events のID
  date        TEXT    NOT NULL,
  slot        TEXT    NOT NULL,
  cast_json   TEXT    NOT NULL,             -- 配役 {役: player_id}
  choices_json TEXT   NOT NULL DEFAULT '[]',
  effects_json TEXT   NOT NULL DEFAULT '[]'
);

-- フラグ（キャラごと・全体）
CREATE TABLE story_flags (
  scope       TEXT    NOT NULL,             -- 'GLOBAL' または 'P<player_id>'
  flag        TEXT    NOT NULL,
  value       INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (scope, flag)
);

-- コツ（能力ごとの Lv1〜5、`02` §11.10）。AI 球団の選手も持つ
-- 実装の表名は player_knacks（マイグレーション 0025）。T7-01（0028）でポイントを足した：
-- 得たコツはポイントで、Lv = points / knack.pointsPerLevel（2）、最大5。古いセーブの Lv は Lv×2 ポイントにする
CREATE TABLE player_knacks (
  player_id   INTEGER NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  ability_id  TEXT    NOT NULL,
  points      INTEGER NOT NULL,             -- 1 以上
  level       INTEGER NOT NULL,             -- 0..5（ポイントから決まる）
  PRIMARY KEY (player_id, ability_id)
);

-- 記念絵（節目ごと）。画像はユーザーデータ（art_assets）
CREATE TABLE memorial_art (
  memorial_id   INTEGER PRIMARY KEY,
  kind          TEXT    NOT NULL,           -- FIRST_WIN / FIRST_PLAYOFF / BOWL / AWARD / RECORD / BOND5 / FINALE / RETIRE / HOF
  date          TEXT    NOT NULL,
  cast_json     TEXT    NOT NULL,
  prompt_en     TEXT    NOT NULL,
  asset_hash    TEXT,                       -- インポート前は NULL
  unlocked_at   TEXT    NOT NULL
);

-- アルバム（見た1枚絵）
CREATE TABLE album_seen (
  player_id   INTEGER NOT NULL,
  variant     TEXT    NOT NULL,             -- MAIN の差分（`11` §3.2）
  first_date  TEXT    NOT NULL,
  PRIMARY KEY (player_id, variant)
);
```

- 設定（チーム名・難易度・ファンサービス・恋愛・表示量・記念絵の画風）は `meta` の設定の行に持つ（ゲームの途中でも変えられる）。
- **実装（T6-01、マイグレーション 0020）**：
  - 旧形式の判定は `PRAGMA user_version`。20 未満（Phase 4〜5）のセーブは `OldFormatError`（UI は「旧形式のため読み込めません」）。ロード・つづきからのときに `migrate` を通す。
  - `former_teams`（撤退した球団。team_id は32球団の後、city・nickname・abbr・配色・left_year）。`league_years`・`history_standings`・`history_awards`・`history_records`・`hall_of_fame` は `teams` への外部キーを外して作り直した（撤退球団の id を持つため）。
  - `characters` はこの時点では最小の形：`character_id`・`content_key`（`content/characters/*.json` の id、UNIQUE）・`player_id`（UNIQUE、選手が消えたら NULL）・`role`（MAIN/RIVAL）。上の §9 のプロフィールの列は content から読むので持たない。関係・イベントの表は T6-08・T6-09 で足す。
  - チーム名の変更は `teams.nickname` を直接書き換える（設定画面）。
- **実装（T6-03、マイグレーション 0021）**：`calendar_state`（上の定義どおり）、`day_log`（date・slot・action、行動の記録）、`preseason_games`（year・game_no・date・opponent_team_id・is_home・user_score・opponent_score）、`game_settings`（key → value。いまは `passGameDays`。学習パートナーの写しは `learningPartnerKey`（T12-07）、そのセーブだけのフランス語話者の選手のパートナーは `learningPartnerPlayer`（選手の engine id、T24-02）。T6-12 の設定もここに置く。T7-02 の `cache.seasonBest.<stat>`、T7-04 のチュートリアル `tutorial.seen`（読んだ画面の JSON 配列）・`tutorial.replay`（「もう一度」で 1））。カレンダーの行がないセーブは、いまのターンの最初の日から始める。
- **実装（T6-07、マイグレーション 0022）**：`album_pictures`（asset_hash を主キーに、player_id・character_key・variant・kind（STAGE／EVENT／MEMORIAL）・first_date。舞台やイベントで初めて見た日に1回だけ入る）、`seen_events`（event_id・character_key・first_date・times。回想の一覧。T6-09 から書く）。
- **実装（T6-09、マイグレーション 0023）**：`relationships`（player_id を主キーに points・level 1〜5。行のない選手は Lv1・0点）、`event_log`（log_id・event_id・date・slot・cast_json（役→選手）・choice・refused・effects_json。既読・クールダウン・回想の配役はここから）、`story_flags`（scope（`GLOBAL` または選手の engine id）・flag・value）、`pending_event`（id=1 の1行だけ。選択を待つイベント：event_id・trigger・cast_json・date・slot）。（T6-10、マイグレーション 0024 で `outings`（date・slot・player_id・spot・accepted・reaction・event_id）と `pending_event.place`（外出イベントの背景）を追加。）（T6-11、マイグレーション 0025 で `player_knacks`（player_id・ability_id・level 1〜5）と `knack_focus`（player_id・ability_id）を追加。）（T6-15、マイグレーション 0027 で `player_costumes`（player_id・outfit・source（LEVEL・CHAMPION・EVENT・ETOILE）・date）と `player_dress`（player_id・outfit）を追加。）（T6-13、マイグレーション 0026 で `memorial_art` を追加。§9 の列に、節目を1回だけにするキー `memorial_key`（UNIQUE）・賞や記録の項目 `detail`・その日の天気 `weather` を足した。）（T7-17、ADR-013：マイグレーションなし。交際は `story_flags` の `dating`（値は始めた日の `YYYYMMDD`）、交際相手の設定は `game_settings.partners`、FACE SHEET は `game_settings.faceSheet:<キャラid>`、古いセーブの補いの印は `game_settings.datingFromLog`。記念絵の新しい種類（告白・交際1年・イベント絵）は `memorial_key` の頭で表し、`kind` 列には CHECK の範囲の `BOND5` を入れる。）§9 の `relationship`・`event_progress` はこの形にまとめた（**判断**：親密度は選手ごと＝固有キャラも自動生成の選手も同じ表。イベントの進み具合は `event_log` とフラグで足りる）。

---

- **親密スポット（Phase 13、ADR-018、マイグレーション 0031）**：`venue_visits`（visit_id・date・slot・player_id（誘ってくれた子＝一緒に行った子）・venue・accepted（行ったとき1。断った誘いは残さない）・choice（場面の選択肢の id、ナイトプールのデートイベントは `EVENT:<id>`、NULL＝選ぶ前）・photo_hash（出した写真、NULL＝写真なし））。週1回の判定は、同じ選手の `accepted = 1` の行が同じ暦の週（月〜日）にあるか。リカバリー施設は `facilities` に自チームの `kind = 'RECOVERY'` の行（表は変えない。§8）。

- **単語学習から起こすイベント（Phase 15、ADR-021、`02` §10.12。マイグレーションは各タスクで番号を取る）**：
  - `scene_letters`（マイグレーション 0032。letter_id・event_id・cast_json・place・date・slot・state（`LOCKED`＝今の枠の鍵つきの場面／`LETTER`＝手紙））：時間帯の始まりに自然に起きた場面は `LOCKED` で入り、舞台の吹き出しになる。開くと `pending_event` に移って（`pending_event.letter`＝手紙から読んだら1）行が消える。開かずに日を進めると `LETTER` になり、手紙は新しい3つ（`relationship.json` の `letters.max`）だけ残す。鍵つきの場面と手紙は、イベントの選び方では「既読」と同じに数える（同じ場面が重ならない）。T15-03。**判断**：設計の時点の `opened_at`・`dropped` の列は持たない（開いた手紙・消えた手紙は行ごと消す。読んだ記録は `event_log` に残る）。今日の鍵つきの場面も同じ表に置く（`day_log` には持たない）。
  - `learning_messages`（マイグレーション 0033。message_id・event_id・player_id（送り手）・date・slot（ゲーム内の届いた枠）・reply（選んだ返事の番号、NULL＝まだ）・is_right（1／0、NULL＝まだ））：届いたメッセージ。イベントの選び方では「既読」と同じに数える（同じメッセージを続けて出さない）。返事は1回だけ。T15-04。
  - `promises`（マイグレーション 0033。promise_id・player_id・kind（`OUTING`／`VENUE`、CHECK）・target（外出先か親密スポットの ID）・made_date・expires（made_date＋`relationship.json` の `messages.promiseDays`＝14日、その日まで有効）・used_date（行った日、NULL＝まだ））：誘いのメッセージに正しく返したときの約束。ホームには、使っていない・期限内・その子が自チームの現役のものだけ出す。T15-04。**判断**：設計の時点の列名（`content_id`・`answered_correct`・`affinity`・`spot`・`made_on` など）は、既存の表（`event_log` の `event_id`、`venue_visits` の `date`）に合わせて変えた。親密度は `relationships` に入るので、メッセージの行には持たない。
  - `press_conferences`（マイグレーション 0035。match_id（主キー）・date・correct（正解の数 0〜3）・popularity（上がった人気）・skipped（1＝飛ばした））：試合のあとの記者会見を、1試合に1回だけにする。T15-09。
  - `press_conferences`（game_id を主キーに・date・correct（0〜3）・popularity・skipped）：1試合1回。T15-09。
- **目標の背骨（Phase 19、ADR-025 A、`02` §17.1）**：
  - `club_chapters`（マイグレーション 0037。chapter（主キー、`OPENING`／`FIRST_WIN`／`RIVAL`／`PLAYOFF`／`BOWL`、CHECK）・year・date（着いた日）・shown（ホームで儀式を見たら1））：拡張球団の物語の章。1つの章は1回だけ。宿敵は `game_settings` の `chapter.rival`。章の絵は `memorial_art` の `CHAPTER:OPENING`・`CHAPTER:RIVAL`（ほかの章は既存の記念絵）。T19-02。
  - `pending_event.short`（マイグレーション 0038、0／1）：話題なしの短い会話で引いたイベント（親密度などを1段小さく）。その日の短い会話の数は `game_settings` の `shortTalk.day`（`日付|回数`）。T19-04。
  - `season_goals`（マイグレーション 0036。year（主キー）・tier（`WINS3`／`WINNING`／`PLAYOFF`／`DIVISION`／`BOWL`）・result（`MET`／`MISSED`、CHECK、NULL＝進行中）・met_turn（果たしたターン）・playoffs（その季にプレーオフに出たか、年の変わり目に入れる）・rewarded（ご褒美を入れたら1）・shown（ホームで儀式を見たら1））：今季の目標。T19-01。前の版のセーブは、最初に読んだときに今季の行を作る（何季目かで段を決める）。記念絵は `memorial_art` の `GOAL:<year>`（列 `kind` の CHECK は変えず、キーの頭で種類を持つ。T7-17 と同じ）。

## 10. 表彰・記録・ニュース

```sql
CREATE TABLE awards (
  award_id  INTEGER PRIMARY KEY,
  season_id INTEGER NOT NULL REFERENCES seasons(season_id),
  type      TEXT    NOT NULL,               -- MVP/OPOY/DPOY/ROY/COMEBACK/COACH/BOWL_MVP/ALL_LEAGUE_1/ALL_LEAGUE_2/POW_OFF/POW_DEF/LEADER_*
  week_no   INTEGER,                        -- 週間賞のみ
  rank      INTEGER NOT NULL DEFAULT 1,
  player_id INTEGER REFERENCES players(player_id),
  team_id   INTEGER REFERENCES teams(team_id),
  staff_id  INTEGER REFERENCES staff(staff_id),
  value_json TEXT
);

-- 実装メモ（T4-01、マイグレーション 0005）：awards を作成。value_json は {"value", "slot"?}。
--   COACH はスタッフ（T4-11）までは team_id だけ。部門別リーダーは type = LEADER_<統計>（上位5人）。

CREATE TABLE records (                    -- 記録の変遷も残す（is_current で現記録）
  record_id  INTEGER PRIMARY KEY,
  scope      TEXT    NOT NULL,              -- GAME / SEASON / CAREER
  entity     TEXT    NOT NULL,              -- PLAYER / TEAM
  team_scope INTEGER REFERENCES teams(team_id), -- NULL=リーグ記録、値あり=球団記録
  stat_key   TEXT    NOT NULL,
  value      REAL    NOT NULL,
  player_id  INTEGER REFERENCES players(player_id),
  team_id    INTEGER REFERENCES teams(team_id),
  season_id  INTEGER REFERENCES seasons(season_id),
  match_id   INTEGER REFERENCES matches(match_id),
  set_turn_index INTEGER NOT NULL,
  is_current INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_records_current ON records(scope, entity, team_scope, stat_key, is_current);

CREATE TABLE hall_of_fame (
  player_id          INTEGER PRIMARY KEY REFERENCES players(player_id),
  inducted_season_id INTEGER NOT NULL REFERENCES seasons(season_id),
  career_value       REAL    NOT NULL,
  primary_team_id    INTEGER REFERENCES teams(team_id)
);

CREATE TABLE retired_numbers (
  team_id   INTEGER NOT NULL REFERENCES teams(team_id),
  jersey_no INTEGER NOT NULL,
  player_id INTEGER NOT NULL REFERENCES players(player_id),
  season_id INTEGER NOT NULL REFERENCES seasons(season_id),
  PRIMARY KEY (team_id, jersey_no)
);

CREATE TABLE news (
  news_id    INTEGER PRIMARY KEY,
  season_id  INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index INTEGER NOT NULL,
  kind       TEXT    NOT NULL,
  importance INTEGER NOT NULL,              -- 1..3
  title_ja   TEXT    NOT NULL,
  body_ja    TEXT,
  refs_json  TEXT,
  is_read    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE inbox (
  message_id   INTEGER PRIMARY KEY,
  season_id    INTEGER NOT NULL REFERENCES seasons(season_id),
  turn_index   INTEGER NOT NULL,
  kind         TEXT    NOT NULL,            -- INJURY/TRADE_OFFER/CONTRACT/ABILITY/RECORD/CHAR_EVENT/LEARNING
  payload_json TEXT    NOT NULL,
  status       TEXT    NOT NULL,            -- UNREAD/READ/ACTIONED/EXPIRED
  expires_turn_index INTEGER
);
```

---

## 11. 学習DB（learning.db、全セーブ共通）

```sql
CREATE TABLE vocab_decks (
  deck_id      TEXT PRIMARY KEY,            -- 'core_a1','core_a2','sports','user_xxx'
  name         TEXT NOT NULL,
  source       TEXT NOT NULL,               -- BUILTIN / USER
  enabled      INTEGER NOT NULL DEFAULT 1,
  new_per_day  INTEGER NOT NULL DEFAULT 15
);

CREATE TABLE vocab_items (
  item_id       TEXT PRIMARY KEY,
  deck_id       TEXT NOT NULL REFERENCES vocab_decks(deck_id),
  lemma         TEXT NOT NULL,
  pos           TEXT NOT NULL,              -- n / v / adj / adv / ...
  gender        TEXT,                       -- m / f（名詞のみ）
  plural        TEXT,
  ipa           TEXT,
  meanings_ja_json TEXT NOT NULL,
  example_fr    TEXT,
  example_ja    TEXT,
  cefr          TEXT,                       -- A1..C2
  freq_rank     INTEGER,
  audio_path    TEXT,
  tags_json     TEXT,
  source        TEXT,                       -- 出典
  license       TEXT                        -- ライセンス表記
);

CREATE TABLE vocab_cards (                 -- 1語×形式ごとに1枚（02 §10.3）
  card_id        INTEGER PRIMARY KEY,
  item_id        TEXT    NOT NULL REFERENCES vocab_items(item_id) ON DELETE CASCADE,
  mode           TEXT    NOT NULL,          -- RECOG / RECALL / LISTEN / DICTATION / SOUND / GENDER / CONTEXT
  due            TEXT    NOT NULL,          -- ISO8601
  stability      REAL    NOT NULL,
  difficulty     REAL    NOT NULL,
  elapsed_days   INTEGER NOT NULL,
  scheduled_days INTEGER NOT NULL,
  learning_steps INTEGER NOT NULL DEFAULT 0, -- FSRS の学習ステップ（ts-fsrs 5、T5-02）
  reps           INTEGER NOT NULL,
  lapses         INTEGER NOT NULL,
  state          INTEGER NOT NULL,          -- FSRSの状態（New/Learning/Review/Relearning）
  last_review    TEXT,
  suspended      INTEGER NOT NULL DEFAULT 0,
  UNIQUE (item_id, mode)
);
CREATE INDEX idx_cards_due ON vocab_cards(due) WHERE suspended = 0;

CREATE TABLE review_logs (
  log_id        INTEGER PRIMARY KEY,
  card_id       INTEGER NOT NULL REFERENCES vocab_cards(card_id) ON DELETE CASCADE,
  reviewed_at   TEXT    NOT NULL,
  local_date    TEXT    NOT NULL,           -- 'YYYY-MM-DD'（日次上限の判定）
  mode          TEXT    NOT NULL,
  correct       INTEGER NOT NULL,
  accent_only_error INTEGER NOT NULL DEFAULT 0,
  answer_text   TEXT,
  response_ms   INTEGER NOT NULL,
  rating        INTEGER NOT NULL,           -- 1 Again / 2 Hard / 3 Good / 4 Easy
  was_due       INTEGER NOT NULL,
  was_new       INTEGER NOT NULL,
  points        REAL    NOT NULL,
  point_type    TEXT                        -- PT / NULL（0ポイント時）。T12-19 より前の行は IT / TD / MP のまま
);
CREATE INDEX idx_reviews_date ON review_logs(local_date);

CREATE TABLE daily_learning (
  local_date        TEXT PRIMARY KEY,
  points_it         REAL NOT NULL DEFAULT 0,
  points_td         REAL NOT NULL DEFAULT 0,
  points_mp         REAL NOT NULL DEFAULT 0,  -- 3列は T12-19 から使わない（履歴として残す）
  points            REAL NOT NULL DEFAULT 0,  -- その日の獲得（T12-19、マイグレーション 0005）
  reviews           INTEGER NOT NULL DEFAULT 0,
  new_cards         INTEGER NOT NULL DEFAULT 0,
  rested_bonus_left REAL NOT NULL DEFAULT 0,
  rested_rate       REAL NOT NULL DEFAULT 0   -- その日の休息ボーナスの率（0〜0.75、T5-03）
);

CREATE TABLE wallet (
  point_type      TEXT PRIMARY KEY,         -- PT / ETOILE（T12-19 から。上限は PT 4,500）
  balance         REAL NOT NULL DEFAULT 0,
  lifetime_earned REAL NOT NULL DEFAULT 0
);

CREATE TABLE wallet_ledger (
  entry_id   INTEGER PRIMARY KEY,
  at         TEXT    NOT NULL,
  point_type TEXT    NOT NULL,
  delta      REAL    NOT NULL,
  reason     TEXT    NOT NULL,              -- EARN / SPEND / OVERFLOW / MERGE（T12-19 の統合）。EXCHANGE は T12-18 までの履歴
  save_slot  TEXT,
  ref        TEXT    UNIQUE,                -- 使用時はセーブ側 learning_spends.ref と一致
  status     TEXT    NOT NULL DEFAULT 'CONFIRMED'  -- PENDING / CONFIRMED / CANCELLED
);

CREATE TABLE learning_profile (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  placement_level       TEXT,
  partner_character_key TEXT,               -- 固有キャラの content_key（セーブを跨ぐため）。T17-07：NULL＝まだ選んでいない（アプリがエヴァを入れる）、'-'＝「なし」を選んだ
  max_seen_date         TEXT,               -- 日付巻き戻し対策（05 §8.2）。T23-05 から使わない（学習の暦は戻らない）
  settings_json         TEXT NOT NULL,
  french_rank_seen      TEXT                -- 最後に見せたフランス語ランク（A1〜C1、02 §10.10。T12-07 の 0002 で追加）
);

-- コラボ依頼券（ADR-016、02 §10.11、T12-09）：学習で入ったポイント300ごとに1枚
CREATE TABLE collab_progress (
  id      INTEGER PRIMARY KEY CHECK (id = 1),
  points  REAL NOT NULL DEFAULT 0          -- 次の券までに貯まった分（300で1枚、端数は持ち越す）
);

CREATE TABLE collab_tickets (
  ticket_id             INTEGER PRIMARY KEY,
  partner_character_key TEXT,              -- 獲得したときのパートナー（固有キャラの content_key。NULL＝いなかった、使うときのパートナー）
  earned_at             TEXT    NOT NULL,
  local_date            TEXT    NOT NULL,
  used_at               TEXT                -- 依頼書を作った時刻（NULL＝未使用）
);

CREATE TABLE collab_requests (            -- 依頼書（3案から選んだ1つ）
  request_id            INTEGER PRIMARY KEY,
  ticket_id             INTEGER NOT NULL UNIQUE REFERENCES collab_tickets(ticket_id),
  partner_character_key TEXT    NOT NULL,
  guest_character_key   TEXT    NOT NULL,  -- ほかの主要キャラ1人
  scene_key             TEXT    NOT NULL,  -- 場面（content の一覧）
  costume_key           TEXT    NOT NULL,  -- 衣装
  pose_key              TEXT    NOT NULL,  -- ポーズ（T12-08）
  framing_key           TEXT    NOT NULL,  -- 構図（T12-08）
  rarity                TEXT    NOT NULL,  -- R / SR / SSR（見た目だけ）
  fanservice            INTEGER NOT NULL,  -- 作ったときのファンサービスの設定（0〜3）
  prompt                TEXT    NOT NULL DEFAULT '',  -- ChatGPT 用のプロンプト（参考画像を添付する指示つき。T12-09）
  created_at            TEXT    NOT NULL,
  art_hash              TEXT,              -- 取り込んだ絵（art/collab/<hash>.*、11 §11）。NULL＝未完成
  imported_at           TEXT,
  favorite              INTEGER NOT NULL DEFAULT 0  -- ホームの背景に使う
);
```

- コラボの数え方（T12-08）：`recordReview` が報酬を記録するバッチで、入ったポイント（`daily_learning` に足した分）を `collab_progress.points` に足し、300を超えた分だけ `collab_tickets` を作る（同じバッチ＝二重に数えない）。表は learning.db のマイグレーション 0003。
- 依頼書の `prompt`（T12-09）：依頼書の画面を開いたとき、開いているセーブの外見・FACE SHEET・画風・ファンサービスから作り、変わっていれば保存する。`art_hash`・`imported_at` は絵を取り込んだとき（`setCollabArt`）。
- `favorite`（T12-10）：ホームの背景に固定する絵（1枚だけ。絵のある依頼書だけ）。
- 今日の1枚（T12-10、マイグレーション 0004）：

```sql
CREATE TABLE collab_today (
  local_date TEXT    PRIMARY KEY,   -- 端末の日付
  request_id INTEGER NOT NULL REFERENCES collab_requests(request_id),
  line       INTEGER NOT NULL       -- 添える一言の番号
);
```

  今日の目標を達成したときに1行（同じ日は選び直さない）。絵を外した依頼書の行は無いものとして扱う。
- 券・依頼書・絵はすべてのセーブで共通（learning.db）。チームの強さに影響しないので、`learning_spends` の2段階処理（§11.1）は要らない。
- **ポイントの1種類化（T12-19、ADR-019、learning.db のマイグレーション 0005）**：
  1. `daily_learning` に `points` を足し、今までの日は `points_it + points_td + points_mp` を入れる（今日の上限150は `capped` のまま。3列は履歴として残す）。
  2. IT・TD・MP の残高を合計して `PT` の行を作る（`lifetime_earned` も合計）。台帳には、古い種類ごとに残高を引く行と、`PT` に足す行を `reason = 'MERGE'` で書く（台帳の合計が残高と合う）。
  3. 合計が4,500を超えたら、`PT` は4,500にし、超えた分の 1/10 を `ETOILE` に足す（台帳は `OVERFLOW`。ふだんの財布の上限と同じ 10:1）。例：2,000＋1,500＋1,500＝5,000 → PT 4,500、エトワール +50。
  4. IT・TD・MP の `wallet` の行を消す。`review_logs`・`wallet_ledger` の古い行（IT・TD・MP、EXCHANGE）は書き換えない（履歴）。
  - 照合（§11.1）：0005 より前に作られて `PENDING` のまま残った使用（`point_type` が IT・TD・MP）は、取り消すとき `PT` に戻す（`spend.ts` の `reconcileSpends`。ETOILE はそのまま）。確定のときは何もしない。
  - コラボ依頼券（300ポイントごとに1枚）は `recordReview` の入ったポイントで数えるので変わらない。

- **単語学習から起こすイベント（Phase 15、ADR-021、`02` §10.12、learning.db のマイグレーションは各タスクで番号を取る）**：
  - `topics`（マイグレーション 0006。topic_id・earned_at・local_date・genre（T15-08、なければ NULL）・words（JSON：直近10問の語から最大3つの item_id）・used_at・used_save（セーブの識別）・used_action（TALK／COACHING／OUTING／VENUE））。持っている話題＝`used_at` が NULL の行（最大6）。次までの進みは `learning_profile.topic_progress`（0〜9）。`recordReview` と同じバッチで、採点された正解（今日のカードの Good・Easy・Hard）を数える。上限のときは進みも止める。T15-01。
  - `learning_profile.tailwind`（マイグレーション 0010、整数）：学習の追い風のたくわえ（採点された正解の数、上限 `learning.json` の `tailwind.cap`）。`recordReview` と同じバッチで数える。週の練習が引き、セーブに断られたら戻す。セーブ側はその週の分を `game_settings` の `tailwind.week`（JSON：seasonId・turnIndex・answers・pct・ups）に持つ。T19-05。
  - `learning_profile.calendar_start`・`calendar_days`（マイグレーション 0011、T23-01、ADR-026）：学習の暦。出発点は、この版で最初に learning.db を開いた日の端末の日付。`calendar_days` は遊んだセーブの日付が進んだ日数の合計（戻らない）。セーブ側は数えた日付を `game_settings` の `learning.counted` に持ち、日付が進むたびに差を足して置き直す（`syncLearningCalendar`）。印のないセーブ（新しいセーブ・切り替えの前のセーブ）は、今の日付に印を付けるだけ。
  - `learning_profile.word_bank`・`word_bank_date`（マイグレーション 0012、T23-02、ADR-026）：届いている新しい語の数（端数あり）と、数えた学習の暦の日付。空なら14日分が届いている。
  - `extra_new_cards`（マイグレーション 0007。local_date が主キー・cards）。「あと n 問」で今日のカードが無いとき、その日だけ新規を足した数。今日の新規は設定の数＋この数（`srs.newPerDay.max` まで）。T15-02。
  - 話題の使用は `learning_spends` の2段階を使わない（強さに直接効かないため、ADR-021 の判断）。先に `used_at` を書き、セーブ側の行動が断られたら同じ画面の中で NULL に戻す。
  - `pair_words`（マイグレーション 0008。character_key・item_id・speaker（その時の呼び名）・line（台詞）・scene_title・seen_at、主キーは character_key と item_id。同じ語はより新しい場面で上書き。索引 item_id・seen_at）：ふたりの単語帳。カードの答えのあとに出す台詞は、その語の最も新しい行。T15-07。
  - `vocab_items` に `genre`（マイグレーション 0009。`food`・`city`・`sport`・`feeling`・`season`・`art`・`nature`・`life`・`work`・`fashion`）。デッキの JSON から入り、値が変わったら起動時に書き直す。`topics.genre` は話題ができたときに、その10問の語から決める。T15-08。
  - セーブ側：`pending_event` に `liked`（マイグレーション 0034。好きなジャンルの話題の会話・外出から来たイベント。選んだときに役 A の親密度を1段大きくする）。T15-08。
  - パリの街デッキ（`content/vocab/paris.json`）の各語に `district`（外出先の ID）。地図の開き方は「覚えた語」からその場で数える（表に持たない）。T15-06。`district` は learning.db の `vocab_items` に入れず、アプリがデッキの JSON から読む（`apps/desktop/src/learning/paris.ts`）。

### 11.1 2つのDBにまたがる使用処理

SQLiteのWALモードでは、ATTACHした複数DBにまたがるトランザクションの原子性が保証されない。そこで**冪等な2段階処理**にする：

1. 学習DB：`wallet_ledger` に `PENDING` で減算を記録（`ref` を発行）、`wallet.balance` を減らす（T12-19 から種類は `PT`）。
2. セーブDB：`learning_spends` に同じ `ref` で記録し、効果を適用（`APPLIED`）。
3. 学習DB：`wallet_ledger` を `CONFIRMED` に更新。
4. 起動時の照合：`PENDING` のまま残った `ref` について、セーブ側に `APPLIED` があれば `CONFIRMED`、なければ `CANCELLED` にして残高を戻す。

**実装（T5-04）**：`packages/persistence/src/learning/`（`schema.ts`・`repo.ts`・`spend.ts`）、セーブ側はマイグレーション 0018（`learning_spends`）。
- ファイル：`<ユーザーデータ>/learning.db`。Rust のコマンド `learning_query`・`learning_exec_batch`（セーブとは別の接続、最初に使うときに開く）。ブラウザのプレビューではメモリ上（再読み込みで消える）。
- 起動時：マイグレーション（`PRAGMA user_version`、セーブと同じ方式で別の一覧）と、内蔵デッキの投入（新しい語だけ足す）。
- 学習DBに足した列（**判断**）：`vocab_items` の `plural_only`・`feminine`・`example_form`・`notes`（出題に使う）、`vocab_cards.learning_steps`、`daily_learning` の `capped`（上限に数えた値）と `rested_rate`。
- `wallet_ledger.save_slot` には、スロット名ではなく**ゲームの鍵**（`save_meta` の `master_seed@created_at`）を入れる（スロットをまたいで同じゲームを見分けるため）。照合は、開いたゲームの鍵の `PENDING` だけを対象にする（別のゲームのものは、そのゲームを開いたときに照合）。
- 照合はゲームを開くたび（続きから・ロード・ニューゲームのあと）。2段目（セーブ側）が失敗したときは、その場で取り消して残高を戻す。
- **判断**：確定した使用は取り消さない（古いスロットをロードしても戻らない。ゲーム内のほかの行動と同じ）。

---

## 12. コンテンツJSON（同梱・読み取り専用）

| パス | 内容 | スキーマ |
|---|---|---|
| `content/rules.json` | ルールセット（`03` §2） | `RuleSetSchema` |
| `content/balance.json` | エンジン係数（`03` §15） | `BalanceSchema` |
| `content/formations/*.json` | フォーメーション（スロット・アライメント列） | `FormationSchema` |
| `content/routes.json` | ルート・ライブラリ（`03` §6.1） | `RouteSchema` |
| `content/plays/offense/*.json` | 攻撃プレー（`03` §16の例） | `OffPlaySchema` |
| `content/plays/defense/*.json` | 守備コール（フロント・カバレッジ・役割割当・ラッシャー） | `DefCallSchema` |
| `content/fronts.json` | 守備フロント（11スロット・ボックス所属・ランフィットのギャップ。`03` §3.5, §7.2） | `FrontSchema` |
| `content/coverages.json` | ゾーン役割とセル責任度（`03` §6.5.1） | `CoverageSchema`（ファイル全体は `CoveragesFileSchema`） |
| `content/run_concepts.json` | ランコンセプト（狙い穴・スキーム・レーン基準値） | `RunConceptSchema` |
| `content/abilities/*.json` | 特殊能力（`04` §7.3） | `AbilitySchema` |
| `content/combos.json` | コンボ（`04` §10） | `ComboSchema` |
| `content/archetypes.json` | アーキタイプのテンプレート | `ArchetypeSchema` |
| `content/ovr_weights.json` | OVRの重み（`04` §4.1） | |
| `content/display_stats.json` | 表示ステータスの式（`04` §3） | |
| `content/names/*.json` | 名前リスト（地域別） | |
| `content/league.json` | 32チーム（カンファレンス・地区・主要球団と生成球団・配色・性格・ロスターの水準。ADR-004、T2-18） | `LeagueSchema` |
| `content/characters/*.json` | 固有キャラクター（プロフィール、初期能力、ストーリーのID） | `CharacterSchema` |
| `content/events/**/*.json` | イベント（条件・台詞・選択肢・報酬） | `EventSchema` |
| `content/costumes/*.json` | 衣装 | `CostumeSchema` |
| `content/vocab/*.json` | 内蔵語彙デッキ（初回起動時に learning.db へ投入） | `VocabDeckSchema`（項目は `VocabItemSchema`） |
| `content/commentary.ja.json` | 実況テンプレート | `CommentarySchema` |
| `content/factors.ja.json` | 確率の寄与キー（`03` §5.3）の表示名 | `FactorLabelsSchema` |
| `content/glossary.ja.json` | 用語集 | |
| `content/ep_table.json` | 期待得点表（`pnpm ep-table` で生成、T1-25。`EpTableSchema`、`03` §11.6） | |
| `content/ratings.json` | 表示ステータス・OVRの重み・ランク（S〜G）・★ランク（T2-01。`RatingsSchema`、`04` §1・§3・§4） | |
| `content/archetypes.json` | プレースタイルのテンプレート（T2-02。`ArchetypesSchema`、`04` §6.1） | |
| `content/schemes.json` | スキーム適合度：系統 × ポジション群の関係する能力、usage を測る状況と人員（T2-02。`SchemesSchema`、`04` §6.2） | |
| `content/positions.json` | ポジション適性の初期値とコンバート練習（T2-03。`PositionsSchema`、`04` §5） | |
| `content/generation.json` | 選手生成（T2-11。`GenerationSchema`、`04` §12.1）：能力値のばらつき、OVR帯ごとの能力数とレア、赤能力の率、プロフィール（体格・成長タイプ・潜在・性格・地域と名前の表） | |
| `content/abilities/<ID>.json` | 特殊能力（T2-04。`AbilitySchema`、`04` §7.3。能力そのものは T2-05 から） | |
| `content/league.json` | リーグ：地区とチーム（仮称、`02` §2.1）、簡易ロスター生成の傾向（水準・ポジション群の補正・控えとの差）、コーチ評価、ゲームプラン（T1-26。`LeagueSchema`） | |

JSONはリポジトリ直下の `content/` に置く（表のパスはここからの相対）。スキーマは `packages/content/src/schemas/`（Zod）にあり、型（`z.infer`）も同じ場所から公開する。
- 未知のキーはエラーにする（打ち間違いの検出）。項目を足すときはスキーマと設計書を同時に更新する。
- 1ファイルにまとめる `rules` `balance` `routes` `coverages` `run_concepts` `fronts` は `version` を持つ。1プレー1ファイルのものは持たない。
- 1つのファイル内で閉じる整合性（ID重複、人員とスロット数、プレーの進行順にルートがあるか、ラッシャー3〜7人など）はスキーマで検査する。

`pnpm content:lint`（`tools/content-lint.ts`）で `content/` の全JSONを検査し、問題を「ファイル・ファイル内の場所・理由」で表示する。`pnpm check` にも含まれる。検査の本体は `packages/content` の `lintContent`（ファイルを読まない純粋関数）。ツールとテストは、同じ検査を通してエラーがなければ中身を返す `loadContent()` で読み込む。

| 検査 | 重さ |
|---|---|
| JSONの文法（行・列を表示） | エラー |
| 置き場所に応じたスキーマ（表のパス以外に置かれたJSONは「スキーマなし」） | エラー |
| 必須ファイル（rules / balance / fronts / routes / coverages / run_concepts）の欠落 | エラー |
| 1項目1ファイルのもの（formations、plays）のファイル名＝`id` | エラー |
| ファイルをまたいだID重複（攻撃プレーと守備コールは同じ名前空間） | エラー |
| 相互参照（`checkContentRefs`：プレーのフォーメーション・人員・ルート・ランコンセプト、守備コールとフロントのスロット・カバレッジのゾーン・ラッシャー人数） | エラー |
| 古い舞台の語（`findOldSetting`、T14-09：イベント・場所・プロンプトの文に「ラスベガス・ベガス・Vegas・砂漠・desert・ストリップ・カジノ・casino」。ブリーの出身だけ許可、`02` §11.14） | エラー |
| どこからも使われていないフォーメーション・ルート・ランコンセプト・フロント・カバレッジ・ゾーン役割（`findUnusedContent`。予約役割 MAN / RUSH は除く） | 警告 |

- エラーが1つでもあれば失敗（終了コード1）。警告だけなら成功。
- スキーマのエラーがある間は、相互参照と未使用の検査を省く（壊れたファイルが原因の二次的なエラーを出さないため）。
- 能力・イベントなどのファイルを追加するタスクでは、スキーマと一緒にこの検査の対象も広げる。

---

## 13. データ更新の仕組み

### 13.1 週進行（`core/week`）

```
advanceTurn():
  BEGIN
  1. 週頭処理：負傷の回復、施設の完成、契約・スタッフ契約の満了（O2）、ローンの利息
  2. フェーズ固有処理：O1（表彰・引退・加齢・能力喪失・殿堂）、O3/O4（FA決着）、O6（ドラフト）、O8（ロースター確定）…
  3. AI GMの行動：ロースター整理、FAオファー、トレード提案（期限まで）
  4. 練習の適用：経験値 → 能力値の上昇 → OVRの再計算 → アーキタイプ再判定
  5. 試合（自チームの試合は PRE_MATCH で一旦コミットし、観戦後に POST_MATCH で再開）
       各試合：MatchSetupを構築 → エンジン実行 → matches / match_plays / match_drives / match_*_stats を挿入
              → team_seasons・player_season_stats を増分更新 → injuries 挿入 → chemistry 更新
              → ability_trigger_stats 更新 → 人気・士気の更新
  6. 試合後処理：閃き判定、調子の遷移、蓄積疲労、記録の判定（records）、週間賞
  7. 財務：finance_ledger に記帳、teams.cash_m を更新
  8. ニュース・受信箱・キャラクターイベントのキュー
  9. save_meta.turn_index を進める
  COMMIT
  → 自動セーブ（ファイルのバックアップAPIでコピー）
```

- **実装（T4-02）**：`apps/desktop/src/worker/week.ts` の `advanceTurn`。保存は2つのバッチ（`execBatch`、それぞれ1トランザクション）に分ける。①負傷の回復と⑤そのターンの試合（結果・負傷・連携）を先にコミットし、⑥週間賞・プレーオフの組み合わせ・年の切り替え・⑨ターンを進めるのを2つ目にする。途中で止まっても、未試合の試合とターンが残るので、同じターンをもう一度実行できる（自チームの試合を観戦後に先にコミットするのと同じ考え）。
  - 負傷は `injuries`（migration 0006）。`return_turn_index` は「戻れるターン」。週数はエンジンの `weeksOut`（99＝シーズン終了 → 翌年の O1）。部位は今は `UNSPECIFIED`。試合に出るロースターは `loadTeam(..., { available: true })` で負傷中の選手を除き、全員いなくなった枠はエンジンの §11.8（適性順の穴埋め）に任せる。
  - 連携は試合ごとに `chemistryAfterMatch` と `chemistryDecay`（`03` §11.9）を `chemistry` に upsert。
  - ②③④⑦⑧は T4-03 以降のタスクで足す。
  - T4-16：`news`（migration 0017）。§10 の `title_ja`・`body_ja` は使わず、`kind` と `refs_json`（TRADE は `{tradeId, turnCode}`）から画面が文を作る（ゲーム内の文字列は ja の辞書に置くため）。T4-17 で `BAILOUT`（`{team, amount, turnCode}`、オーナーの増資）を足した。
  - T4-15：`teams.ai_mode_since`（migration 0016）。`ai_mode` は勝負の年・中間・再建のサイクル（`02` §7.6）。
  - T4-13：`league_years`・`history_standings`・`history_awards`・`history_records`（migration 0015）。§10 の `hall_of_fame` は、生成の歴史の選手（`players` にいない）も入れるため `hof_id` を主キーにし、`player_id` を空にでき、`name`・`position`・`inducted_year`・`generated` を足した。§2 の `team_seasons` と §10 の `records` は使わず、終わったシーズンの順位は `history_standings`、生成の記録は `history_records` に置き、セーブの試合の記録は画面を開くときに `match_player_stats` から出す（記録の更新のニュースを作るときに見直す）。
  - T4-12：テーブルの追加なし。`player_abilities` に閃き（`INSPIRATION`、空いた正能力の枠）、O1 に昇格（`UPGRADE`）・覚醒（`AWAKENING`）で `ability_id` を置き換え、喪失で削除。`ability_progress` は使わない（`04` §12 の実装の注）。
  - T4-11：`staff`（migration 0014、§6 のとおり）。`ratings_json` に7つの能力と `specialty`、`teachable_json` は `[{id, rarity}]`。`status` は EMPLOYED・AVAILABLE（市場）・RETIRED。`scout_assignments` は `(team_id, slot)` のまま、枠はその球団のスカウトの `staff_id` の順。②③で市場の入れ替えと元選手（O1）、契約の満了（O2）、AI の補充（O2〜O8）。財務の STAFF はスタッフの年俸＋その他のスタッフ。
  - T4-10：`finance_ledger`・`facilities`・`loans`（migration 0013、§8 のとおり）と `teams.scouting_budget_m`。⑦でそのターンの記帳と資金・借入、施設の完成（次のターンから効く）、O1 に AI の発注。施設の行・球団の人気・市場規模・開始資金は、最初に使うときに作る（`ensureFinance`。T4-10 より前のセーブも同じ）。
  - T4-09：表の追加なし。`players.status` に `PRACTICE`（育成枠）、`contracts.type` に `OPTION`（5年目オプション、1年）。AI の補充・O8 の整理・デプスチャートの作り直しは②③の AI GM（`apps/desktop/src/worker/gm.ts`）、デプスチャートは2つ目のバッチのあと。
  - T4-07：`trades`・`trade_assets`（migration 0011）。AI の提案は⑨の前に `PROPOSED`（次のターンの `turn_index`）で入り、答えのないまま次のターンが終わると `EXPIRED`。ユーザーの提案は答えと一緒に `ACCEPTED`／`REJECTED` で残り、`ai_eval_json` に評価（比と理由）を入れる。`trade_assets.pick_id` は T4-08 から使う。
  - T4-06：`fa_offers`（migration 0010）。O3・O4 の②③で封印入札を決める（`02` §7.4 の実装）。
  - T4-05：`contracts`・`dead_cap`・`negotiations`（migration 0009）。O2 の②で満了した契約を処理（`02` §8.4 の実装）。翌年の `seasons.salary_cap_m` は前年 ×（1 + `cap.growth`）。引退した選手の契約は `RETIRED`。
  - T12-04：`training_plans.unit`・`practice_levels`（migration 0030）。⑥の週の成長で選んだユニットに +1 点（休養は増えない）、O1 で1段下げる。**判断**：Lv は点から読めるので列にしない（設計の `level` 列はやめた）。
  - T4-04：`training_plans`・`player_training`（migration 0008）。`player_training.menu` は `CONVERT:WR`・`OVERCOME:RED_FUMBLER` のように対象を `:` のあとに書く。`AUTO` はコーチ。
  - T4-03：選手の週（成長・調子・蓄積疲労・士気・人気）と O1 の衰え・能力の履歴・引退を2つ目のバッチに入れる（`02` §6.9）。潜在上限と経験値は `player_attribute_caps`・`player_attribute_exp`（JSON、migration 0007）、O1 の能力は `player_attribute_history`。`players.condition` は実装では文字列（`GREAT`〜`AWFUL`）。

### 13.2 集計の方針

- 試合ごとに `player_season_stats` と `team_seasons` を**増分更新**（毎回全件集計しない）。
- 通算成績はビュー（`player_season_stats` の合計）で算出。重い場合はシーズン終了時に `player_career_stats` を物化。
- 不整合の検出：シーズン終了時に「試合単位の合計＝シーズン集計」を検証し、ずれたら再集計（デバッグビルドのみ警告）。

### 13.3 再現性のためのデータ

| 保存するもの | 期間 |
|---|---|
| `matches.seed / engine_version / balance_version / content_version` | 永久 |
| `match_setup_snapshots`（入力） | 当シーズンのみ（シーズン終了時に削除） |
| `match_plays`（表示用の記録） | 直近3シーズンは全件。それ以前は「プレーオフ・決勝・自チームの試合」は全件、他は `is_key=1` のみ |
| `match_player_stats`（試合別の個人成績） | 直近3シーズンは全件。それ以前は「プレーオフ・自チームの試合」だけ（ほかは `player_season_stats` の合計に残る。ADR-004） |

**実装（T7-02、判断）**：
- `match_plays` は自チームの試合だけに書く（T3-10 から。AI どうしの試合のプレーは保存しない）。行の大半は `abilities_json`（1プレーに平均 約24件の発動）・`probs_json`・`key_factors_json` だったので、書くときに確率を小数4桁・ロジットを3桁に丸め、能力を `[選手, 能力, フック]` の配列で持つ（読むときは前の形も読む）。
- 新しいシーズンを作るとき（`newSeasonStatements`）、3シーズン以上前のレギュラーシーズンの試合で、キープレーでないプレーの3つの列を NULL にする（`thinPlaysStatement`）。行（実況の文・ドライブ・スコアの推移）は残るので、試合結果の画面のプレー一覧はそのまま。キープレーとプレーオフは「なぜ？」まで見られる。
- `match_player_stats` は間引かない。通算・シーズンの記録と歴史の画面がこの表から集計していて、`player_season_stats` の表はまだない。30年で 約50MB（索引込み）で、下の §14 の合計は目標内に収まる。

---

## 14. データ量の見積もり

32チーム（ADR-004）：1シーズンはレギュラー272試合＋プレーオフ13試合＝285試合（8チームの59試合の約4.8倍）。

| データ | 1シーズン | 30シーズン（間引き後） |
|---|---|---|
| match_plays | 約285試合×150行＝約43,000行（約24MB） | 約230MB（直近3シーズン全件 約72MB＋それ以前は1シーズン約6MB：キープレー・自チーム・プレーオフ） |
| match_player_stats | 約285×90＝約26,000行 | 約30MB（直近3シーズン＋自チーム・プレーオフ。§13.3） |
| players（引退者含む） | +約440人/年 | 約14,000人 |
| その他 | 数MB | 数十MB |
| 合計 | — | 280〜320MB。目標（300MB 未満）を超えるときは、`match_plays` の全件を直近2シーズンにする（約 −18MB）か、古いシーズンのキープレーの基準を絞る。T4 の永続化で実測して決める |

**実測（T7-02、league-sim の30年、全球団 AI）**：T7-02 の前は 377MB（`match_plays` 249MB＝1シーズン 約8MB、`match_player_stats` 35MB＋索引 16MB、`player_attribute_history` 22MB、`finance_ledger` 8MB、`player_position_fit` 4MB＋索引 5MB）。T7-02 の丸め・配列化と古いシーズンの間引きのあとは **265MB**（`match_plays` 249MB → 136MB。ほかの表は同じ）で、目標の 300MB 未満。詳しくは `docs/calibration/T7-02.md`。

**実装メモ（T3-12、マイグレーション 0004）**：`player_visual`・`player_visual_slots` を `11` §7.3 のとおり作成。`crop_json` は `{"x","y","w","h","focal":[fx,fy]}`（画像に対する割合。MAIN は focal だけ）。保存のたびに版を1つ増やして前の版を非アクティブにする。`art.db` は Rust 側が開くときに作る（`PRAGMA user_version = 1`）。

## 15. マイグレーション

**実装（T3-02）**：`packages/persistence`。`migrate`（`PRAGMA user_version`、移行ごとに新しい版数と一緒に1バッチ＝1トランザクション。ビルドより新しいセーブは拒否）、`MIGRATIONS[0]` ＝ `0001_phase3`（Phase 3 で使う表：`save_meta`・`leagues`・`conferences`・`divisions`・`teams`・`seasons`・`players`・`player_attributes`・`player_position_fit`・`player_abilities`・`chemistry`・`depth_charts`・`team_playbooks`・`gameplans`・`matches`・`match_plays`・`match_team_stats`）。残りの表は使うフェーズの移行で足す。実行器は `SqlExecutor`：アプリは Tauri（`07` §3.3）、テスト・ツールは `@etoile/persistence/node`（node:sqlite）。`writeNewGame`（新しいゲームを1トランザクションで書く）と `loadTeam`（球団をエンジンの `TeamSnapshot` で読む）。T3-03 で `saveSummary`・`touchSave`、T3-04 で1年目のレギュラーシーズンの日程（272試合、`status = SCHEDULED`、試合ごとのシード）をニューゲームで `matches` に書くようにし、`leagueClubs`・`seasonMatches`（順位の計算は core）を足した。

Phase 3 の表で上の定義と違うところ（判断）：
- `conferences`・`divisions` に `code`（`league.json` の ID、例 `SOL_E`）、`teams` に `color_accent`・`personality`（球団の性格の類型、ADR-004）を足した。`teams.abbr` は `league.json` の球団 ID（例 `NYR`）。
- `players.condition` は文字列（エンジンの `GREAT`〜`AWFUL`）。上の `INTEGER 1..5` の代わり。
- `chemistry.kind` に `OTHER`（PASS・OL・LB・DB のどれでもない組）。
- エンジンの選手 ID は `P<player_id>`（`playerKey`）。コーチの評価はスタッフの表（Phase 4）ができるまで `league.json` の値を使う。


- `PRAGMA user_version` でスキーマ版数を管理。`packages/persistence/migrations/NNNN_description.ts` を順に適用。
- 適用前に自動バックアップ（`<slot>.etoile.pre-NNNN.bak`）。
- コンテンツ版数の変更（能力の削除・改名）は `content/migrations.json` の対応表（旧ID→新ID／削除時の代替）で、`player_abilities` などを更新。
- エンジン版数が変わっても過去の `match_plays` は表示用にそのまま使える（再計算はしない）。
