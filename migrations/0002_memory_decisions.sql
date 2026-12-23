CREATE TABLE memories (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT,
  description TEXT NOT NULL DEFAULT '',
  search TEXT NOT NULL,   -- lower-case title, description, body and url
  embedding TEXT,         -- 256 signed bytes, base64. NULL until the AI model has read it
  created_at TEXT NOT NULL
);

CREATE TABLE decisions (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  options TEXT NOT NULL DEFAULT '',
  choice TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  prediction TEXT NOT NULL,
  confidence INTEGER NOT NULL,
  review_day TEXT NOT NULL,
  outcome TEXT NOT NULL DEFAULT '',
  correct INTEGER,        -- 1 prediction came true, 0 it did not, NULL not reviewed
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
