-- A long document is kept in parts, so that a search can find the right page of it.
CREATE TABLE parts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  memory_id INTEGER NOT NULL,
  page INTEGER NOT NULL, -- where it starts, and `last` where it ends: a few short slides can be one part
  last INTEGER NOT NULL,
  text TEXT NOT NULL,
  search TEXT NOT NULL,
  embedding TEXT
);
CREATE INDEX parts_of ON parts (user_id, memory_id, page);
CREATE INDEX parts_unread ON parts (user_id) WHERE embedding IS NULL;
-- What the parts are called: page, slide or part. Empty when everything is in the memory itself.
ALTER TABLE memories ADD COLUMN unit TEXT NOT NULL DEFAULT '';
