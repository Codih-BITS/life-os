-- Browsers that asked for reminders. The keys only allow writing to that browser.
CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  site TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX push_user ON push_subscriptions (user_id);
ALTER TABLE users ADD COLUMN remind_hour INTEGER;  -- hour of the daily summary, India time. NULL means none
ALTER TABLE users ADD COLUMN reminded_day TEXT;
ALTER TABLE deadlines ADD COLUMN nudged INTEGER NOT NULL DEFAULT 0;
CREATE INDEX deadlines_timed ON deadlines (due_day) WHERE done_at IS NULL AND due_time IS NOT NULL AND nudged = 0;

-- Importing bookmarks checks each address against the ones already saved.
CREATE INDEX memories_url ON memories (user_id, url);
DROP INDEX memories_user;
-- The AI model now reads memories in a different form, so each one is read again.
UPDATE memories SET embedding = NULL;
