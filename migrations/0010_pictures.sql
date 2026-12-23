-- Pictures saved in Memory. They are kept apart from the lists, which stay quick that way.
CREATE TABLE pictures (
  user_id INTEGER NOT NULL,
  memory_id INTEGER NOT NULL,
  n INTEGER NOT NULL, -- 0 is a small one for the lists. From 1 on, the pieces of the full one
  data TEXT NOT NULL -- base64, because the database is slow at handing out raw bytes. In pieces, because a backup with longer ones could not be put back
);
CREATE UNIQUE INDEX pictures_of ON pictures (user_id, memory_id, n);
ALTER TABLE memories ADD COLUMN picture TEXT NOT NULL DEFAULT ''; -- its width and height, like 1080x2400
ALTER TABLE memories ADD COLUMN tries INTEGER NOT NULL DEFAULT 0; -- how often an AI model has tried to read it
