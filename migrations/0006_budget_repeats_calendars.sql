ALTER TABLE users ADD COLUMN budget INTEGER;                        -- spending planned per month, in paise
ALTER TABLE users ADD COLUMN weekly_limit INTEGER;                  -- FamPay's weekly limit, in paise
ALTER TABLE deadlines ADD COLUMN repeats TEXT NOT NULL DEFAULT '';  -- '', 'week' or 'month'
ALTER TABLE deadlines ADD COLUMN from_id INTEGER;                   -- the finished deadline this one follows

-- Calendar links, such as the one a college Moodle site gives out. Their events become deadlines.
CREATE TABLE feeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  name TEXT NOT NULL,
  skip TEXT NOT NULL DEFAULT '[]',                                  -- events the person deleted, so they stay deleted
  checked_at TEXT NOT NULL DEFAULT '',
  problem TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (user_id, url)
);
CREATE INDEX feeds_checked ON feeds (checked_at);
ALTER TABLE deadlines ADD COLUMN feed_id INTEGER;
ALTER TABLE deadlines ADD COLUMN feed_uid TEXT;
CREATE UNIQUE INDEX deadlines_feed ON deadlines (feed_id, feed_uid);
