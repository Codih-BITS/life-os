-- AUTOINCREMENT: ids are never reused, so an old login can never open a newer account.
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  google_sub TEXT UNIQUE,
  token_version INTEGER NOT NULL DEFAULT 1,
  agreed_at TEXT,
  created_at TEXT NOT NULL
);
-- User 1 is the owner, who has everything saved before accounts existed.
INSERT INTO users (id, created_at) VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- Default 0 belongs to nobody, so a missing user_id can never land in a real account.
ALTER TABLE deadlines ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE todos ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE captures ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE memories ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE decisions ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0;
UPDATE deadlines SET user_id = 1;
UPDATE todos SET user_id = 1;
UPDATE captures SET user_id = 1;
UPDATE memories SET user_id = 1;
UPDATE decisions SET user_id = 1;

-- These two are rebuilt because their UNIQUE rules must apply per person.
CREATE TABLE suggestions_new (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL DEFAULT 0,
  gmail_id TEXT NOT NULL,
  title TEXT NOT NULL,
  sender TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  link TEXT,
  due_day TEXT NOT NULL,
  due_time TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  UNIQUE (user_id, gmail_id)
);
INSERT INTO suggestions_new (id, user_id, gmail_id, title, sender, excerpt, link, due_day, due_time, status, created_at)
  SELECT id, 1, gmail_id, title, sender, excerpt, link, due_day, due_time, status, created_at FROM suggestions;
DROP TABLE suggestions;
ALTER TABLE suggestions_new RENAME TO suggestions;

CREATE TABLE transactions_new (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('out', 'in')),
  payee TEXT NOT NULL DEFAULT '',
  category TEXT,
  note TEXT NOT NULL DEFAULT '',
  day TEXT NOT NULL,
  at TEXT NOT NULL,
  source TEXT NOT NULL,
  ref TEXT,
  UNIQUE (user_id, ref)
);
INSERT INTO transactions_new (id, user_id, amount, direction, payee, category, note, day, at, source, ref)
  SELECT id, 1, amount, direction, payee, category, note, day, at, source, ref FROM transactions;
DROP TABLE transactions;
ALTER TABLE transactions_new RENAME TO transactions;

DROP INDEX deadlines_due;
DROP INDEX captures_created;
CREATE INDEX deadlines_user ON deadlines (user_id, due_day);
CREATE INDEX todos_user ON todos (user_id);
CREATE INDEX transactions_user ON transactions (user_id, day);
CREATE INDEX captures_user ON captures (user_id, created_at);
CREATE INDEX memories_user ON memories (user_id);
CREATE INDEX decisions_user ON decisions (user_id);
