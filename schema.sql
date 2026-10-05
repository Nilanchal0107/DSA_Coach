-- key: LeetCode = slug, Codeforces = "<contestId>/<index>" (tail of the url)
CREATE TABLE IF NOT EXISTS problems (
  source  TEXT NOT NULL,          -- 'lc' | 'cf'
  key     TEXT NOT NULL,
  title   TEXT NOT NULL,
  url     TEXT NOT NULL,
  tier    TEXT,                   -- easy | medium | hard (LeetCode: acRate bucket)
  ac_rate REAL,                   -- LeetCode only
  rating  INTEGER,                -- Codeforces only
  num     INTEGER,                -- LeetCode only: official question number
  hints   TEXT,                   -- JSON array; '[]' = none, NULL = not fetched yet
  PRIMARY KEY (source, key)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_num ON problems (source, num);

CREATE TABLE IF NOT EXISTS problem_tags (
  source TEXT NOT NULL,
  key    TEXT NOT NULL,
  tag    TEXT NOT NULL,
  PRIMARY KEY (source, key, tag)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_tag ON problem_tags (tag, source);

CREATE TABLE IF NOT EXISTS cooldowns (
  user_id TEXT PRIMARY KEY,
  used_at INTEGER NOT NULL        -- unix ms
);

CREATE TABLE IF NOT EXISTS last_choice (
  user_id    TEXT PRIMARY KEY,
  topic      TEXT NOT NULL,
  difficulty TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shares (  -- dedupe: one DM / one channel post per user + question
  user_id     TEXT NOT NULL,
  problem_key TEXT NOT NULL,
  target      TEXT NOT NULL,         -- 'dm' | 'ch:<channel_id>'
  PRIMARY KEY (user_id, problem_key, target)
) WITHOUT ROWID;
