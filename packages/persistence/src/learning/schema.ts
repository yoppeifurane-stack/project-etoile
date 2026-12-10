/**
 * learning.db (T5-04): the French learning, shared by every save (docs/08 §11). Its own
 * migrations, the same way as a save's (`PRAGMA user_version`).
 * @see docs/08_data_model.md §11
 */
export const LEARNING_MIGRATION_0001: readonly string[] = [
  `CREATE TABLE vocab_decks (
  deck_id      TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  source       TEXT NOT NULL,
  enabled      INTEGER NOT NULL DEFAULT 1,
  new_per_day  INTEGER NOT NULL DEFAULT 15
)`,
  `CREATE TABLE vocab_items (
  item_id       TEXT PRIMARY KEY,
  deck_id       TEXT NOT NULL REFERENCES vocab_decks(deck_id),
  lemma         TEXT NOT NULL,
  pos           TEXT NOT NULL,
  gender        TEXT,
  plural        TEXT,
  plural_only   INTEGER NOT NULL DEFAULT 0,
  feminine      TEXT,
  ipa           TEXT,
  meanings_ja_json TEXT NOT NULL,
  example_fr    TEXT,
  example_ja    TEXT,
  example_form  TEXT,
  cefr          TEXT,
  freq_rank     INTEGER,
  audio_path    TEXT,
  notes         TEXT,
  tags_json     TEXT,
  source        TEXT,
  license       TEXT
)`,
  `CREATE TABLE vocab_cards (
  card_id        INTEGER PRIMARY KEY,
  item_id        TEXT    NOT NULL REFERENCES vocab_items(item_id) ON DELETE CASCADE,
  mode           TEXT    NOT NULL,
  due            TEXT    NOT NULL,
  stability      REAL    NOT NULL,
  difficulty     REAL    NOT NULL,
  elapsed_days   INTEGER NOT NULL,
  scheduled_days INTEGER NOT NULL,
  learning_steps INTEGER NOT NULL DEFAULT 0,
  reps           INTEGER NOT NULL,
  lapses         INTEGER NOT NULL,
  state          INTEGER NOT NULL,
  last_review    TEXT,
  suspended      INTEGER NOT NULL DEFAULT 0,
  UNIQUE (item_id, mode)
)`,
  `CREATE INDEX idx_cards_due ON vocab_cards(due) WHERE suspended = 0`,
  `CREATE TABLE review_logs (
  log_id        INTEGER PRIMARY KEY,
  card_id       INTEGER NOT NULL REFERENCES vocab_cards(card_id) ON DELETE CASCADE,
  reviewed_at   TEXT    NOT NULL,
  local_date    TEXT    NOT NULL,
  mode          TEXT    NOT NULL,
  correct       INTEGER NOT NULL,
  accent_only_error INTEGER NOT NULL DEFAULT 0,
  answer_text   TEXT,
  response_ms   INTEGER NOT NULL,
  rating        INTEGER NOT NULL,
  was_due       INTEGER NOT NULL,
  was_new       INTEGER NOT NULL,
  points        REAL    NOT NULL,
  point_type    TEXT
)`,
  `CREATE INDEX idx_reviews_date ON review_logs(local_date)`,
  `CREATE INDEX idx_reviews_mode ON review_logs(mode, correct, log_id)`,
  `CREATE TABLE daily_learning (
  local_date        TEXT PRIMARY KEY,
  points_it         REAL NOT NULL DEFAULT 0,
  points_td         REAL NOT NULL DEFAULT 0,
  points_mp         REAL NOT NULL DEFAULT 0,
  capped            REAL NOT NULL DEFAULT 0,
  reviews           INTEGER NOT NULL DEFAULT 0,
  new_cards         INTEGER NOT NULL DEFAULT 0,
  rested_bonus_left REAL NOT NULL DEFAULT 0,
  rested_rate       REAL NOT NULL DEFAULT 0
)`,
  `CREATE TABLE wallet (
  point_type      TEXT PRIMARY KEY,
  balance         REAL NOT NULL DEFAULT 0,
  lifetime_earned REAL NOT NULL DEFAULT 0
)`,
  `INSERT INTO wallet (point_type) VALUES ('IT'), ('TD'), ('MP'), ('ETOILE')`,
  `CREATE TABLE wallet_ledger (
  entry_id   INTEGER PRIMARY KEY,
  at         TEXT    NOT NULL,
  point_type TEXT    NOT NULL,
  delta      REAL    NOT NULL,
  reason     TEXT    NOT NULL,
  save_slot  TEXT,
  ref        TEXT    UNIQUE,
  status     TEXT    NOT NULL DEFAULT 'CONFIRMED'
)`,
  `CREATE TABLE learning_profile (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  placement_level       TEXT,
  partner_character_key TEXT,
  max_seen_date         TEXT,
  settings_json         TEXT NOT NULL
)`,
  `INSERT INTO learning_profile (id, settings_json) VALUES (1, '{}')`,
];

/** T12-07 (ADR-016): the French rank last shown (a rank-up is shown once). */
export const LEARNING_MIGRATION_0002: readonly string[] = [`ALTER TABLE learning_profile ADD COLUMN french_rank_seen TEXT`];

/** 0003 (T12-08): collab tickets and requests (ADR-016, docs/02 §10.11, docs/08 §11). */
export const LEARNING_MIGRATION_0003: readonly string[] = [
  `CREATE TABLE collab_progress (
    id     INTEGER PRIMARY KEY CHECK (id = 1),
    points REAL NOT NULL DEFAULT 0
  )`,
  `INSERT INTO collab_progress (id, points) VALUES (1, 0)`,
  `CREATE TABLE collab_tickets (
    ticket_id             INTEGER PRIMARY KEY,
    partner_character_key TEXT,
    earned_at             TEXT NOT NULL,
    local_date            TEXT NOT NULL,
    used_at               TEXT
  )`,
  `CREATE TABLE collab_requests (
    request_id            INTEGER PRIMARY KEY,
    ticket_id             INTEGER NOT NULL UNIQUE REFERENCES collab_tickets(ticket_id),
    partner_character_key TEXT    NOT NULL,
    guest_character_key   TEXT    NOT NULL,
    scene_key             TEXT    NOT NULL,
    costume_key           TEXT    NOT NULL,
    pose_key              TEXT    NOT NULL,
    framing_key           TEXT    NOT NULL,
    rarity                TEXT    NOT NULL CHECK (rarity IN ('R', 'SR', 'SSR')),
    fanservice            INTEGER NOT NULL,
    prompt                TEXT    NOT NULL DEFAULT '',
    created_at            TEXT    NOT NULL,
    art_hash              TEXT,
    imported_at           TEXT,
    favorite              INTEGER NOT NULL DEFAULT 0
  )`,
];

/** 0004 (T12-10): today's collab picture, one a day (the same all day once picked). */
export const LEARNING_MIGRATION_0004: readonly string[] = [
  `CREATE TABLE collab_today (
    local_date TEXT    PRIMARY KEY,
    request_id INTEGER NOT NULL REFERENCES collab_requests(request_id),
    line       INTEGER NOT NULL
  )`,
];

/**
 * 0005 (T12-19, ADR-019): one kind of learning points. The day's points in one column (the old
 * three kept as history); the wallets IT, TD and MP added up into 'PT', above 4,500 (the cap of
 * the time, fixed here) into étoiles at 10:1 — the rule of earning. The merge is written in the
 * ledger ('MERGE', 'OVERFLOW'), so the ledger still adds up to the balances. PENDING spends of the
 * old kinds stay as they are: their refund goes to 'PT' (`reconcileSpends`).
 * @see docs/08_data_model.md §11
 */
export const LEARNING_MIGRATION_0005: readonly string[] = [
  `ALTER TABLE daily_learning ADD COLUMN points REAL NOT NULL DEFAULT 0`,
  `UPDATE daily_learning SET points = points_it + points_td + points_mp`,
  `INSERT INTO wallet_ledger (at, point_type, delta, reason)
     SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), point_type, -balance, 'MERGE' FROM wallet
      WHERE point_type IN ('IT', 'TD', 'MP') AND balance <> 0 ORDER BY point_type`,
  `INSERT INTO wallet (point_type, balance, lifetime_earned)
     SELECT 'PT', COALESCE(SUM(balance), 0), COALESCE(SUM(lifetime_earned), 0) FROM wallet WHERE point_type IN ('IT', 'TD', 'MP')`,
  `INSERT INTO wallet_ledger (at, point_type, delta, reason)
     SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'PT', MIN(balance, 4500), 'MERGE' FROM wallet WHERE point_type = 'PT' AND balance <> 0`,
  `INSERT INTO wallet_ledger (at, point_type, delta, reason)
     SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'ETOILE', (balance - 4500) / 10.0, 'OVERFLOW' FROM wallet WHERE point_type = 'PT' AND balance > 4500`,
  `UPDATE wallet SET
     balance = balance + MAX(0, (SELECT balance FROM wallet WHERE point_type = 'PT') - 4500) / 10.0,
     lifetime_earned = lifetime_earned + MAX(0, (SELECT balance FROM wallet WHERE point_type = 'PT') - 4500) / 10.0
   WHERE point_type = 'ETOILE'`,
  `UPDATE wallet SET balance = MIN(balance, 4500) WHERE point_type = 'PT'`,
  `DELETE FROM wallet WHERE point_type IN ('IT', 'TD', 'MP')`,
];

/**
 * 0006 (T15-01, ADR-021): topics. One row a topic (its words, and when, where and for what it was
 * used); the graded right answers toward the next one in the profile.
 * @see docs/08_data_model.md §11
 */
export const LEARNING_MIGRATION_0006: readonly string[] = [
  `ALTER TABLE learning_profile ADD COLUMN topic_progress INTEGER NOT NULL DEFAULT 0`,
  `CREATE TABLE topics (
    topic_id    INTEGER PRIMARY KEY,
    earned_at   TEXT NOT NULL,
    local_date  TEXT NOT NULL,
    genre       TEXT,
    words       TEXT NOT NULL DEFAULT '[]',
    used_at     TEXT,
    used_save   TEXT,
    used_action TEXT
  )`,
  `CREATE INDEX topics_held ON topics (used_at, topic_id)`,
];

/**
 * 0007 (T15-02, ADR-021): new cards added for one day (「今日の新しいカードを5枚足す」 when a topic
 * is short and no card of today is left), within the setting's upper bound.
 * @see docs/02_gdd.md §10.12 の1
 */
export const LEARNING_MIGRATION_0007: readonly string[] = [
  `CREATE TABLE extra_new_cards (
    local_date TEXT    PRIMARY KEY,
    cards      INTEGER NOT NULL
  )`,
];

/**
 * 0008 (T15-07, ADR-021): the pair word book. A word met in a character's scene (a talk, a date, a
 * locked scene, a letter, a message), with her line and the scene's title; one row a character and
 * word (a newer scene writes over it). `speaker` keeps her name as shown then.
 * @see docs/02_gdd.md §10.12 の5, docs/08_data_model.md §11
 */
export const LEARNING_MIGRATION_0008: readonly string[] = [
  `CREATE TABLE pair_words (
    character_key TEXT NOT NULL,
    item_id       TEXT NOT NULL,
    speaker       TEXT NOT NULL,
    line          TEXT NOT NULL,
    scene_title   TEXT NOT NULL,
    seen_at       TEXT NOT NULL,
    PRIMARY KEY (character_key, item_id)
  )`,
  `CREATE INDEX pair_words_item ON pair_words (item_id, seen_at)`,
];

/**
 * 0009 (T15-08, ADR-021): a word's genre (food, city, sport, feeling, season, art, nature, life,
 * work, fashion), from the deck's JSON; a topic takes the genre most of its answers have.
 * @see docs/02_gdd.md §10.12 の6, docs/08_data_model.md §11
 */
export const LEARNING_MIGRATION_0009: readonly string[] = [`ALTER TABLE vocab_items ADD COLUMN genre TEXT`];

/**
 * 0010 (T19-05, ADR-025 B): the learning's tailwind — graded right answers kept for the weeks'
 * practice (up to `learning.json` `tailwind.cap`).
 * @see docs/02_gdd.md §17.2, docs/08_data_model.md §11
 */
export const LEARNING_MIGRATION_0010: readonly string[] = [`ALTER TABLE learning_profile ADD COLUMN tailwind INTEGER NOT NULL DEFAULT 0`];

/**
 * 0011 (T23-01, ADR-026): the learning calendar — its start (the device's date the first time this
 * version opened learning.db) and the days it has moved on with the played saves.
 * @see docs/02_gdd.md §10.14, docs/08_data_model.md §11
 */
export const LEARNING_MIGRATION_0011: readonly string[] = [
  `ALTER TABLE learning_profile ADD COLUMN calendar_start TEXT`,
  `ALTER TABLE learning_profile ADD COLUMN calendar_days INTEGER NOT NULL DEFAULT 0`,
];

/**
 * 0012 (T23-02, ADR-026): the new words waiting (a fraction kept) and the learning-calendar day
 * they were counted to. Empty: the first time starts full.
 * @see docs/02_gdd.md §10.14, docs/08_data_model.md §11
 */
export const LEARNING_MIGRATION_0012: readonly string[] = [
  `ALTER TABLE learning_profile ADD COLUMN word_bank REAL`,
  `ALTER TABLE learning_profile ADD COLUMN word_bank_date TEXT`,
];

/**
 * 0013 (T23-09, ADR-028): the version of the default forms a learner's settings follow, and the
 * forms a switch set (shown once; null when there is nothing to tell). `switchForms` fills them.
 * @see docs/02_gdd.md §10.2, docs/08_data_model.md §11
 */
export const LEARNING_MIGRATION_0013: readonly string[] = [
  `ALTER TABLE learning_profile ADD COLUMN forms_version INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE learning_profile ADD COLUMN forms_notice TEXT`,
];

export const LEARNING_MIGRATIONS: readonly (readonly string[])[] = [
  LEARNING_MIGRATION_0001,
  LEARNING_MIGRATION_0002,
  LEARNING_MIGRATION_0003,
  LEARNING_MIGRATION_0004,
  LEARNING_MIGRATION_0005,
  LEARNING_MIGRATION_0006,
  LEARNING_MIGRATION_0007,
  LEARNING_MIGRATION_0008,
  LEARNING_MIGRATION_0009,
  LEARNING_MIGRATION_0010,
  LEARNING_MIGRATION_0011,
  LEARNING_MIGRATION_0012,
  LEARNING_MIGRATION_0013,
];
