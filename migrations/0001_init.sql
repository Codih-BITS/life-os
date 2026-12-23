-- Days are YYYY-MM-DD in India time. Money is whole paise.
CREATE TABLE deadlines (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  due_day TEXT NOT NULL,
  due_time TEXT,
  notes TEXT NOT NULL DEFAULT '',
  link TEXT,
  done_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX deadlines_due ON deadlines (due_day);

CREATE TABLE suggestions (
  id INTEGER PRIMARY KEY,
  gmail_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  sender TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  link TEXT,
  due_day TEXT NOT NULL,
  due_time TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);

CREATE TABLE transactions (
  id INTEGER PRIMARY KEY,
  amount INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('out', 'in')),
  payee TEXT NOT NULL DEFAULT '',
  category TEXT,
  note TEXT NOT NULL DEFAULT '',
  day TEXT NOT NULL,
  at TEXT NOT NULL,
  source TEXT NOT NULL,
  ref TEXT UNIQUE
);
CREATE INDEX transactions_day ON transactions (day);

-- Every message the phone forwards, including ones we could not read.
CREATE TABLE captures (
  id INTEGER PRIMARY KEY,
  raw TEXT NOT NULL,
  status TEXT NOT NULL,
  tx_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX captures_created ON captures (created_at);

CREATE TABLE login_failures (ip TEXT NOT NULL, at TEXT NOT NULL);

-- Tasks without a date. Starred ones are pinned to the overview.
CREATE TABLE todos (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  starred INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  created_at TEXT NOT NULL
);
